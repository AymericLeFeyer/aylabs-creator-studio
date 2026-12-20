import type {
  CalendarEvent,
  CalendarRef,
} from '../../../domain/planning/entities/CalendarEvent.ts';
import type { IsoDate } from '../../../shared/dates.ts';
import { addDays } from '../../../shared/dates.ts';
import { badRequest, notFound, upstream } from '../../../shared/errors.ts';

/**
 * L'agenda, vu à travers Home Assistant.
 *
 * Pourquoi Home Assistant plutôt qu'un OAuth Google de plus : l'instance porte déjà les
 * calendriers de son propriétaire — Google, CalDAV, iCloud, peu importe — et sait les
 * exposer derrière un **jeton d'accès longue durée**. Refaire un consentement Google ici
 * demanderait un second client OAuth, un second écran de consentement et un second
 * refresh token à garder vivant, pour lire ce que Home Assistant lit déjà.
 *
 * **Ce que l'API REST de Home Assistant permet, et ce qu'elle ne permet pas.** On peut
 * lister les calendriers, lire leurs événements, et en **créer** un
 * (`calendar.create_event`). On ne peut ni en **modifier** ni en **supprimer** : le core
 * n'expose aucun service REST pour ça. Seule son **API WebSocket** le fait
 * (`calendar/event/update`, `calendar/event/delete`) : elle ne sert qu'aux rendez-vous que
 * l'Intendant du QG renomme ou retire à la demande d'Aymeric (`updateEvent`, `deleteEvent`). C'est cette limite qui décide de toute la mécanique du
 * planning — les suggestions vivent dans l'outil, où elles se déplacent et se
 * suppriment librement, et **seul un créneau approuvé part dans l'agenda**, précisément
 * parce qu'il ne bougera plus jamais. Pousser les suggestions laisserait au premier
 * replan une traînée d'événements fantômes impossibles à retirer.
 *
 * Les heures sont lues **textuellement** dans la chaîne renvoyée
 * (`2026-09-04T14:00:00+02:00` donne 14 h 00) et écrites sans décalage. Passer par un
 * `Date` recomposerait l'heure dans le fuseau du serveur — UTC dans un conteneur — et
 * décalerait toute la journée de deux heures en été.
 */

interface HaCalendarRow {
  entity_id: string;
  name?: string;
}

interface HaEventRow {
  uid?: string;
  summary?: string;
  description?: string | null;
  start: { dateTime?: string; date?: string } | string;
  end: { dateTime?: string; date?: string } | string;
}

/** `2026-09-04T14:30:00+02:00` → `{ date: '2026-09-04', minutes: 870 }`. */
const parseLocal = (value: string): { date: IsoDate; minutes: number | null } => {
  const match = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(value);
  if (!match) return { date: value.slice(0, 10), minutes: null };
  const [, date, hours, minutes] = match;
  if (hours === undefined || minutes === undefined) return { date: date!, minutes: null };
  return { date: date!, minutes: Number(hours) * 60 + Number(minutes) };
};

const HHMM = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** Ce qu'on change d'un rendez-vous ; un champ absent garde sa valeur. */
export interface EventChanges {
  summary?: string;
  date?: IsoDate;
  startTime?: string;
  endTime?: string;
}

interface WsResult {
  success: boolean;
  error?: { code?: string; message?: string };
}

/** Une erreur renvoyée par Home Assistant sur le WebSocket, avec son code. */
class HaWsError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

const NOT_FOUND_MESSAGE =
  /not[ _]?found|no existing event|does not exist|introuvable|\b404\b|\b410\b/i;

const endpointValue = (side: HaEventRow['start']): string => {
  if (typeof side === 'string') return side;
  return side.dateTime ?? side.date ?? '';
};

export class HomeAssistantClient {
  private readonly baseUrl: string;
  private readonly token: string;

  constructor(baseUrl: string, token: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.token = token;
  }

  private async call<T>(path: string, init: RequestInit = {}): Promise<T> {
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        headers: {
          Authorization: `Bearer ${this.token}`,
          'Content-Type': 'application/json',
          ...(init.headers ?? {}),
        },
        // Une instance injoignable ne doit pas faire attendre l'écran de planning :
        // mieux vaut une grille sans occupations qu'une page qui ne s'affiche pas.
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      throw upstream(
        `Home Assistant injoignable : ${error instanceof Error ? error.message : 'erreur réseau'}`,
      );
    }

    if (response.status === 401 || response.status === 403) {
      throw upstream('Jeton Home Assistant refusé. Régénère un jeton d’accès longue durée.');
    }
    if (!response.ok) {
      throw upstream(`Home Assistant a répondu ${response.status}`);
    }

    const text = await response.text();
    return (text ? JSON.parse(text) : null) as T;
  }

  /** Les entités calendrier de l'instance, pour le sélecteur des réglages. */
  async listCalendars(): Promise<CalendarRef[]> {
    const rows = await this.call<HaCalendarRow[]>('/api/calendars');
    return (rows ?? [])
      .map((row) => ({ id: row.entity_id, name: row.name ?? row.entity_id }))
      .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  }

  /**
   * Les événements d'un calendrier sur une fenêtre.
   *
   * `to` est **exclusif** côté Home Assistant : on demande le lendemain du dernier jour
   * voulu, sinon la dernière journée du planning reviendrait toujours vide.
   */
  async listEvents(
    calendarId: string,
    from: IsoDate,
    toExclusive: IsoDate,
  ): Promise<CalendarEvent[]> {
    const rows = await this.call<HaEventRow[]>(
      `/api/calendars/${encodeURIComponent(calendarId)}` +
        `?start=${from}T00:00:00&end=${toExclusive}T00:00:00`,
    );

    const events: CalendarEvent[] = [];
    for (const row of rows ?? []) {
      const start = parseLocal(endpointValue(row.start));
      const end = parseLocal(endpointValue(row.end));
      const allDay = start.minutes === null;

      events.push({
        uid: row.uid ?? `${calendarId}:${start.date}:${start.minutes ?? 'all'}`,
        calendarId,
        summary: row.summary ?? '(sans titre)',
        date: start.date,
        start: start.minutes,
        // Un événement qui déborde sur le lendemain occupe la fin de sa journée : le
        // tronquer à minuit vaut mieux que de le déclarer terminé avant d'avoir commencé.
        end: allDay ? null : end.date === start.date ? end.minutes : 24 * 60,
        allDay,
      });
    }
    return events;
  }

  /**
   * Crée l'événement d'un créneau approuvé.
   *
   * Les heures partent **sans décalage** (`2026-09-04 14:00:00`) : Home Assistant les
   * interprète dans son propre fuseau, qui est celui de l'agenda affiché. C'est
   * exactement le symétrique de la lecture.
   *
   * L'API ne renvoie pas d'identifiant d'événement : on retient la date et l'heure comme
   * trace de publication, ce qui suffit à ne jamais republier deux fois le même créneau.
   */
  async createEvent(input: {
    calendarId: string;
    summary: string;
    description?: string;
    date: IsoDate;
    startTime: string;
    endTime: string;
  }): Promise<string> {
    await this.call<unknown>('/api/services/calendar/create_event', {
      method: 'POST',
      body: JSON.stringify({
        entity_id: input.calendarId,
        summary: input.summary,
        description: input.description ?? '',
        start_date_time: `${input.date} ${input.startTime}:00`,
        end_date_time: `${input.date} ${input.endTime}:00`,
      }),
    });

    return `${input.calendarId}:${input.date}T${input.startTime}`;
  }

  /** Lit les événements bruts d'une journée (description et bornes telles que HA les rend). */
  private async rawEvents(calendarId: string, date: IsoDate): Promise<HaEventRow[]> {
    const rows = await this.call<HaEventRow[]>(
      `/api/calendars/${encodeURIComponent(calendarId)}` +
        `?start=${date}T00:00:00&end=${addDays(date, 1)}T00:00:00`,
    );
    return rows ?? [];
  }

  /**
   * Une commande sur l'API WebSocket de Home Assistant : authentification avec le même
   * jeton que le REST, une seule commande, puis fermeture. WebSocket natif de Node.
   */
  private ws(command: Record<string, unknown>): Promise<void> {
    const url = `${this.baseUrl.replace(/^http/i, 'ws')}/api/websocket`;
    return new Promise<void>((resolve, reject) => {
      let socket: WebSocket;
      try {
        socket = new WebSocket(url);
      } catch (error) {
        reject(
          upstream(`Home Assistant injoignable : ${error instanceof Error ? error.message : url}`),
        );
        return;
      }
      let settled = false;
      const finish = (error: Error | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          socket.close();
        } catch {
          // déjà fermée
        }
        if (error) reject(error);
        else resolve();
      };
      const timer = setTimeout(
        () => finish(upstream('Home Assistant ne répond pas sur son WebSocket.')),
        10_000,
      );
      socket.addEventListener('error', () =>
        finish(upstream('Home Assistant injoignable (WebSocket).')),
      );
      socket.addEventListener('close', () =>
        finish(upstream('Home Assistant a fermé le WebSocket avant de répondre.')),
      );
      socket.addEventListener('message', (event) => {
        let message: { type?: string; id?: number; message?: string } & WsResult;
        try {
          message = JSON.parse(String(event.data));
        } catch {
          return;
        }
        if (message.type === 'auth_required') {
          socket.send(JSON.stringify({ type: 'auth', access_token: this.token }));
        } else if (message.type === 'auth_invalid') {
          finish(upstream('Jeton Home Assistant refusé. Régénère un jeton d’accès longue durée.'));
        } else if (message.type === 'auth_ok') {
          socket.send(JSON.stringify({ id: 1, ...command }));
        } else if (message.type === 'result' && message.id === 1) {
          if (message.success) finish(null);
          else
            finish(
              new HaWsError(
                message.error?.code ?? 'unknown_error',
                message.error?.message ?? 'erreur inconnue',
              ),
            );
        }
      });
    });
  }

  /** Une erreur du WebSocket devient un 404 (événement introuvable) ou un 502 avec le message de HA. */
  private wsFailure(error: unknown): Error {
    if (!(error instanceof HaWsError)) return error as Error;
    if (error.code === 'not_found' || NOT_FOUND_MESSAGE.test(error.message)) {
      return notFound('Événement');
    }
    return upstream(`Home Assistant a refusé : ${error.message}`);
  }

  /** Supprime un événement (`calendar/event/delete`, sans `recurrence_id`). */
  async deleteEvent(calendarId: string, uid: string): Promise<void> {
    try {
      await this.ws({ type: 'calendar/event/delete', entity_id: calendarId, uid });
    } catch (error) {
      throw this.wsFailure(error);
    }
  }

  /**
   * Renomme ou déplace un événement. `date` est le jour où il se trouve aujourd'hui : c'est
   * là qu'on le relit (404 s'il n'y est pas) pour garder ce qu'on ne change pas.
   *
   * `calendar/event/update` d'abord ; un agenda qui ne le prend pas en charge (Google,
   * `not_supported`) reçoit le nouvel événement **puis** perd l'ancien : créer d'abord
   * évite de perdre le rendez-vous si la création échoue.
   */
  async updateEvent(input: {
    calendarId: string;
    uid: string;
    date: IsoDate;
    changes: EventChanges;
  }): Promise<void> {
    const { calendarId, uid, changes } = input;
    const current = (await this.rawEvents(calendarId, input.date)).find((row) => row.uid === uid);
    if (!current) throw notFound('Événement');

    const rawStart = endpointValue(current.start);
    const rawEnd = endpointValue(current.end);
    const start = parseLocal(rawStart);
    const end = parseLocal(rawEnd);
    const allDay = start.minutes === null;
    const summary = changes.summary ?? current.summary ?? '';
    const description = current.description ?? '';
    const moves =
      changes.date !== undefined ||
      changes.startTime !== undefined ||
      changes.endTime !== undefined;

    let dtstart = rawStart;
    let dtend = rawEnd;
    let timed: { date: IsoDate; startTime: string; endTime: string } | null = null;
    const newDate = changes.date ?? start.date;
    if (moves) {
      if (allDay && changes.startTime === undefined && changes.endTime === undefined) {
        // Une journée entière se déplace en gardant le nombre de jours qu'elle couvre.
        const span = Math.max(
          1,
          Math.round((Date.parse(end.date) - Date.parse(start.date)) / 86_400_000),
        );
        dtstart = newDate;
        dtend = addDays(newDate, span);
      } else {
        const startTime =
          changes.startTime ?? (start.minutes === null ? undefined : HHMM(start.minutes));
        const endTime =
          changes.endTime ??
          (end.minutes === null || end.date !== start.date ? undefined : HHMM(end.minutes));
        if (!startTime || !endTime) {
          throw badRequest('Donne l’heure de début et de fin pour cet événement.');
        }
        if (endTime <= startTime) throw badRequest('La fin doit venir après le début.');
        timed = { date: newDate, startTime, endTime };
        dtstart = `${newDate}T${startTime}:00`;
        dtend = `${newDate}T${endTime}:00`;
      }
    }

    try {
      await this.ws({
        type: 'calendar/event/update',
        entity_id: calendarId,
        uid,
        event: { summary, dtstart, dtend, ...(description ? { description } : {}) },
      });
      return;
    } catch (error) {
      if (!(error instanceof HaWsError) || error.code !== 'not_supported') {
        throw this.wsFailure(error);
      }
    }

    // L'agenda ne sait pas modifier : on recrée, puis on retire l'ancien.
    const body: Record<string, string> = { entity_id: calendarId, summary, description };
    if (timed) {
      body.start_date_time = `${timed.date} ${timed.startTime}:00`;
      body.end_date_time = `${timed.date} ${timed.endTime}:00`;
    } else if (allDay) {
      body.start_date = dtstart.slice(0, 10);
      body.end_date = dtend.slice(0, 10);
    } else {
      body.start_date_time = rawStart.slice(0, 19).replace('T', ' ');
      body.end_date_time = rawEnd.slice(0, 19).replace('T', ' ');
    }
    await this.call<unknown>('/api/services/calendar/create_event', {
      method: 'POST',
      body: JSON.stringify(body),
    });
    await this.deleteEvent(calendarId, uid);
  }
}

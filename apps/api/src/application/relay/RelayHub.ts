import { randomUUID } from 'node:crypto';

/**
 * Le relais du Mac (dépôt `aylabs-scripts`, `relay/server.mjs`) : il lance Claude Code avec
 * l'abonnement d'Aymeric et transcrit la voix avec Whisper. **C'est lui qui se connecte au
 * studio**, jamais l'inverse : un flux SSE ouvert en permanence (`GET /api/relay/connect`),
 * par lequel le studio lui pousse des **travaux**. Il renvoie leurs événements par
 * `POST /api/relay/jobs/:id/events`, que le hub relaie au navigateur qui attend.
 *
 * Pourquoi dans ce sens : un navigateur sur un site public ne peut pas joindre le Mac
 * (Firefox et les bloqueurs refusent l'accès au réseau local), et le téléphone encore moins.
 * Là, la page ne parle qu'au studio.
 *
 * Tout est en mémoire : un redéploiement coupe le flux, le relais se reconnecte seul. Un seul
 * relais à la fois — le dernier connecté remplace le précédent.
 */

export type RelayJobType =
  'state' | 'chat' | 'stop' | 'reset' | 'transcribe' | 'reference' | 'angles' | 'prompter';

export interface RelayEvent {
  event: string;
  data: unknown;
}

interface RelayConnection {
  id: string;
  since: Date;
  info: Record<string, unknown>;
  send: (event: string, data: unknown) => void;
}

interface PendingJob {
  onEvent: (event: RelayEvent) => void;
  timer: NodeJS.Timeout;
}

export interface RelayStatus {
  connected: boolean;
  since: string | null;
  lastSeenAt: string | null;
  info: Record<string, unknown>;
}

/** Un travail sans nouvelles depuis ce délai est abandonné (Claude qui cherche sur le web compris). */
const JOB_IDLE_TIMEOUT_MS = 5 * 60_000;

export class RelayHub {
  private connection: RelayConnection | null = null;
  private lastSeen: Date | null = null;
  private readonly jobs = new Map<string, PendingJob>();

  /** Le relais ouvre son flux. Rend de quoi le refermer. */
  attach(send: RelayConnection['send'], info: Record<string, unknown>): () => void {
    const connection: RelayConnection = { id: randomUUID(), since: new Date(), info, send };
    this.connection = connection;
    this.lastSeen = new Date();
    return () => {
      if (this.connection?.id !== connection.id) return;
      this.connection = null;
      this.lastSeen = new Date();
      // Les travaux en cours ne recevront plus rien : on prévient ceux qui attendent.
      for (const [id, job] of this.jobs) {
        job.onEvent({ event: 'error', data: { message: 'Le relais du Mac s’est déconnecté.' } });
        job.onEvent({ event: 'end', data: {} });
        this.finish(id);
      }
    };
  }

  touch(): void {
    if (this.connection) this.lastSeen = new Date();
  }

  status(): RelayStatus {
    return {
      connected: this.connection !== null,
      since: this.connection?.since.toISOString() ?? null,
      lastSeenAt: this.lastSeen?.toISOString() ?? null,
      info: this.connection?.info ?? {},
    };
  }

  /**
   * Confie un travail au relais. `onEvent` reçoit tout ce qu'il renvoie, jusqu'à `end`.
   * Rend `null` si aucun relais n'est connecté.
   */
  dispatch(
    type: RelayJobType,
    payload: unknown,
    onEvent: (event: RelayEvent) => void,
  ): { id: string; cancel: () => void } | null {
    const connection = this.connection;
    if (!connection) return null;
    const id = randomUUID();
    const timer = this.idleTimer(id, onEvent);
    this.jobs.set(id, { onEvent, timer });
    connection.send('job', { id, type, payload });
    return { id, cancel: () => this.finish(id) };
  }

  /** Les événements d'un travail, renvoyés par le relais. `false` si le travail n'existe plus. */
  deliver(jobId: string, events: RelayEvent[]): boolean {
    const job = this.jobs.get(jobId);
    if (!job) return false;
    this.touch();
    clearTimeout(job.timer);
    job.timer = this.idleTimer(jobId, job.onEvent);
    for (const event of events) {
      job.onEvent(event);
      if (event.event === 'end') {
        this.finish(jobId);
        break;
      }
    }
    return true;
  }

  private idleTimer(id: string, onEvent: PendingJob['onEvent']): NodeJS.Timeout {
    return setTimeout(() => {
      onEvent({ event: 'error', data: { message: 'Le relais ne répond plus.' } });
      onEvent({ event: 'end', data: {} });
      this.finish(id);
    }, JOB_IDLE_TIMEOUT_MS);
  }

  private finish(id: string): void {
    const job = this.jobs.get(id);
    if (!job) return;
    clearTimeout(job.timer);
    this.jobs.delete(id);
  }
}

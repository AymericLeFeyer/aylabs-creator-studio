import type { HudTone } from 'vibe-design';
import type { ControlData } from './useControlData.ts';

/** Les zones du scan : chaque pastille « En bref » et chaque étiquette en ouvre une. */
export type Zone =
  'audience' | 'subscribers' | 'publication' | 'production' | 'deals' | 'money' | 'inbox';

/** Couleurs de famille du centre de contrôle (une famille = une couleur). */
export const ZONE_COLORS: Record<Zone, string> = {
  audience: 'var(--hud)',
  subscribers: 'var(--positive)',
  publication: 'var(--in-kind)',
  production: 'var(--expense)',
  deals: 'var(--in-kind)',
  money: 'var(--cash)',
  inbox: 'var(--hud)',
};

export const clamp = (value: number, min = 0, max = 100) => Math.max(min, Math.min(max, value));

/** Évolution en % d'une fenêtre sur la précédente, `null` sans repère. */
export const change = (current: number | null, previous: number | null): number | null =>
  current === null || previous === null || previous <= 0
    ? null
    : ((current - previous) / previous) * 100;

/** Vert au-dessus de +5 %, normal jusqu'à −10 %, jaune jusqu'à −30 %, rouge en dessous. */
export const growthTone = (delta: number | null): HudTone =>
  delta === null
    ? 'none'
    : delta >= 5
      ? 'good'
      : delta >= -10
        ? 'ok'
        : delta >= -30
          ? 'warn'
          : 'bad';

/** Publication : la dernière sortie comparée à l'écart habituel entre deux sorties. */
export const publicationTone = (data: ControlData): HudTone => {
  const { sinceLast, medianGap } = data.publication;
  if (sinceLast === null) return 'none';
  if (medianGap === null) return sinceLast <= 7 ? 'ok' : 'warn';
  if (sinceLast <= medianGap * 1.25) return 'good';
  if (sinceLast <= medianGap * 2) return 'warn';
  return 'bad';
};

/** Production : rouge si une vidéo a dépassé sa date, jaune si une sortie tombe cette semaine. */
export const productionTone = (data: ControlData): HudTone => {
  const stats = data.production.stats;
  if (!stats) return 'none';
  if (stats.late > 0 || data.production.alerts.some((alert) => alert.severity === 'danger'))
    return 'bad';
  if (data.production.alerts.length > 0) return 'warn';
  return stats.inProgress > 0 ? 'good' : 'ok';
};

/** Partenariats : la pire alerte de sponso ou de produit (date passée, paiement attendu…). */
export const dealsTone = (data: ControlData): HudTone => {
  if (data.deals.alerts.some((alert) => alert.severity === 'danger')) return 'bad';
  if (data.deals.alerts.length > 0 || data.deals.list.some((deal) => deal.late)) return 'warn';
  return data.deals.list.length > 0 ? 'good' : 'ok';
};

/** Argent : le CA de la fenêtre rapporté à l'habitude (moyenne des trois fenêtres d'avant). */
export const moneyRatio = (data: ControlData): number | null =>
  data.revenue.value === null || !data.revenue.habit
    ? null
    : data.revenue.value / data.revenue.habit;

export const moneyTone = (data: ControlData): HudTone => {
  const ratio = moneyRatio(data);
  if (ratio === null) return data.revenue.value ? 'ok' : 'none';
  return ratio >= 1.05 ? 'good' : ratio >= 0.85 ? 'ok' : ratio >= 0.6 ? 'warn' : 'bad';
};

/** Boîte de réception : mails non lus et commentaires pas encore triés. */
export const inboxTone = (data: ControlData): HudTone => {
  const { unread, comments } = data.inbox;
  if (unread === null && comments === null) return 'none';
  const total = (unread ?? 0) + (comments ?? 0);
  return total === 0 ? 'good' : total > 30 ? 'warn' : 'ok';
};

export const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count > 1 ? many : one}`;

/** « il y a 3 jours », « aujourd'hui », « hier ». */
export const daysAgo = (days: number | null) =>
  days === null ? '—' : days === 0 ? 'aujourd’hui' : days === 1 ? 'hier' : `il y a ${days} jours`;

/** « dans 3 jours », « aujourd'hui », « il y a 2 jours » à partir d'un écart en jours. */
export const relativeDay = (days: number) =>
  days === 0
    ? 'aujourd’hui'
    : days === 1
      ? 'demain'
      : days === -1
        ? 'hier'
        : days > 0
          ? `dans ${days} j`
          : `il y a ${-days} j`;

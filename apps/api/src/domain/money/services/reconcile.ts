import type { IsoDate } from '../../../shared/dates.ts';
import {
  MONEY_SOURCE_LABELS,
  type MoneyReceipt,
  type MoneySourceTotal,
  type ReconciledReceipt,
  type StudioRevenueRef,
} from '../entities/MoneyReceipt.ts';

/**
 * Écart de dates admis entre la rentrée sur le compte (Indy) et le revenu du studio. Une
 * sponso est souvent notée payée le jour de la facture, et l'argent arrive trois ou quatre
 * semaines plus tard ; Amazon paie environ deux mois après le mois des commissions, mais
 * on la note en général au paiement.
 */
export const MATCH_WINDOW_DAYS = 45;

const dayNumber = (date: IsoDate): number => Date.parse(`${date}T00:00:00Z`) / 86_400_000;
const gap = (a: IsoDate, b: IsoDate): number => Math.abs(dayNumber(a) - dayNumber(b));

/**
 * Rapproche les rentrées de Money des revenus cash du studio. Fonction pure.
 *
 * La règle tient en une phrase : **même montant au centime, à moins de
 * `MATCH_WINDOW_DAYS` jours**, chaque ligne ne servant qu'une fois. Les paires sont
 * attribuées de la plus proche à la plus lointaine — un appariement glouton dans l'ordre des
 * dates donnerait à la première rentrée un revenu qui collait mieux à la suivante.
 *
 * AdSense n'est jamais rapproché : le studio le lit dans YouTube Analytics (estimé, au jour),
 * Indy le voit arriver une fois par mois (payé, arrondi par Google) — deux montants qui ne
 * tombent jamais pile. Il est `auto`. Un remboursement (montant négatif) reste `missing` :
 * il se corrige à la main.
 *
 * `studio` doit couvrir la période élargie de la fenêtre des deux côtés ; seules les lignes
 * datées dans `[from, to]` remontent dans `studioOnly`.
 */
export const reconcile = (
  receipts: MoneyReceipt[],
  studio: StudioRevenueRef[],
  from: IsoDate,
  to: IsoDate,
): {
  receipts: ReconciledReceipt[];
  studioOnly: StudioRevenueRef[];
  sources: MoneySourceTotal[];
} => {
  const pairs: Array<{ receipt: number; studio: number; distance: number }> = [];
  receipts.forEach((receipt, r) => {
    if (receipt.source === 'adsense' || receipt.amountCents <= 0) return;
    studio.forEach((entry, s) => {
      if (entry.amountCents !== receipt.amountCents) return;
      const distance = gap(entry.date, receipt.date);
      if (distance <= MATCH_WINDOW_DAYS) pairs.push({ receipt: r, studio: s, distance });
    });
  });
  pairs.sort((a, b) => a.distance - b.distance || a.receipt - b.receipt || a.studio - b.studio);

  const matchOf = new Map<number, number>();
  const used = new Set<number>();
  for (const pair of pairs) {
    if (matchOf.has(pair.receipt) || used.has(pair.studio)) continue;
    matchOf.set(pair.receipt, pair.studio);
    used.add(pair.studio);
  }

  const reconciled: ReconciledReceipt[] = receipts.map((receipt, r) => {
    const s = matchOf.get(r);
    if (receipt.source === 'adsense') return { ...receipt, status: 'auto', match: null };
    return s === undefined
      ? { ...receipt, status: 'missing', match: null }
      : { ...receipt, status: 'matched', match: studio[s]! };
  });

  const totals = new Map<string, MoneySourceTotal>();
  for (const receipt of reconciled) {
    const total = totals.get(receipt.source) ?? {
      source: receipt.source,
      label: MONEY_SOURCE_LABELS[receipt.source] ?? receipt.source,
      amountCents: 0,
      count: 0,
      missingCount: 0,
    };
    total.amountCents += receipt.amountCents;
    total.count += 1;
    if (receipt.status === 'missing') total.missingCount += 1;
    totals.set(receipt.source, total);
  }

  return {
    receipts: reconciled,
    studioOnly: studio.filter((entry, s) => !used.has(s) && entry.date >= from && entry.date <= to),
    sources: [...totals.values()].sort((a, b) => b.amountCents - a.amountCents),
  };
};

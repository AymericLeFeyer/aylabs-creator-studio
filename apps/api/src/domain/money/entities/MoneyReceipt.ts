import type { Cents } from '../../../shared/money.ts';
import type { IsoDate } from '../../../shared/dates.ts';

/**
 * Les sources de recettes telles que Money les classe (`~/Git/money`, `shared/ledger.ts`).
 * Une source inconnue d'une version plus récente de Money est gardée telle quelle.
 */
export type MoneySourceId =
  'adsense' | 'amazon' | 'domadoo' | 'paypal' | 'affiliations' | 'clients' | (string & {});

export const MONEY_SOURCE_LABELS: Record<string, string> = {
  adsense: 'Google AdSense (YouTube)',
  amazon: 'Amazon Associates',
  domadoo: 'Domadoo',
  paypal: 'PayPal',
  affiliations: 'Autres affiliations',
  clients: 'Clients et partenaires',
};

/**
 * Une rentrée d'argent lue dans Money : une écriture de recette (compte 706…) du grand
 * livre d'Indy. Indy est la source de vérité de ce qui est **arrivé sur le compte** ; le
 * studio, lui, sait **à quoi** ça correspond (une sponso, une plateforme, une vidéo).
 */
export interface MoneyReceipt {
  /** Identifiant stable de l'écriture dans Money (même export = même identifiant). */
  id: string;
  date: IsoDate;
  label: string;
  counterparty: string;
  source: MoneySourceId;
  /** Crédit moins débit : négatif pour un remboursement. */
  amountCents: Cents;
}

/** Ce que Money a répondu. Ne lève jamais : sans configuration ou en panne, c'est dit ici. */
export interface MoneyReceiptsResult {
  configured: boolean;
  error: string | null;
  receipts: MoneyReceipt[];
}

/** Une ligne de revenu du studio, telle que le rapprochement la montre. */
export interface StudioRevenueRef {
  id: string;
  date: IsoDate;
  label: string;
  amountCents: Cents;
  categoryId: string;
  categoryName: string;
  origin: 'manual' | 'product' | 'sponsorship';
}

/**
 * - `matched` : la même somme existe dans le studio, à quelques semaines près ;
 * - `auto` : AdSense, que le studio lit déjà dans YouTube Analytics (rien à saisir) ;
 * - `missing` : arrivé sur le compte, absent du studio — à ajouter ou à rattacher.
 */
export type ReceiptStatus = 'matched' | 'auto' | 'missing';

export interface ReconciledReceipt extends MoneyReceipt {
  status: ReceiptStatus;
  match: StudioRevenueRef | null;
}

export interface MoneySourceTotal {
  source: MoneySourceId;
  label: string;
  amountCents: Cents;
  count: number;
  missingCount: number;
}

export interface MoneyReconciliation {
  configured: boolean;
  error: string | null;
  from: IsoDate;
  to: IsoDate;
  receipts: ReconciledReceipt[];
  sources: MoneySourceTotal[];
  /** Revenus cash du studio sur la période que Money n'a pas (encore) vus arriver. */
  studioOnly: StudioRevenueRef[];
  /** Dernière date présente dans Money : au-delà, l'absence ne veut rien dire. */
  lastMoneyDate: IsoDate | null;
}

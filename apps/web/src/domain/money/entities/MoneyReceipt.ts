/**
 * Les rentrées d'argent lues dans Money (grand livre d'Indy), rapprochées des revenus du
 * studio (`GET /api/money/receipts`). Dupliqué de l'API
 * (`apps/api/src/domain/money/entities/MoneyReceipt.ts`) : toute évolution des deux côtés.
 */
export type ReceiptStatus = 'matched' | 'auto' | 'missing';

export interface StudioRevenueRef {
  id: string;
  date: string;
  label: string;
  amountCents: number;
  categoryId: string;
  categoryName: string;
  origin: 'manual' | 'product' | 'sponsorship';
}

export interface ReconciledReceipt {
  id: string;
  date: string;
  label: string;
  counterparty: string;
  source: string;
  amountCents: number;
  status: ReceiptStatus;
  match: StudioRevenueRef | null;
}

export interface MoneySourceTotal {
  source: string;
  label: string;
  amountCents: number;
  count: number;
  missingCount: number;
}

export interface MoneyReconciliation {
  configured: boolean;
  error: string | null;
  from: string;
  to: string;
  receipts: ReconciledReceipt[];
  sources: MoneySourceTotal[];
  studioOnly: StudioRevenueRef[];
  lastMoneyDate: string | null;
}

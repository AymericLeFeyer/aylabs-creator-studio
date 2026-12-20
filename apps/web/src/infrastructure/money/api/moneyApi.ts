import { request } from '../../http/httpClient.ts';
import type { MoneyReconciliation } from '../../../domain/money/entities/MoneyReceipt.ts';

export const moneyApi = {
  /** Les rentrées vues par Money (Indy) sur la période, rapprochées des revenus. Toujours 200. */
  receipts: (from: string, to: string) =>
    request<MoneyReconciliation>(`/api/money/receipts?from=${from}&to=${to}`),
};

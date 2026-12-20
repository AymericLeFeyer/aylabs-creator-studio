import type { IsoDate } from '../../../shared/dates.ts';
import type { MoneyReceiptsResult } from '../entities/MoneyReceipt.ts';

/** Port : les rentrées d'argent lues dans Money (grand livre d'Indy). Ne lève jamais. */
export interface MoneyLedgerSource {
  receipts(from: IsoDate, to: IsoDate): Promise<MoneyReceiptsResult>;
}

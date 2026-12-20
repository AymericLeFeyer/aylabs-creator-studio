import { addDays, type IsoDate } from '../../../shared/dates.ts';
import type {
  MoneyReconciliation,
  StudioRevenueRef,
} from '../../../domain/money/entities/MoneyReceipt.ts';
import type { MoneyLedgerSource } from '../../../domain/money/repositories/MoneyLedgerSource.ts';
import type { RevenueEntryRepository } from '../../../domain/revenue/repositories/RevenueRepository.ts';
import { MATCH_WINDOW_DAYS, reconcile } from '../../../domain/money/services/reconcile.ts';

/**
 * Les rentrées d'argent vues par Money (Indy), rapprochées des revenus cash du studio.
 *
 * Lecture seule des deux côtés : rien n'est écrit, ni ici ni dans Money. Le geste qui
 * suit un écart (ajouter le revenu, marquer la sponso payée) reste à l'utilisateur, sur
 * l'écran — deux outils qui s'écriraient l'un dans l'autre finiraient par se contredire.
 */
export class GetMoneyReconciliation {
  private readonly money: MoneyLedgerSource;
  private readonly revenues: RevenueEntryRepository;

  constructor(money: MoneyLedgerSource, revenues: RevenueEntryRepository) {
    this.money = money;
    this.revenues = revenues;
  }

  async execute(from: IsoDate, to: IsoDate): Promise<MoneyReconciliation> {
    const result = await this.money.receipts(from, to);
    const empty = {
      from,
      to,
      receipts: [],
      sources: [],
      studioOnly: [],
      lastMoneyDate: null,
    };
    if (!result.configured || result.error) {
      return { configured: result.configured, error: result.error, ...empty };
    }

    // La fenêtre est élargie des deux côtés : une sponso notée payée fin décembre arrive
    // sur le compte en janvier, et doit se retrouver quand on regarde janvier.
    const studio: StudioRevenueRef[] = this.revenues
      .findAll({
        range: { from: addDays(from, -MATCH_WINDOW_DAYS), to: addDays(to, MATCH_WINDOW_DAYS) },
      })
      .filter((entry) => entry.categoryNature === 'cash')
      .map((entry) => ({
        id: entry.id,
        date: entry.date,
        label: entry.label,
        amountCents: entry.amountCents,
        categoryId: entry.categoryId,
        categoryName: entry.categoryName,
        origin: entry.origin,
      }));

    const reconciled = reconcile(result.receipts, studio, from, to);
    const lastMoneyDate = result.receipts.reduce<IsoDate | null>(
      (last, receipt) => (last === null || receipt.date > last ? receipt.date : last),
      null,
    );
    return { configured: true, error: null, from, to, lastMoneyDate, ...reconciled };
  }
}

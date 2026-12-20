import type { IsoDate } from '../../../shared/dates.ts';
import type {
  MoneyReceipt,
  MoneyReceiptsResult,
} from '../../../domain/money/entities/MoneyReceipt.ts';
import type { MoneyLedgerSource } from '../../../domain/money/repositories/MoneyLedgerSource.ts';

const TIMEOUT_MS = 8_000;

interface MoneyEntry {
  id?: unknown;
  date?: unknown;
  label?: unknown;
  counterparty?: unknown;
  kind?: unknown;
  source?: unknown;
  debit?: unknown;
  credit?: unknown;
  opening?: unknown;
}

const num = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;

/**
 * Une écriture du grand livre → une rentrée, ou rien. Seules les recettes (706…) comptent,
 * sans les à-nouveaux : ce sont les mêmes que la synthèse de Money range par source.
 */
const toReceipt = (raw: MoneyEntry): MoneyReceipt | null => {
  if (raw.kind !== 'recette' || raw.opening === true) return null;
  if (typeof raw.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw.date)) return null;
  const amountCents = Math.round(num(raw.credit) - num(raw.debit));
  if (amountCents === 0) return null;
  return {
    id: String(raw.id ?? `${raw.date}:${String(raw.label ?? '')}`),
    date: raw.date,
    label: String(raw.label ?? ''),
    counterparty: String(raw.counterparty ?? ''),
    source: typeof raw.source === 'string' && raw.source ? raw.source : 'clients',
    amountCents,
  };
};

/**
 * Money (`~/Git/money`), la synthèse de la compta à partir du grand livre d'Indy. Le studio
 * le **lit**, en lecture seule (`GET /api/agent/entries`, jeton Bearer) ; il n'y écrit
 * jamais rien. Facultatif : sans adresse ni jeton, aucun appel ne part. Toute erreur est
 * rendue, jamais levée — même parti pris que Fine Print.
 */
export class MoneyClient implements MoneyLedgerSource {
  private readonly baseUrl: string | null;
  private readonly token: string | null;

  constructor(baseUrl: string | null, token: string | null) {
    this.baseUrl = baseUrl;
    this.token = token;
  }

  async receipts(from: IsoDate, to: IsoDate): Promise<MoneyReceiptsResult> {
    if (!this.baseUrl || !this.token) return { configured: false, error: null, receipts: [] };
    const url = `${this.baseUrl}/api/agent/entries?from=${from}&to=${to}`;
    try {
      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${this.token}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.status === 401 || response.status === 403) {
        return { configured: true, error: 'Jeton Money refusé.', receipts: [] };
      }
      if (response.status === 503) {
        return { configured: true, error: "Money n'a pas de jeton configuré.", receipts: [] };
      }
      if (!response.ok) {
        return { configured: true, error: `Money a répondu ${response.status}.`, receipts: [] };
      }
      const text = await response.text();
      // Une page de connexion (Pangolin) répond 200 en HTML : ce n'est pas une réponse de Money.
      if (/^\s*</.test(text)) {
        return {
          configured: true,
          error: "Money a répondu une page HTML (page de connexion ?) : vérifie l'adresse.",
          receipts: [],
        };
      }
      const body = JSON.parse(text) as unknown;
      const entries = Array.isArray(body) ? (body as MoneyEntry[]) : [];
      const receipts = entries
        .map(toReceipt)
        .filter((receipt): receipt is MoneyReceipt => receipt !== null)
        .sort((a, b) => b.date.localeCompare(a.date));
      return { configured: true, error: null, receipts };
    } catch (error) {
      const timedOut = error instanceof Error && error.name === 'TimeoutError';
      return {
        configured: true,
        error: timedOut
          ? 'Money ne répond pas.'
          : `Money injoignable : ${error instanceof Error ? error.message : String(error)}`,
        receipts: [],
      };
    }
  }
}

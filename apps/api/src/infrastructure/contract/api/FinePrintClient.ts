import type {
  ContractBrief,
  ContractBriefResult,
} from '../../../domain/contract/entities/ContractBrief.ts';
import type { ContractBriefSource } from '../../../domain/contract/repositories/ContractBriefSource.ts';

const TIMEOUT_MS = 8_000;

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

const list = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);

/**
 * Normalise une fiche reçue : Fine Print est un autre déploiement, une version plus
 * ancienne ou plus récente ne doit pas faire planter l'écran sur un champ absent.
 */
const toBrief = (raw: Record<string, unknown>): ContractBrief => ({
  id: String(raw.id ?? ''),
  title: String(raw.title ?? 'Contrat'),
  brandName: String(raw.brandName ?? ''),
  status: (raw.status as ContractBrief['status']) ?? 'draft',
  startDate: typeof raw.startDate === 'string' ? raw.startDate : null,
  endDate: typeof raw.endDate === 'string' ? raw.endDate : null,
  tldr: typeof raw.tldr === 'string' && raw.tldr.trim() ? raw.tldr : null,
  mustDo: strings(raw.mustDo),
  mustNotDo: strings(raw.mustNotDo),
  keyPoints: list(raw.keyPoints),
  deadlines: list(raw.deadlines),
  redFlags: list(raw.redFlags),
  analyzedAt: typeof raw.analyzedAt === 'string' ? raw.analyzedAt : null,
  url: String(raw.url ?? ''),
});

/**
 * Fine Print, l'outil de suivi des contrats de marque. Facultatif : sans adresse ni clé,
 * aucun appel ne part et l'écran n'affiche rien. Toute erreur est rendue, jamais levée.
 */
export class FinePrintClient implements ContractBriefSource {
  private readonly baseUrl: string | null;
  private readonly apiKey: string | null;

  constructor(baseUrl: string | null, apiKey: string | null) {
    this.baseUrl = baseUrl;
    this.apiKey = apiKey;
  }

  async forSponsorship(sponsorshipId: string): Promise<ContractBriefResult> {
    if (!this.baseUrl || !this.apiKey) return { configured: false, contracts: [], error: null };
    const url = `${this.baseUrl}/api/studio/sponsorships/${encodeURIComponent(sponsorshipId)}/brief`;
    try {
      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${this.apiKey}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.status === 401) {
        return { configured: true, contracts: [], error: 'Clé Fine Print refusée.' };
      }
      if (response.status === 503) {
        return { configured: true, contracts: [], error: "Fine Print n'a pas de clé configurée." };
      }
      if (!response.ok) {
        return {
          configured: true,
          contracts: [],
          error: `Fine Print a répondu ${response.status}.`,
        };
      }
      const body = (await response.json()) as { contracts?: unknown };
      const contracts = list<Record<string, unknown>>(body.contracts).map(toBrief);
      return { configured: true, contracts, error: null };
    } catch (error) {
      const timedOut = error instanceof Error && error.name === 'TimeoutError';
      return {
        configured: true,
        contracts: [],
        error: timedOut
          ? 'Fine Print ne répond pas.'
          : `Fine Print injoignable : ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }
}

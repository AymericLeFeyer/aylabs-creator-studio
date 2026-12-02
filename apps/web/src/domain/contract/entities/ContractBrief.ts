/**
 * Le résumé d'un contrat de marque, tel que Fine Print le publie
 * (`GET /api/studio/sponsorships/:id/brief`). Le studio ne stocke rien : le contrat vit
 * dans Fine Print, on le relit à l'ouverture d'une fiche. Dupliqué côté API.
 */
export type ContractStatus = 'draft' | 'negotiating' | 'signed' | 'active' | 'ended' | 'cancelled';

export type RedFlagSeverity = 'high' | 'medium' | 'low';

export interface ContractBrief {
  id: string;
  title: string;
  brandName: string;
  status: ContractStatus;
  startDate: string | null;
  endDate: string | null;
  /** `null` tant que le contrat n'a pas été analysé. */
  tldr: string | null;
  mustDo: string[];
  mustNotDo: string[];
  keyPoints: { label: string; detail: string }[];
  deadlines: { date: string | null; label: string }[];
  redFlags: { severity: RedFlagSeverity; title: string; detail: string }[];
  analyzedAt: string | null;
  /** La fiche du contrat dans Fine Print. */
  url: string;
}

/**
 * Ce que rend `GET /api/sponsorships/:id/contract-brief`. Toujours 200 : une erreur de
 * Fine Print est rendue dans `error`, elle ne doit jamais faire échouer la fiche.
 */
export interface ContractBriefResult {
  configured: boolean;
  contracts: ContractBrief[];
  error: string | null;
}

export const CONTRACT_STATUS_LABELS: Record<ContractStatus, string> = {
  draft: 'Brouillon',
  negotiating: 'En négociation',
  signed: 'Signé',
  active: 'En cours',
  ended: 'Terminé',
  cancelled: 'Annulé',
};

export const RED_FLAG_LABELS: Record<RedFlagSeverity, string> = {
  high: 'Important',
  medium: 'À surveiller',
  low: 'Mineur',
};

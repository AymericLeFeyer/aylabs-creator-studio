import type { ContractBriefResult } from '../entities/ContractBrief.ts';

/** Port : les contrats liés à une sponso, lus dans Fine Print. Ne lève jamais. */
export interface ContractBriefSource {
  forSponsorship(sponsorshipId: string): Promise<ContractBriefResult>;
}

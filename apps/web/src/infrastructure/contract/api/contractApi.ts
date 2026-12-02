import { request } from '../../http/httpClient.ts';
import type { ContractBriefResult } from '../../../domain/contract/entities/ContractBrief.ts';

export const contractApi = {
  /** Le TL;DR des contrats liés à une sponso, relu dans Fine Print par l'API. */
  briefForSponsorship: (sponsorshipId: string) =>
    request<ContractBriefResult>(`/api/sponsorships/${sponsorshipId}/contract-brief`),
};

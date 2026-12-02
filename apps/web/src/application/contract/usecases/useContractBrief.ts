import { useQuery } from '@tanstack/react-query';
import { contractApi } from '../../../infrastructure/contract/api/contractApi.ts';
import { queryKeys } from '../../queryKeys.ts';

/**
 * Les contrats liés à une sponso (Fine Print). Aucune écriture du studio ne les change :
 * la clé ne croise aucune racine, et quelques minutes de cache suffisent.
 */
export const useSponsorshipContractBrief = (sponsorshipId: string, enabled = true) =>
  useQuery({
    queryKey: queryKeys.contractBrief(sponsorshipId),
    queryFn: () => contractApi.briefForSponsorship(sponsorshipId),
    staleTime: 5 * 60_000,
    enabled,
  });

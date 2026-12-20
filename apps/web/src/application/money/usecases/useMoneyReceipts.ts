import { useQuery } from '@tanstack/react-query';
import { moneyApi } from '../../../infrastructure/money/api/moneyApi.ts';
import { queryKeys } from '../../queryKeys.ts';

/**
 * Les rentrées d'argent lues dans Money, rapprochées des revenus. Sous la racine
 * `revenues` : ajouter un revenu (toute mutation d'argent invalide `MONEY_ROOTS`) refait le
 * rapprochement. Money n'est réimporté qu'une fois par semaine, une minute de cache suffit.
 */
export const useMoneyReceipts = (from: string, to: string) =>
  useQuery({
    queryKey: queryKeys.moneyReceipts(from, to),
    queryFn: () => moneyApi.receipts(from, to),
    staleTime: 60_000,
    placeholderData: (previous) => previous,
  });

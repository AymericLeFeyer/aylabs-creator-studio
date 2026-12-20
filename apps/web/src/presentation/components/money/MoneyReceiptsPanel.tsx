import { useState } from 'react';
import { AlertCircle, CheckCircle2, Landmark, Plus, Zap } from 'lucide-react';
import { useMoneyReceipts } from '../../../application/money/usecases/useMoneyReceipts.ts';
import type {
  ReconciledReceipt,
  StudioRevenueRef,
} from '../../../domain/money/entities/MoneyReceipt.ts';
import {
  AFFILIATE_CATEGORY_ID,
  SPONSOR_CATEGORY_ID,
} from '../../../domain/category/entities/Category.ts';
import { revenueMaskKey } from '../../../domain/privacy/services/privacy.ts';
import { formatDate } from '../../../shared/format.ts';
import { useFilters } from '../../hooks/useFilters.tsx';
import { usePrivacy, type PrivacyTarget } from '../../hooks/usePrivacy.tsx';
import { Badge } from '../vibe/badge.tsx';
import { Button } from '../vibe/button.tsx';
import { Card, CardDescription, CardHeader, CardTitle } from '../vibe/card.tsx';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../vibe/table.tsx';
import { RevenueDialog } from '../forms/RevenueDialog.tsx';

/**
 * Ce que la confidentialité masque d'une rentrée, selon sa source. PayPal et les clients
 * mêlent sponsos et autres revenus : comme pour `manualCash`, le plus discret décide.
 */
const SOURCE_MASK: Record<string, PrivacyTarget> = {
  adsense: 'adsense',
  amazon: 'affiliation',
  domadoo: 'affiliation',
  affiliations: 'affiliation',
};
const maskOf = (source: string): PrivacyTarget => SOURCE_MASK[source] ?? 'manualCash';

/** La catégorie proposée quand on ajoute au studio une rentrée qu'il n'a pas. */
const categoryFor = (source: string): string =>
  ['amazon', 'domadoo', 'affiliations'].includes(source)
    ? AFFILIATE_CATEGORY_ID
    : SPONSOR_CATEGORY_ID;

const StatusCell = ({
  receipt,
  onAdd,
}: {
  receipt: ReconciledReceipt;
  onAdd: (receipt: ReconciledReceipt) => void;
}) => {
  if (receipt.status === 'auto') {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-muted">
        <Zap className="h-3.5 w-3.5" /> Lu dans YouTube Analytics
      </span>
    );
  }
  if (receipt.status === 'matched' && receipt.match) {
    return (
      <span className="inline-flex min-w-0 items-center gap-1 text-xs">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--positive)]" />
        <span className="truncate" title={receipt.match.label}>
          {receipt.match.label || receipt.match.categoryName}
        </span>
        <span className="shrink-0 text-muted">· {formatDate(receipt.match.date)}</span>
      </span>
    );
  }
  return (
    <span className="flex flex-wrap items-center gap-2">
      <Badge variant="negative">À relier</Badge>
      {receipt.amountCents > 0 && (
        <Button size="sm" variant="outline" onClick={() => onAdd(receipt)}>
          <Plus className="h-3.5 w-3.5" /> Ajouter au studio
        </Button>
      )}
    </span>
  );
};

/**
 * Chiffre d'affaires → Banque : les rentrées d'argent telles qu'Indy les voit arriver sur le
 * compte (lues dans Money), à côté de ce que le studio en sait.
 *
 * Indy est la source de vérité de **ce qui est arrivé** ; le studio sait **à quoi** ça
 * correspond. Une rentrée qu'aucun revenu du studio ne couvre est « à relier » : on
 * l'ajoute d'un clic (formulaire prérempli), ou on passe la sponso concernée en payée.
 * Rien n'est écrit tout seul, ni ici ni dans Money.
 */
export const MoneyReceiptsPanel = () => {
  const { from, to } = useFilters();
  const privacy = usePrivacy();
  const { data, isLoading } = useMoneyReceipts(from, to);
  const [adding, setAdding] = useState<ReconciledReceipt | null>(null);

  const header = (
    <CardHeader>
      <CardTitle className="flex items-center gap-2">
        <Landmark className="h-4 w-4" /> Rentrées sur le compte
      </CardTitle>
      <CardDescription>
        Lues dans Money (grand livre d’Indy) sur la période, et rapprochées des revenus du studio :
        même montant, à 45 jours près.
        {data?.lastMoneyDate && <> Dernière écriture connue : {formatDate(data.lastMoneyDate)}.</>}
      </CardDescription>
    </CardHeader>
  );

  if (isLoading || !data) {
    return (
      <Card>
        {header}
        <p className="px-6 pb-6 text-sm text-muted">Chargement…</p>
      </Card>
    );
  }

  if (!data.configured || data.error) {
    return (
      <Card>
        {header}
        <p className="flex items-start gap-2 px-6 pb-6 text-sm text-muted">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          {data.error ??
            'Money n’est pas branché : renseigne MONEY_URL et MONEY_TOKEN dans la stack du studio.'}
        </p>
      </Card>
    );
  }

  const missing = data.receipts.filter((receipt) => receipt.status === 'missing').length;

  return (
    <div className="space-y-4">
      <Card>
        {header}
        <div className="flex flex-wrap gap-2 px-6 pb-4">
          {data.sources.map((source) => (
            <span key={source.source} className="chip max-w-full flex-wrap border-line bg-panel-2">
              {source.label} ·{' '}
              <span className="num">
                {privacy.money(source.amountCents, maskOf(source.source))}
              </span>
              {source.missingCount > 0 && (
                <span className="text-[var(--negative)]"> · {source.missingCount} à relier</span>
              )}
            </span>
          ))}
          {data.sources.length === 0 && (
            <span className="text-sm text-muted">Aucune rentrée dans Indy sur la période.</span>
          )}
        </div>
        {data.receipts.length > 0 && (
          <>
            {missing > 0 && (
              <p className="px-6 pb-2 text-sm text-[var(--negative)]">
                {missing} rentrée{missing > 1 ? 's' : ''} sans revenu correspondant dans le studio.
              </p>
            )}
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="hidden sm:table-cell">Date</TableHead>
                  <TableHead>Tiers</TableHead>
                  <TableHead className="hidden md:table-cell">Source</TableHead>
                  <TableHead className="text-right">Montant</TableHead>
                  <TableHead className="hidden sm:table-cell">Dans le studio</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.receipts.map((receipt) => (
                  <TableRow key={receipt.id}>
                    <TableCell className="hidden whitespace-nowrap sm:table-cell">
                      {formatDate(receipt.date)}
                    </TableCell>
                    <TableCell className="max-w-[13rem] sm:max-w-[18rem]">
                      <div className="truncate font-medium" title={receipt.label}>
                        {receipt.counterparty || receipt.label}
                      </div>
                      <div className="truncate text-xs text-muted">
                        <span className="sm:hidden">{formatDate(receipt.date)} · </span>
                        {receipt.label}
                      </div>
                      {/* Sur téléphone, le statut passe sous le tiers : une 5e colonne ne tient pas. */}
                      <div className="mt-1 sm:hidden">
                        <StatusCell receipt={receipt} onAdd={setAdding} />
                      </div>
                    </TableCell>
                    <TableCell className="hidden whitespace-nowrap text-muted md:table-cell">
                      {data.sources.find((source) => source.source === receipt.source)?.label ??
                        receipt.source}
                    </TableCell>
                    <TableCell className="num whitespace-nowrap text-right">
                      {privacy.money(receipt.amountCents, maskOf(receipt.source))}
                    </TableCell>
                    <TableCell className="hidden max-w-[20rem] sm:table-cell">
                      <StatusCell receipt={receipt} onAdd={setAdding} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </>
        )}
      </Card>

      {data.studioOnly.length > 0 && <StudioOnlyCard entries={data.studioOnly} />}

      <RevenueDialog
        open={adding !== null}
        onOpenChange={(open) => !open && setAdding(null)}
        draft={
          adding && {
            key: adding.id,
            categoryId: categoryFor(adding.source),
            date: adding.date,
            amountCents: adding.amountCents,
            label: adding.counterparty || adding.label,
            notes: `Rentrée vue dans Indy (Money) : ${adding.label}`,
          }
        }
      />
    </div>
  );
};

/**
 * L'autre sens : des revenus cash du studio qu'Indy n'a pas vus arriver. Souvent une sponso
 * notée payée avant le virement, ou une rentrée pas encore importée dans Money.
 */
const StudioOnlyCard = ({ entries }: { entries: StudioRevenueRef[] }) => {
  const privacy = usePrivacy();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Dans le studio, pas vu dans Indy</CardTitle>
        <CardDescription>
          Revenus cash de la période sans rentrée du même montant dans Money : virement pas encore
          arrivé, export d’Indy pas encore importé, ou montant différent (TVA, frais PayPal).
        </CardDescription>
      </CardHeader>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="hidden sm:table-cell">Date</TableHead>
            <TableHead>Libellé</TableHead>
            <TableHead className="hidden sm:table-cell">Catégorie</TableHead>
            <TableHead className="text-right">Montant</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {entries.map((entry) => (
            <TableRow key={entry.id}>
              <TableCell className="hidden whitespace-nowrap sm:table-cell">
                {formatDate(entry.date)}
              </TableCell>
              <TableCell className="max-w-[12rem] sm:max-w-[20rem]">
                <div className="truncate">{entry.label}</div>
                <div className="truncate text-xs text-muted sm:hidden">
                  {formatDate(entry.date)} · {entry.categoryName}
                </div>
              </TableCell>
              <TableCell className="hidden text-muted sm:table-cell">
                {entry.categoryName}
              </TableCell>
              <TableCell className="num whitespace-nowrap text-right">
                {privacy.money(entry.amountCents, revenueMaskKey(entry.categoryId, 'cash'))}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
};

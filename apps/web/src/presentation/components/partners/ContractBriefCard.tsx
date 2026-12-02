import { useState } from 'react';
import { AlertTriangle, ChevronDown, ExternalLink, FileText } from 'lucide-react';
import { useSponsorshipContractBrief } from '../../../application/contract/usecases/useContractBrief.ts';
import {
  CONTRACT_STATUS_LABELS,
  RED_FLAG_LABELS,
  type ContractBrief,
  type RedFlagSeverity,
} from '../../../domain/contract/entities/ContractBrief.ts';
import { cn } from '../../../shared/cn.ts';
import { formatDate } from '../../../shared/format.ts';
import { Badge } from '../ui/badge.tsx';

const SEVERITY_BADGES: Record<RedFlagSeverity, 'negative' | 'expense' | 'secondary'> = {
  high: 'negative',
  medium: 'expense',
  low: 'secondary',
};

const SEVERITY_RANK: Record<RedFlagSeverity, number> = { high: 0, medium: 1, low: 2 };

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="space-y-1">
    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{title}</p>
    {children}
  </div>
);

const Bullets = ({ items, tone }: { items: string[]; tone?: 'positive' | 'negative' }) => (
  <ul className="space-y-0.5 text-sm">
    {items.map((item, index) => (
      <li key={index} className="flex gap-2">
        <span
          className={cn(
            'mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-muted-foreground',
            tone === 'positive' && 'bg-[var(--positive)]',
            tone === 'negative' && 'bg-[var(--negative)]',
          )}
        />
        <span className="min-w-0">{item}</span>
      </li>
    ))}
  </ul>
);

const ContractBody = ({ contract }: { contract: ContractBrief }) => {
  const redFlags = [...contract.redFlags].sort(
    (a, b) => (SEVERITY_RANK[a.severity] ?? 3) - (SEVERITY_RANK[b.severity] ?? 3),
  );
  return (
    <div className="space-y-3 rounded-md border border-border bg-muted/30 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{contract.title}</span>
        <Badge variant="outline">
          {CONTRACT_STATUS_LABELS[contract.status] ?? contract.status}
        </Badge>
        {contract.url && (
          <a
            href={contract.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground hover:underline"
          >
            Ouvrir dans Fine Print
            <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </div>
      {(contract.startDate || contract.endDate) && (
        <p className="text-xs text-muted-foreground">
          {contract.startDate ? formatDate(contract.startDate) : '…'} →{' '}
          {contract.endDate ? formatDate(contract.endDate) : '…'}
        </p>
      )}

      {contract.tldr === null ? (
        <p className="text-sm text-muted-foreground">
          Pas encore analysé : lance l’analyse dans Fine Print.
        </p>
      ) : (
        <>
          <p className="whitespace-pre-line text-sm">{contract.tldr}</p>

          {(contract.mustDo.length > 0 || contract.mustNotDo.length > 0) && (
            <div className="grid gap-3 sm:grid-cols-2">
              {contract.mustDo.length > 0 && (
                <Section title="À faire">
                  <Bullets items={contract.mustDo} tone="positive" />
                </Section>
              )}
              {contract.mustNotDo.length > 0 && (
                <Section title="À ne pas faire">
                  <Bullets items={contract.mustNotDo} tone="negative" />
                </Section>
              )}
            </div>
          )}

          {contract.deadlines.length > 0 && (
            <Section title="Échéances">
              <ul className="space-y-0.5 text-sm">
                {contract.deadlines.map((deadline, index) => (
                  <li key={index} className="flex gap-2">
                    <span className="w-24 shrink-0 tabular text-muted-foreground">
                      {deadline.date ? formatDate(deadline.date) : 'sans date'}
                    </span>
                    <span className="min-w-0">{deadline.label}</span>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {contract.keyPoints.length > 0 && (
            <Section title="Points clés">
              <dl className="space-y-1 text-sm">
                {contract.keyPoints.map((point, index) => (
                  <div key={index}>
                    <dt className="font-medium">{point.label}</dt>
                    <dd className="text-muted-foreground">{point.detail}</dd>
                  </div>
                ))}
              </dl>
            </Section>
          )}

          {redFlags.length > 0 && (
            <Section title="Signaux d’alerte">
              <ul className="space-y-1.5 text-sm">
                {redFlags.map((flag, index) => (
                  <li key={index} className="flex items-start gap-2">
                    <Badge
                      variant={SEVERITY_BADGES[flag.severity] ?? 'secondary'}
                      className="shrink-0"
                    >
                      {RED_FLAG_LABELS[flag.severity] ?? flag.severity}
                    </Badge>
                    <span className="min-w-0">
                      <span className="font-medium">{flag.title}</span>
                      {flag.detail && (
                        <span className="text-muted-foreground"> — {flag.detail}</span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </>
      )}
    </div>
  );
};

/**
 * Le TL;DR du contrat d'une sponso, lu dans Fine Print (l'outil des contrats de marque).
 * Rien du tout tant que Fine Print n'est pas configuré : une carte vide se lirait comme une
 * panne. Repliable, parce qu'on le relit au moment d'écrire ou de tourner, pas en continu.
 */
export const ContractBriefCard = ({
  sponsorshipId,
  defaultOpen = false,
  className,
}: {
  sponsorshipId: string;
  defaultOpen?: boolean;
  className?: string;
}) => {
  const { data } = useSponsorshipContractBrief(sponsorshipId);
  const [open, setOpen] = useState(defaultOpen);

  if (!data?.configured) return null;

  const contracts = data.contracts;
  const highFlags = contracts.reduce(
    (total, contract) =>
      total + contract.redFlags.filter((flag) => flag.severity === 'high').length,
    0,
  );

  if (data.error) {
    return (
      <p className={cn('text-xs text-muted-foreground', className)}>
        Contrat indisponible : {data.error}
      </p>
    );
  }
  if (contracts.length === 0) {
    return <p className={cn('text-xs text-muted-foreground', className)}>Aucun contrat lié.</p>;
  }

  return (
    <div className={cn('space-y-2', className)}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center gap-2 text-left text-xs font-medium text-muted-foreground hover:text-foreground"
        aria-expanded={open}
      >
        <FileText className="h-3.5 w-3.5" />
        <span>{contracts.length > 1 ? `${contracts.length} contrats` : 'Contrat'} — TL;DR</span>
        {highFlags > 0 && (
          <span className="inline-flex items-center gap-1 text-[var(--negative)]">
            <AlertTriangle className="h-3 w-3" />
            {highFlags} alerte{highFlags > 1 ? 's' : ''}
          </span>
        )}
        <ChevronDown
          className={cn('ml-auto h-3.5 w-3.5 transition-transform', open && 'rotate-180')}
        />
      </button>
      {open && contracts.map((contract) => <ContractBody key={contract.id} contract={contract} />)}
    </div>
  );
};

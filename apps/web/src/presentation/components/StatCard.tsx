import type { ReactNode } from 'react';
import { TrendingDown, TrendingUp } from 'lucide-react';
import { Card } from './vibe/card.tsx';
import { formatPercent } from '../../shared/format.ts';
import { cn } from '../../shared/cn.ts';
import { useWidgetOverrides } from '../dashboard/widgetContext.ts';

interface StatCardProps {
  label: string;
  value: string;
  /** Variation par rapport à la période précédente, `null` si non comparable. */
  change?: number | null;
  hint?: string;
  icon?: ReactNode;
  accent?: string;
  /**
   * Détail déplié au survol : ce que le chiffre agrège. Rendu dans un panneau flottant,
   * pas dans la carte — le tableau de bord doit rester une grille de chiffres lisible
   * d'un coup d'œil, et le détail ne se lit que quand on le cherche.
   */
  details?: ReactNode;
}

export const StatCard = ({
  label: originalLabel,
  value,
  change,
  hint: originalHint,
  icon: originalIcon,
  accent,
  details,
}: StatCardProps) => {
  // Posée sur le dashboard, la carte prend les retouches du bloc (titre, sous-titre, icône).
  const overrides = useWidgetOverrides();
  const label = overrides?.title ?? originalLabel;
  const hint = overrides?.description ?? originalHint;
  const OverrideIcon = overrides?.icon;
  const icon = OverrideIcon ? <OverrideIcon className="h-4 w-4" /> : originalIcon;
  const hasChange = change !== undefined && change !== null && Number.isFinite(change);
  const positive = hasChange && change > 0;

  return (
    <Card
      className={cn('group relative p-4', details && 'cursor-help')}
      // Focusable seulement quand il y a quelque chose à déplier : le panneau s'ouvre
      // aussi au clavier, pas uniquement à la souris.
      tabIndex={details ? 0 : undefined}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-medium uppercase tracking-wide text-muted">{label}</span>
        {icon && <span className="text-muted">{icon}</span>}
      </div>

      <p
        className="mt-2 text-2xl font-semibold tabular"
        style={accent ? { color: accent } : undefined}
      >
        {value}
      </p>

      <div className="mt-1 flex items-center gap-2">
        {hasChange && (
          <span
            className={cn(
              'flex shrink-0 items-center gap-0.5 whitespace-nowrap text-xs font-medium',
              positive ? 'text-[var(--positive)]' : 'text-[var(--negative)]',
            )}
          >
            {positive ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
            {formatPercent(change)}
          </span>
        )}
        {hint && <span className="text-xs text-muted">{hint}</span>}
      </div>

      {details && (
        // Centré sous la carte plutôt qu'aligné à un bord : la même classe convient à
        // la première comme à la dernière colonne de la grille. Masquée (et non transparente)
        // hors survol : invisible, elle élargirait quand même la page sur la dernière colonne.
        <div className="chart-tip pointer-events-none absolute left-1/2 top-full z-30 mt-1 hidden w-80 max-w-[90vw] -translate-x-1/2 !p-3 group-focus-within:block group-hover:block">
          {details}
        </div>
      )}
    </Card>
  );
};

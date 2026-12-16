import { useState, type FocusEvent, type PointerEvent, type ReactNode } from 'react';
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

type TipAlign = 'center' | 'start' | 'end';

const TIP_ALIGN: Record<TipAlign, string> = {
  center: 'left-1/2 -translate-x-1/2',
  start: 'left-0',
  end: 'right-0',
};

/**
 * Où accrocher le détail sous la carte : centré, sauf s'il sortirait de la zone des écrans
 * (`main`). Plus large que la carte, il passerait sinon sous la barre latérale à gauche
 * (fixe, au-dessus des panneaux) ou hors de l'écran à droite.
 */
const tipAlign = (card: HTMLElement): TipAlign => {
  const rect = card.getBoundingClientRect();
  const bounds = card.closest('main')?.getBoundingClientRect();
  const left = Math.max(bounds?.left ?? 0, 0) + 8;
  const right = Math.min(bounds?.right ?? window.innerWidth, window.innerWidth) - 8;
  const half = Math.min(320, window.innerWidth * 0.9) / 2;
  const center = rect.left + rect.width / 2;
  if (center - half < left) return 'start';
  if (center + half > right) return 'end';
  return 'center';
};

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
  const [align, setAlign] = useState<TipAlign>('center');
  const place = (event: PointerEvent<HTMLDivElement> | FocusEvent<HTMLDivElement>) => {
    if (details) setAlign(tipAlign(event.currentTarget));
  };

  return (
    <Card
      className={cn('group relative p-4', details && 'cursor-help')}
      // Focusable seulement quand il y a quelque chose à déplier : le panneau s'ouvre
      // aussi au clavier, pas uniquement à la souris.
      tabIndex={details ? 0 : undefined}
      onPointerEnter={place}
      onFocus={place}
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
        // Centré sous la carte, ou calé sur un de ses bords quand il sortirait de la zone des
        // écrans (`tipAlign`). Masqué (et non transparent) hors survol : invisible, il
        // élargirait quand même la page sur la dernière colonne.
        <div
          className={cn(
            'chart-tip pointer-events-none absolute top-full z-30 mt-1 hidden w-80 max-w-[90vw] !p-3 group-focus-within:block group-hover:block',
            TIP_ALIGN[align],
          )}
        >
          {details}
        </div>
      )}
    </Card>
  );
};

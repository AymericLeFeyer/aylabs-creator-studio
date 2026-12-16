import type { BadgeTone, NavBadge } from '../navBadges.ts';
import { cn } from '../../shared/cn.ts';

/** Pastille chiffrée : filet et texte de l'état (Vibe Design), fond léger. */
const TONES: Record<BadgeTone, string> = {
  neutral: 'border border-line bg-panel-2 text-muted',
  warning: 'border border-warn/50 bg-warn/15 text-warn',
  danger: 'border border-bad/50 bg-bad/15 text-bad',
};

/** Le point seul : couleur pleine et halo, comme les voyants de Vibe Design. */
const DOTS: Record<BadgeTone, string> = {
  neutral: 'bg-muted/60',
  warning: 'bg-warn shadow-[0_0_6px_var(--warn)]',
  danger: 'bg-bad shadow-[0_0_6px_var(--bad)]',
};

/**
 * La pastille d'une entrée de menu.
 *
 * Un nombre quand il y a quelque chose à compter, un **point** quand le compte est nul
 * mais qu'une alerte reste à lire (une vidéo publiée incomplète alors que la file est
 * vide) — une pastille « 0 » se lirait comme « rien à faire », l'inverse de ce qu'elle
 * voudrait dire. Rien du tout sinon.
 *
 * `dot` force le point : la barre repliée et les onglets du bas n'ont pas la place d'un
 * nombre à côté de l'icône.
 */
export const NavBadgePill = (props: {
  badge: NavBadge | undefined;
  dot?: boolean;
  className?: string;
}) => {
  const ready = props.badge?.ready ?? 0;
  if (ready === 0) return <MainPill {...props} />;
  const label = `${ready} terminée${ready > 1 ? 's' : ''}, en attente de publication`;
  return (
    <>
      <MainPill {...props} />
      {props.dot ? (
        <span
          className={cn(
            'h-2 w-2 shrink-0 rounded-full bg-[var(--in-kind)] shadow-[0_0_6px_var(--in-kind)]',
            props.className,
            props.badge?.count || props.badge?.reasons.length ? 'translate-x-2.5' : '',
          )}
          title={label}
          aria-label={label}
        />
      ) : (
        <span
          className="flex h-[1.125rem] min-w-[1.125rem] shrink-0 items-center justify-center rounded-full border border-[var(--in-kind)]/50 bg-[var(--in-kind)]/15 px-1 text-[10px] font-semibold tabular leading-none text-[var(--in-kind)]"
          title={label}
          aria-label={label}
        >
          {ready}
        </span>
      )}
    </>
  );
};

const MainPill = ({
  badge,
  dot = false,
  className,
}: {
  badge: NavBadge | undefined;
  dot?: boolean;
  className?: string;
}) => {
  if (!badge || (badge.count === 0 && badge.reasons.length === 0)) return null;

  const label =
    badge.reasons.length === 1
      ? badge.reasons[0]!.title
      : badge.reasons.length > 0
        ? `${badge.reasons.length} point(s) à traiter`
        : (badge.label ?? `${badge.count} en cours`);

  if (dot || badge.count === 0) {
    return (
      <span
        className={cn('h-2 w-2 shrink-0 rounded-full', DOTS[badge.tone], className)}
        title={label}
        aria-label={label}
      />
    );
  }

  return (
    <span
      className={cn(
        'flex h-[1.125rem] min-w-[1.125rem] shrink-0 items-center justify-center rounded-full px-1 text-[10px] font-semibold tabular leading-none',
        TONES[badge.tone],
        className,
      )}
      title={label}
      aria-label={label}
    >
      {badge.text ?? (badge.count > 99 ? '99+' : badge.count)}
    </span>
  );
};

import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../../shared/cn.ts';

/** Pastille de Vibe Design (`.chip`) : filet et texte de la couleur, fond très léger. */
const badgeVariants = cva('chip whitespace-nowrap font-medium transition-colors', {
  variants: {
    variant: {
      default: 'border-hud/45 bg-hud/10 text-hud',
      secondary: 'border-line bg-panel-2 text-muted',
      outline: 'border-line text-text',
      positive: 'border-[var(--positive)]/40 bg-[var(--positive)]/10 text-[var(--positive)]',
      negative: 'border-[var(--negative)]/40 bg-[var(--negative)]/10 text-[var(--negative)]',
      inKind: 'border-[var(--in-kind)]/40 bg-[var(--in-kind)]/10 text-[var(--in-kind)]',
      cash: 'border-[var(--cash)]/40 bg-[var(--cash)]/10 text-[var(--cash)]',
      expense: 'border-[var(--expense)]/40 bg-[var(--expense)]/10 text-[var(--expense)]',
    },
  },
  defaultVariants: { variant: 'default' },
});

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export const Badge = ({ className, variant, ...props }: BadgeProps) => (
  <span className={cn(badgeVariants({ variant }), className)} {...props} />
);

export { badgeVariants };

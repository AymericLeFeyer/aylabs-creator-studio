import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../../shared/cn.ts';

/**
 * Le bouton du studio, sur la classe `.btn` de Vibe Design : filet, fond de panneau, texte
 * qui s'allume en cyan au survol. `default` est l'action principale (`.btn-primary`).
 */
const buttonVariants = cva(
  'btn whitespace-nowrap font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hud/40 disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'btn-primary',
        destructive:
          'border-bad/50 bg-bad/10 text-bad hover:border-bad hover:bg-bad/20 hover:text-bad',
        outline: '',
        secondary: 'border-transparent bg-panel-2 text-text',
        ghost:
          'border-transparent bg-transparent text-muted hover:border-transparent hover:bg-panel-2',
        link: 'h-auto border-transparent bg-transparent px-0 text-hud underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-9 px-4 py-2',
        sm: 'h-8 px-3 py-1 text-xs',
        lg: 'h-10 px-6',
        icon: 'h-9 w-9 p-0',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />
    );
  },
);
Button.displayName = 'Button';

export { buttonVariants };

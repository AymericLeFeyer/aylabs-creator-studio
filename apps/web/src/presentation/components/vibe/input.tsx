import * as React from 'react';
import { cn } from '../../../shared/cn.ts';

const FIELD =
  'w-full rounded-md border border-line bg-panel-2 text-sm text-text transition-colors placeholder:text-faint focus-visible:border-hud focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-hud/15 disabled:cursor-not-allowed disabled:opacity-50';

/** Champ texte : le style des champs de Vibe Design (fond de panneau, filet cyan au focus). */
export const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<'input'>>(
  ({ className, type, ...props }, ref) => (
    <input
      type={type}
      ref={ref}
      className={cn('flex h-9 px-3 py-1', FIELD, className)}
      {...props}
    />
  ),
);
Input.displayName = 'Input';

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.ComponentProps<'textarea'>>(
  ({ className, ...props }, ref) => (
    <textarea
      ref={ref}
      className={cn('flex min-h-[70px] px-3 py-2', FIELD, className)}
      {...props}
    />
  ),
);
Textarea.displayName = 'Textarea';

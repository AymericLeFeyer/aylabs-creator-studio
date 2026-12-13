import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '../../../shared/cn.ts';

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

/**
 * La fenêtre : une fenêtre HUD de Vibe Design (`.hud-pop`, coins coupés, crochets, ouverture
 * façon projection) posée sur un voile. Radix n'apporte que le comportement (focus, Échap,
 * clic en dehors, portail). `hud-dialog` coupe le balayage, qui ferait défiler le contenu.
 */
export const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>
>(({ className, children, ...props }, ref) => (
  <DialogPrimitive.Portal>
    <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px]" />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        'hud-pop hud-dialog fixed left-1/2 top-1/2 z-50 w-[calc(100vw-1.5rem)] max-w-lg -translate-x-1/2 -translate-y-1/2',
        'max-h-[90dvh] overflow-y-auto p-5 text-text sm:p-6',
        className,
      )}
      style={{ ['--origin' as string]: 'center' }}
      {...props}
    >
      <span className="hud-corner right-1 top-1 border-r-[1.5px] border-t-[1.5px]" aria-hidden />
      <span className="hud-corner bottom-1 left-1 border-b-[1.5px] border-l-[1.5px]" aria-hidden />
      {children}
      <DialogPrimitive.Close className="absolute right-4 top-4 rounded-sm text-faint transition-colors hover:text-text focus:outline-none focus-visible:ring-2 focus-visible:ring-hud/40">
        <X className="h-4 w-4" />
        <span className="sr-only">Fermer</span>
      </DialogPrimitive.Close>
    </DialogPrimitive.Content>
  </DialogPrimitive.Portal>
));
DialogContent.displayName = DialogPrimitive.Content.displayName;

export const DialogHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      'relative mb-4 flex flex-col gap-1.5 border-b border-hud/20 pb-3 pr-6',
      className,
    )}
    {...props}
  />
);

export const DialogFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn('relative mt-6 flex flex-wrap justify-end gap-2', className)} {...props} />
);

export const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn('font-display text-lg font-semibold leading-tight text-text', className)}
    {...props}
  />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName;

export const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn('text-sm text-muted', className)}
    {...props}
  />
));
DialogDescription.displayName = DialogPrimitive.Description.displayName;

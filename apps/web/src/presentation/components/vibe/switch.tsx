import * as React from 'react';
import * as SwitchPrimitive from '@radix-ui/react-switch';
import { cn } from '../../../shared/cn.ts';

export const Switch = React.forwardRef<
  React.ElementRef<typeof SwitchPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof SwitchPrimitive.Root>
>(({ className, ...props }, ref) => (
  <SwitchPrimitive.Root
    ref={ref}
    className={cn(
      'peer inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors',
      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hud/40 disabled:cursor-not-allowed disabled:opacity-50',
      'data-[state=checked]:border-hud/70 data-[state=checked]:bg-hud/25 data-[state=checked]:shadow-[0_0_10px_color-mix(in_srgb,var(--hud)_30%,transparent)]',
      'data-[state=unchecked]:border-line data-[state=unchecked]:bg-panel-2',
      className,
    )}
    {...props}
  >
    <SwitchPrimitive.Thumb className="pointer-events-none block h-3.5 w-3.5 rounded-full shadow transition-transform data-[state=checked]:translate-x-[18px] data-[state=checked]:bg-hud data-[state=unchecked]:translate-x-[2px] data-[state=unchecked]:bg-muted" />
  </SwitchPrimitive.Root>
));
Switch.displayName = SwitchPrimitive.Root.displayName;

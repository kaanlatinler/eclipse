import type { ReactElement } from 'react';
import { Tooltip as Radix } from 'radix-ui';

export const TooltipProvider = Radix.Provider;

interface TooltipProps {
  label: string;
  side?: 'top' | 'right' | 'bottom' | 'left';
  /** Exactly one control. It needs a name of its own, because this one is only seen. */
  children: ReactElement;
}

/** Says what a control does, to the mouse and to the keyboard. */
export function Tooltip({ label, side = 'top', children }: TooltipProps) {
  return (
    <Radix.Root disableHoverableContent>
      {/* It repeats the name of the control, so nobody needs to hear it as well. */}
      <Radix.Trigger asChild aria-describedby={undefined}>
        {children}
      </Radix.Trigger>
      <Radix.Portal>
        <Radix.Content
          side={side}
          sideOffset={6}
          collisionPadding={8}
          className="bg-moonlight text-umbra pointer-events-none z-40 max-w-60 truncate rounded-md px-2 py-1 text-xs font-medium shadow-lg"
        >
          {label}
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}

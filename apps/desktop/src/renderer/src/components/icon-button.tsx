import type { ComponentProps } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '../lib/cn.js';
import { Tooltip } from './tooltip.js';

interface IconButtonProps extends Omit<ComponentProps<'button'>, 'children'> {
  label: string;
  Icon: LucideIcon;
}

/** A button without words. Its label is there for screen readers, and as a tooltip. */
export function IconButton({ label, Icon, className, ...props }: IconButtonProps) {
  return (
    <Tooltip label={label}>
      <button
        type="button"
        aria-label={label}
        className={cn(
          'text-muted hover:text-moonlight hover:bg-line aria-pressed:text-moonlight aria-pressed:bg-raised grid size-8 shrink-0 place-items-center rounded-lg disabled:pointer-events-none disabled:opacity-40',
          className,
        )}
        {...props}
      >
        <Icon size={18} aria-hidden />
      </button>
    </Tooltip>
  );
}

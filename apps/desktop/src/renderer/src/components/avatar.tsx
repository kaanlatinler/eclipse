import { cn } from '../lib/cn.js';

interface AvatarProps {
  name: string;
  color?: string | null;
  className?: string;
}

/** The first letters of a name on a disc of the person's color. */
export function Avatar({ name, color, className }: AvatarProps) {
  const letters = name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? '')
    .join('');
  return (
    <span
      aria-hidden
      className={cn(
        'bg-raised grid size-9 shrink-0 place-items-center rounded-full text-sm font-semibold uppercase',
        className,
      )}
      // The color is one of ours to paint with: the API only accepts #rrggbb.
      style={color ? { boxShadow: `inset 0 0 0 2px ${color}` } : undefined}
    >
      {letters}
    </span>
  );
}

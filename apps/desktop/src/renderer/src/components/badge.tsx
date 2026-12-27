import { cn } from '../lib/cn.js';

interface BadgeProps {
  /** How many messages mention the person. Without any, a dot says that there is something new. */
  count: number;
  shown: boolean;
  className?: string;
}

export function Badge({ count, shown, className }: BadgeProps) {
  if (!shown) return null;
  return count > 0 ? (
    <span
      className={cn(
        'bg-violet text-umbra min-w-5 rounded-full px-1.5 text-center text-xs leading-5 font-bold tabular-nums',
        className,
      )}
    >
      {count >= 100 ? '99+' : count}
      <span className="sr-only"> mentions</span>
    </span>
  ) : (
    <span aria-hidden className={cn('bg-moonlight size-2.5 rounded-full', className)} />
  );
}

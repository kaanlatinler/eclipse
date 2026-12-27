import { cn } from '@/lib/cn';

/** Keys to press together. */
export function Keys({ keys, large }: { keys: readonly string[]; large?: boolean }) {
  return (
    <span className={cn('flex shrink-0', large ? 'gap-2 sm:gap-3' : 'gap-1.5')}>
      {keys.map((key) => (
        <kbd
          key={key}
          className={cn(
            'border-line bg-penumbra grid place-items-center border font-sans font-semibold',
            large
              ? 'h-[clamp(4.25rem,8.5vw,8rem)] min-w-[clamp(4.25rem,8.5vw,8rem)] rounded-2xl border-b-[6px] px-[clamp(1rem,2vw,2rem)] text-[clamp(1.35rem,2.8vw,2.5rem)] tracking-tight'
              : 'h-8 min-w-8 rounded-md border-b-2 px-2 text-sm',
          )}
        >
          {key}
        </kbd>
      ))}
    </span>
  );
}

import { cn } from '@/lib/cn';

export type Phase = 'apart' | 'approaching' | 'total';

/** How far the moon is from the light, in the units of the picture. */
const OFFSET: Record<Phase, string> = {
  apart: 'translate(62 -62)',
  approaching: 'translate(13.2 -13.2)',
  total: 'translate(0 0)',
};

/** The mark of the app in one of its phases. The moon has the color of what is behind it. */
export function Mark({
  phase = 'approaching',
  moon = 'fill-void',
  className,
}: {
  phase?: Phase;
  moon?: string;
  className?: string;
}) {
  return (
    <svg viewBox="0 0 200 200" className={cn('overflow-hidden', className)} aria-hidden="true">
      <circle
        cx="100"
        cy="100"
        r="100"
        className={phase === 'total' ? 'fill-corona' : 'fill-violet'}
      />
      <g transform={OFFSET[phase]}>
        <circle cx="100" cy="100" r={phase === 'total' ? 94 : 90} className={moon} />
      </g>
    </svg>
  );
}

export type Phase = 'approaching' | 'apart' | 'total';

const MOON_OFFSET: Record<Phase, string> = {
  apart: 'translate-x-[62px]',
  approaching: 'translate-x-[26px]',
  total: 'translate-x-0',
};

/** The Eclipse mark. How far the disc covers the light shows the connection. */
export function EclipseMark({ phase, className }: { phase: Phase; className?: string }) {
  const live = phase === 'total';
  return (
    <svg viewBox="0 0 200 120" className={className} aria-hidden="true">
      <circle
        cx="100"
        cy="60"
        r="41"
        className={`transition-colors duration-700 ${live ? 'fill-corona' : 'fill-violet-deep'}`}
      />
      <circle
        cx="100"
        cy="60"
        r="38"
        className={`fill-umbra ease-orbit transition-transform duration-1000 motion-reduce:transition-none ${MOON_OFFSET[phase]}`}
      />
    </svg>
  );
}

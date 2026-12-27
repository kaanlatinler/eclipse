import type { ReactNode } from 'react';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { cn } from '@/lib/cn';

const LOOKS = {
  primary: 'bg-violet text-umbra hover:bg-violet-bright',
  quiet: 'bg-raised text-moonlight hover:bg-line',
  dark: 'bg-umbra text-moonlight hover:bg-raised',
  outline: 'text-umbra ring-umbra/45 hover:ring-umbra ring-1 ring-inset',
};

/** A link that looks like the buttons of the app. */
export function Action({
  href,
  look = 'primary',
  outside,
  className,
  children,
}: {
  href: string;
  look?: keyof typeof LOOKS;
  /** What to tell people about a link that leaves the website. */
  outside?: string;
  className?: string;
  children: ReactNode;
}) {
  const classes = cn(
    'inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-6 py-2.5 text-center text-[1.0625rem] leading-tight font-semibold transition-[background-color,box-shadow,transform] duration-200 active:scale-[0.98]',
    LOOKS[look],
    className,
  );
  if (!outside) {
    return (
      <Link href={href} className={classes}>
        {children}
      </Link>
    );
  }
  return (
    <a href={href} target="_blank" rel="noreferrer" className={classes}>
      {children}
      <ArrowUpRight size={18} aria-hidden />
      <span className="sr-only">{outside}</span>
    </a>
  );
}

const TONES = {
  violet: 'text-violet-bright decoration-violet/50 hover:decoration-violet-bright',
  /** On a violet surface. */
  dark: 'text-umbra decoration-umbra/50 hover:decoration-umbra font-semibold',
};

/** A link within text. */
export function TextLink({
  href,
  tone = 'violet',
  outside,
  className,
  children,
}: {
  href: string;
  tone?: keyof typeof TONES;
  outside?: string;
  className?: string;
  children: ReactNode;
}) {
  const classes = cn('underline underline-offset-4 transition-colors', TONES[tone], className);
  if (!outside) {
    return href.startsWith('/') ? (
      <Link href={href} className={classes}>
        {children}
      </Link>
    ) : (
      <a href={href} className={classes}>
        {children}
      </a>
    );
  }
  return (
    <a href={href} target="_blank" rel="noreferrer" className={classes}>
      {children}
      <span className="sr-only"> {outside}</span>
    </a>
  );
}

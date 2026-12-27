import type { ComponentProps } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../lib/cn.js';

const button = cva(
  'inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-lg px-4 font-semibold transition-colors disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        primary: 'bg-violet text-umbra hover:bg-violet-bright active:bg-violet-deep',
        quiet: 'bg-raised hover:bg-line active:bg-raised',
        danger: 'bg-flare/15 text-flare hover:bg-flare hover:text-umbra',
        link: 'text-violet hover:text-violet-bright h-auto rounded px-0 underline-offset-4 hover:underline',
      },
    },
    defaultVariants: { variant: 'primary' },
  },
);

export function Button({
  className,
  variant,
  type = 'button',
  ...props
}: ComponentProps<'button'> & VariantProps<typeof button>) {
  return <button type={type} className={cn(button({ variant }), className)} {...props} />;
}

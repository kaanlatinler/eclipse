import { type ComponentProps, useId } from 'react';
import { cn } from '../lib/cn.js';

export function Select({
  label,
  className,
  ...props
}: ComponentProps<'select'> & { label: string }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block font-medium">
        {label}
      </label>
      <select
        id={id}
        className={cn(
          'bg-penumbra border-line hover:border-muted/60 focus-visible:border-violet h-10 w-full rounded-lg border px-2.5 text-base focus-visible:outline-none',
          className,
        )}
        {...props}
      />
    </div>
  );
}

export function Checkbox({ label, ...props }: ComponentProps<'input'> & { label: string }) {
  return (
    <label className="flex items-center gap-2.5 py-1 has-disabled:opacity-50">
      <input type="checkbox" className="accent-violet size-4" {...props} />
      {label}
    </label>
  );
}

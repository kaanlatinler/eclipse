import { type ComponentProps, type ReactNode, useId } from 'react';
import { cn } from '../lib/cn.js';

interface FieldProps extends ComponentProps<'input'> {
  label: string;
  hint?: ReactNode;
  error?: string | undefined;
}

/** A labelled input with its hint or error. */
export function Field({ label, hint, error, className, ...props }: FieldProps) {
  const id = useId();
  const note = error ?? hint;
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block font-medium">
        {label}
      </label>
      <input
        id={id}
        className={cn(
          'bg-penumbra border-line h-10 w-full rounded-lg border px-3 text-base select-text',
          'hover:border-muted/60 focus-visible:border-violet transition-colors focus-visible:outline-none',
          error && 'border-flare hover:border-flare focus-visible:border-flare',
          className,
        )}
        aria-invalid={error !== undefined}
        aria-describedby={note ? `${id}-note` : undefined}
        spellCheck={false}
        {...props}
      />
      {note && (
        <p id={`${id}-note`} className={cn('mt-1.5 text-xs', error ? 'text-flare' : 'text-muted')}>
          {note}
        </p>
      )}
    </div>
  );
}

import { type ComponentProps, type ReactNode, useId } from 'react';
import { cn } from '../lib/cn.js';

interface Texts {
  label: string;
  hint?: ReactNode;
  error?: string | undefined;
}

const box = (error: string | undefined) =>
  cn(
    'bg-penumbra border-line w-full rounded-lg border px-3 text-base select-text',
    'hover:border-muted/60 focus-visible:border-violet transition-colors focus-visible:outline-none',
    error && 'border-flare hover:border-flare focus-visible:border-flare',
  );

/** A labelled input with its hint or error. */
export function Field({
  label,
  hint,
  error,
  className,
  ...props
}: ComponentProps<'input'> & Texts) {
  const id = useId();
  const note = error ?? hint;
  return (
    <Labelled id={id} label={label} note={note} wrong={error !== undefined}>
      <input
        id={id}
        className={cn(box(error), 'h-10', className)}
        aria-invalid={error !== undefined}
        aria-describedby={note ? `${id}-note` : undefined}
        spellCheck={false}
        {...props}
      />
    </Labelled>
  );
}

/** The same, with room for a few sentences. */
export function TextArea({
  label,
  hint,
  error,
  className,
  ...props
}: ComponentProps<'textarea'> & Texts) {
  const id = useId();
  const note = error ?? hint;
  return (
    <Labelled id={id} label={label} note={note} wrong={error !== undefined}>
      <textarea
        id={id}
        className={cn(
          box(error),
          'field-sizing-content block max-h-48 min-h-20 resize-none py-2',
          className,
        )}
        aria-invalid={error !== undefined}
        aria-describedby={note ? `${id}-note` : undefined}
        {...props}
      />
    </Labelled>
  );
}

function Labelled({
  id,
  label,
  note,
  wrong,
  children,
}: {
  id: string;
  label: string;
  note: ReactNode;
  wrong: boolean;
  children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block font-medium">
        {label}
      </label>
      {children}
      {note && (
        <p id={`${id}-note`} className={cn('mt-1.5 text-xs', wrong ? 'text-flare' : 'text-muted')}>
          {note}
        </p>
      )}
    </div>
  );
}

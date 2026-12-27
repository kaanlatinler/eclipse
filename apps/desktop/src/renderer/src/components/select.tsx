import { type ComponentProps, useId, useState } from 'react';
import { cn } from '../lib/cn.js';

export function Select({
  label,
  className,
  ...props
}: ComponentProps<'select'> & ({ label: string } | { label?: never; 'aria-label': string })) {
  const id = useId();
  return (
    <div>
      {label && (
        <label htmlFor={id} className="mb-1.5 block font-medium">
          {label}
        </label>
      )}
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

export function Checkbox({
  label,
  checked,
  onChange,
  ...props
}: ComponentProps<'input'> & { label: string }) {
  // Shown the moment it is clicked. What is saved arrives a little later, and wins if it differs.
  const [shown, setShown] = useState(checked);
  const [saved, setSaved] = useState(checked);
  if (saved !== checked) {
    setSaved(checked);
    setShown(checked);
  }
  return (
    <label className="flex items-center gap-2.5 py-1 has-disabled:opacity-50">
      <input
        type="checkbox"
        className="accent-violet size-4"
        {...props}
        {...(checked !== undefined && { checked: shown })}
        onChange={(event) => {
          setShown(event.target.checked);
          onChange?.(event);
        }}
      />
      {label}
    </label>
  );
}

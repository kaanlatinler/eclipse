import type { ReactNode } from 'react';
import { cn } from '../lib/cn.js';
import type { FormState } from '../lib/use-form.js';
import { Button } from './button.js';

interface FormProps {
  form: FormState;
  submit: string;
  variant?: 'primary' | 'danger';
  /** Buttons beside the submit button. */
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
}

export function Form({ form, submit, variant, actions, className, children }: FormProps) {
  return (
    <form noValidate onSubmit={form.onSubmit} className={cn('space-y-4', className)}>
      {children}
      {form.failure && (
        <p role="alert" className="text-flare">
          {form.failure}
        </p>
      )}
      <div className="flex items-center gap-3 pt-1">
        <Button type="submit" variant={variant} disabled={form.pending}>
          {submit}
        </Button>
        {actions}
      </div>
    </form>
  );
}

import { type SubmitEvent, useState } from 'react';
import type { z } from 'zod';
import { ApiError } from './api.js';

export type Errors = Record<string, string | undefined>;

export interface FormState {
  errors: Errors;
  /** A failure that belongs to no single field. */
  failure: string | null;
  pending: boolean;
  onSubmit: (event: SubmitEvent<HTMLFormElement>) => void;
}

/** Checks a form with the same schema the API uses, submits it, and puts errors on their fields. */
export function useForm<Schema extends z.ZodType>(
  schema: Schema,
  submit: (values: z.output<Schema>) => Promise<unknown>,
  /** Values the person already gave, for which there is no field. */
  known: Partial<z.input<Schema>> = {},
): FormState {
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const show = (form: HTMLFormElement, next: Errors): void => {
    setErrors(next);
    const first = [...form.elements].find(
      (element): element is HTMLInputElement | HTMLTextAreaElement =>
        (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) &&
        next[element.name] !== undefined,
    );
    first?.focus();
  };

  const run = async (form: HTMLFormElement): Promise<void> => {
    setFailure(null);
    const parsed = schema.safeParse({ ...known, ...Object.fromEntries(new FormData(form)) });
    if (!parsed.success) {
      const next: Errors = {};
      for (const { path, message } of parsed.error.issues) next[path.join('.')] ??= message;
      show(form, next);
      return;
    }
    setErrors({});
    setPending(true);
    try {
      await submit(parsed.data);
    } catch (error) {
      if (!(error instanceof ApiError)) {
        setFailure('Something went wrong. Try again.');
        throw error;
      }
      const fields = Object.entries(error.fields).map(([name, [message]]) => [name, message]);
      if (fields.length > 0) show(form, Object.fromEntries(fields) as Errors);
      else setFailure(error.message);
    } finally {
      setPending(false);
    }
  };

  return {
    errors,
    failure,
    pending,
    onSubmit: (event) => {
      event.preventDefault();
      if (!pending) void run(event.currentTarget);
    },
  };
}

import { adminActionSchema } from '@eclipse/shared';
import { Cancel } from '../components/confirm.js';
import { Field, TextArea } from '../components/field.js';
import { Form } from '../components/form.js';
import { useForm } from '../lib/use-form.js';
import { administer } from './queries.js';

interface ReasonFormProps {
  /** What it asks the API to do. */
  path: string;
  submit: string;
  /** Who reads the reason. */
  hint: string;
  onDone: () => void;
}

/** Asks why, and for the password, before something that shuts people out. */
export function ReasonForm({ path, submit, hint, onDone }: ReasonFormProps) {
  const form = useForm(adminActionSchema, async (body) => {
    await administer(path, body);
    onDone();
  });
  return (
    <Form form={form} submit={submit} variant="danger" actions={<Cancel />}>
      <TextArea
        label="Reason"
        name="reason"
        maxLength={500}
        hint={hint}
        error={form.errors['reason']}
      />
      <Field
        label="Your password"
        name="currentPassword"
        type="password"
        autoComplete="current-password"
        error={form.errors['currentPassword']}
      />
    </Form>
  );
}

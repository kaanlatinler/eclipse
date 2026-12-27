import type { ReactNode } from 'react';
import { z } from 'zod';
import { useForm } from '../lib/use-form.js';
import { Button } from './button.js';
import { Dialog, DialogClose } from './dialog.js';
import { Form } from './form.js';

interface ConfirmProps {
  trigger: ReactNode;
  title: string;
  description: ReactNode;
  action: string;
  onConfirm: () => Promise<unknown>;
}

/** Asks once before something that other people will notice. */
export function Confirm({ trigger, title, description, action, onConfirm }: ConfirmProps) {
  return (
    <Dialog trigger={trigger} title={title} description={description}>
      {(close) => (
        <ConfirmForm
          action={action}
          onConfirm={async () => {
            await onConfirm();
            close();
          }}
        />
      )}
    </Dialog>
  );
}

function ConfirmForm({ action, onConfirm }: Pick<ConfirmProps, 'action' | 'onConfirm'>) {
  const form = useForm(z.object({}), onConfirm);
  return (
    <Form form={form} submit={action} variant="danger" actions={<Cancel />}>
      {null}
    </Form>
  );
}

export function Cancel() {
  return (
    <DialogClose asChild>
      <Button variant="quiet">Cancel</Button>
    </DialogClose>
  );
}

import { type ReactNode, useState } from 'react';
import { createReportSchema, reportReasonSchema, type ReportTarget } from '@eclipse/shared';
import { Button } from '../components/button.js';
import { Cancel } from '../components/confirm.js';
import { Dialog, DialogClose } from '../components/dialog.js';
import { TextArea } from '../components/field.js';
import { Form } from '../components/form.js';
import { Select } from '../components/select.js';
import { api } from '../lib/api.js';
import { useForm } from '../lib/use-form.js';
import { REASON_LABELS } from './labels.js';

interface Target {
  type: ReportTarget;
  id: string;
  /** Written in a server, which has moderators of its own. */
  inServer?: boolean;
}

export function Report({
  target,
  title,
  trigger,
}: {
  target: Target;
  title: string;
  trigger: ReactNode;
}) {
  return (
    <Dialog trigger={trigger} title={title}>
      <ReportForm target={target} />
    </Dialog>
  );
}

const WHO_SEES = {
  SERVER: 'They see what you report and why, but not that it was you.',
  PLATFORM: 'They see what you report, why, and your name. Nobody else does.',
};

function ReportForm({ target: { type, id, inServer = false } }: { target: Target }) {
  const [to, setTo] = useState<'SERVER' | 'PLATFORM'>(inServer ? 'SERVER' : 'PLATFORM');
  const [sent, setSent] = useState(false);
  const form = useForm(
    createReportSchema,
    async (body) => {
      await api({ method: 'POST', path: '/reports', body });
      setSent(true);
    },
    { type, targetId: id, to },
  );
  if (sent) {
    return (
      <div className="space-y-5">
        <p role="status">
          Report sent.{' '}
          {to === 'SERVER'
            ? 'The moderators of this server will look at it.'
            : 'The people who run Eclipse will look at it.'}{' '}
          If you don’t want to hear from somebody, you can block them in their profile.
        </p>
        <DialogClose asChild>
          <Button>Close</Button>
        </DialogClose>
      </div>
    );
  }
  return (
    <Form form={form} submit="Send report" actions={<Cancel />}>
      <Select label="What is wrong?" name="reason">
        {reportReasonSchema.options.map((reason) => (
          <option key={reason} value={reason}>
            {REASON_LABELS[reason]}
          </option>
        ))}
      </Select>
      <div>
        {inServer && (
          <Select
            label="Who should look at it?"
            value={to}
            onChange={({ target }) => {
              setTo(target.value === 'SERVER' ? 'SERVER' : 'PLATFORM');
            }}
          >
            <option value="SERVER">The moderators of this server</option>
            <option value="PLATFORM">The people who run Eclipse</option>
          </Select>
        )}
        <p className="text-muted mt-1.5 text-xs">
          {!inServer && 'This goes to the people who run Eclipse. '}
          {WHO_SEES[to]}
        </p>
      </div>
      <TextArea
        label="What should they know?"
        name="details"
        maxLength={1000}
        hint="Optional."
        error={form.errors['details']}
      />
    </Form>
  );
}

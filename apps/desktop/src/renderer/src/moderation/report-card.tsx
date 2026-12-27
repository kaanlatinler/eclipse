import type { ReactNode } from 'react';
import { resolveReportSchema, type ServerReport } from '@eclipse/shared';
import { Avatar } from '../components/avatar.js';
import { Button } from '../components/button.js';
import { Cancel } from '../components/confirm.js';
import { Dialog } from '../components/dialog.js';
import { TextArea } from '../components/field.js';
import { Form } from '../components/form.js';
import { Select } from '../components/select.js';
import { useForm } from '../lib/use-form.js';
import { openProfile } from '../social/profile.js';
import { REASON_LABELS, STATUS_LABELS, when } from './labels.js';

interface ReportCardProps {
  report: ServerReport;
  /** What was reported, as in "message in general". */
  what: string;
  /** More about it, below what was reported. */
  children?: ReactNode;
  /** What can be done about it. */
  actions?: ReactNode;
  /** Their picture may be what was reported. */
  withPicture?: boolean;
  onPerson?: (userId: string) => void;
  onClose: (answer: { status: string; note: string | null }) => Promise<unknown>;
}

/** One report, for whoever handles it. */
export function ReportCard({
  report,
  what,
  children,
  actions,
  withPicture = true,
  onPerson = openProfile,
  onClose,
}: ReportCardProps) {
  const { person, reason, details, snapshot, status, createdAt } = report;
  return (
    <li className="bg-penumbra rounded-xl p-5">
      <div className="flex items-center gap-3">
        <Avatar
          name={person?.name ?? '?'}
          color={person?.accentColor}
          picture={withPicture ? person?.avatar : null}
          className="size-9"
        />
        <div className="min-w-0 grow">
          <h3 className="font-semibold">{REASON_LABELS[reason]}</h3>
          <p className="text-muted truncate">
            {person ? (
              <button
                type="button"
                className="text-moonlight hover:underline"
                onClick={() => {
                  onPerson(person.id);
                }}
              >
                {person.name}
              </button>
            ) : (
              'Somebody who is gone'
            )}
            , {what}
          </p>
        </div>
        <time dateTime={createdAt} className="text-muted shrink-0 self-start text-xs">
          {when(createdAt)}
        </time>
      </div>
      {snapshot && (
        <blockquote className="border-line mt-4 max-h-60 overflow-y-auto border-l-2 pl-3 break-words whitespace-pre-wrap select-text">
          {snapshot}
        </blockquote>
      )}
      {children}
      {details && (
        <p className="mt-4 break-words whitespace-pre-wrap select-text">
          <span className="text-muted">Whoever reported it wrote: </span>
          {details}
        </p>
      )}
      {status === 'OPEN' ? (
        <div className="mt-5 flex flex-wrap gap-2.5">
          {actions}
          <Dialog
            trigger={<Button variant="quiet">Close report</Button>}
            title="Close this report?"
            description="All open reports about the same thing are closed with it."
          >
            {(close) => (
              <CloseForm
                onClose={async (answer) => {
                  await onClose(answer);
                  close();
                }}
              />
            )}
          </Dialog>
        </div>
      ) : (
        <p className="text-muted mt-4">
          {STATUS_LABELS[status]}
          {report.resolvedBy && `, says ${report.resolvedBy}`}
          {report.resolvedAt && `, ${when(report.resolvedAt)}`}.
          {report.resolution && (
            <span className="text-moonlight mt-1 block break-words whitespace-pre-wrap select-text">
              {report.resolution}
            </span>
          )}
        </p>
      )}
    </li>
  );
}

function CloseForm({ onClose }: Pick<ReportCardProps, 'onClose'>) {
  const form = useForm(resolveReportSchema, onClose);
  return (
    <Form form={form} submit="Close report" actions={<Cancel />}>
      <Select label="What came of it?" name="status">
        <option value="RESOLVED">{STATUS_LABELS.RESOLVED}</option>
        <option value="DISMISSED">{STATUS_LABELS.DISMISSED}</option>
      </Select>
      <TextArea
        label="Note"
        name="note"
        maxLength={1000}
        hint="Optional. For the others who handle reports."
        error={form.errors['note']}
      />
    </Form>
  );
}

/** Whether to see what is waiting, or what was handled. */
export function OpenOrClosed({
  open,
  onChange,
}: {
  open: boolean;
  onChange: (open: boolean) => void;
}) {
  return (
    <div role="group" aria-label="Which reports" className="mb-6 flex gap-2">
      {[true, false].map((value) => (
        <button
          key={String(value)}
          type="button"
          aria-pressed={open === value}
          onClick={() => {
            onChange(value);
          }}
          className="text-muted hover:text-moonlight aria-pressed:bg-raised aria-pressed:text-moonlight h-8 rounded-full px-4 font-medium"
        >
          {value ? 'Open' : 'Closed'}
        </button>
      ))}
    </div>
  );
}

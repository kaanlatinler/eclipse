import { useState } from 'react';
import {
  type AdminReport,
  type Attachment,
  fileUrlSchema,
  reportTargetSchema,
  type ReportTarget,
} from '@eclipse/shared';
import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { Button } from '../components/button.js';
import { Confirm } from '../components/confirm.js';
import { Pages } from '../components/pages.js';
import { Select } from '../components/select.js';
import { api } from '../lib/api.js';
import { formatSize } from '../messages/attachments.js';
import { OpenOrClosed, ReportCard } from '../moderation/report-card.js';
import { About } from './about.js';
import type { AdminPageProps } from './administration-screen.js';
import { administer, reportsQuery } from './queries.js';

const KINDS: Record<ReportTarget, string> = {
  MESSAGE: 'Messages',
  USER: 'People',
  SERVER: 'Servers',
};

export function ReportsPage({ userId, onGo }: AdminPageProps & { userId: string | undefined }) {
  const [open, setOpen] = useState(true);
  const [type, setType] = useState<ReportTarget | undefined>();
  const reports = useInfiniteQuery(
    reportsQuery({ open, ...(type && { type }), ...(userId && { userId }) }),
  );
  return (
    <>
      {userId && (
        <About
          userId={userId}
          onClear={() => {
            onGo({ page: 'reports' });
          }}
        />
      )}
      <div className="flex items-start justify-between">
        <OpenOrClosed open={open} onChange={setOpen} />
        <Select
          aria-label="Kind of report"
          className="h-8 w-40 text-sm"
          value={type ?? ''}
          onChange={({ target }) => {
            setType(reportTargetSchema.safeParse(target.value).data);
          }}
        >
          <option value="">Everything</option>
          {reportTargetSchema.options.map((kind) => (
            <option key={kind} value={kind}>
              {KINDS[kind]}
            </option>
          ))}
        </Select>
      </div>
      <Pages
        query={reports}
        what="reports"
        label="Reports"
        empty={open ? 'Nothing is waiting.' : 'No report was closed yet.'}
        className="space-y-4"
      >
        {(report) => <Entry key={report.id} report={report} onGo={onGo} />}
      </Pages>
    </>
  );
}

function whatOf({ type, server, channel }: AdminReport): string {
  if (type === 'USER') return 'the person';
  if (type === 'SERVER') return `the server ${server?.name ?? 'that is gone'}`;
  if (!server) return 'a message between people';
  return `a message in ${server.name}${channel ? `, ${channel.name}` : ''}`;
}

function Entry({ report, onGo }: { report: AdminReport } & AdminPageProps) {
  const { id, type, person, server, messageId, reporter, attachments } = report;
  const toPerson = (userId: string) => {
    onGo({ page: 'people', userId });
  };
  return (
    <ReportCard
      report={report}
      what={whatOf(report)}
      withPicture={type !== 'USER'}
      onPerson={toPerson}
      onClose={(answer) => administer(`reports/${id}/resolve`, answer)}
      actions={
        <>
          {type === 'SERVER' && server && (
            <Button
              variant="quiet"
              onClick={() => {
                onGo({ page: 'servers', name: server.name });
              }}
            >
              Look at the server
            </Button>
          )}
          {person && (
            <Button
              variant="quiet"
              onClick={() => {
                toPerson(person.id);
              }}
            >
              Look at the account
            </Button>
          )}
          {messageId && (
            <Confirm
              trigger={<Button variant="danger">Delete message</Button>}
              title="Delete this message?"
              description="It disappears for everybody, together with its files. Whoever wrote it is told."
              action="Delete message"
              onConfirm={() => administer(`reports/${id}/remove-message`)}
            />
          )}
        </>
      }
    >
      {attachments.length > 0 && (
        <ul aria-label="Files" className="mt-3 space-y-2">
          {attachments.map((file) => (
            <ReportedFile key={file.id} reportId={id} file={file} />
          ))}
        </ul>
      )}
      <p className="text-muted mt-4">
        Reported by{' '}
        <button
          type="button"
          className="text-moonlight hover:underline"
          onClick={() => {
            toPerson(reporter.id);
          }}
        >
          {reporter.name}
        </button>
      </p>
    </ReportCard>
  );
}

/** Never loaded by itself: what is in it may be bad to see, and each look is recorded. */
function ReportedFile({ reportId, file }: { reportId: string; file: Attachment }) {
  const isPicture = file.type.startsWith('image/');
  const open = useMutation({
    mutationFn: async () => {
      const path = `/admin/reports/${reportId}/files/${file.id}/url`;
      const { url } = await api({ method: 'GET', path, schema: fileUrlSchema });
      if (!isPicture) await window.eclipse.saveFile(url);
      return url;
    },
  });
  return (
    <li>
      <p className="flex items-center gap-3">
        <span className="truncate">{file.name}</span>
        <span className="text-muted shrink-0 text-xs">{formatSize(file.size)}</span>
        {!(isPicture && open.data) && (
          <Button
            variant="link"
            disabled={open.isPending}
            onClick={() => {
              open.mutate();
            }}
          >
            {isPicture ? 'Show picture' : 'Save file'}
          </Button>
        )}
      </p>
      {isPicture && open.data && (
        <img src={open.data} alt={file.name} className="mt-2 max-h-80 max-w-full rounded-lg" />
      )}
      {open.error && (
        <p role="alert" className="text-flare">
          {open.error.message}
        </p>
      )}
    </li>
  );
}

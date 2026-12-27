import { useState } from 'react';
import type { Server, ServerReport } from '@eclipse/shared';
import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { Button } from '../components/button.js';
import { Confirm } from '../components/confirm.js';
import { Pages } from '../components/pages.js';
import { api } from '../lib/api.js';
import { showAround } from '../messages/queries.js';
import { change, reload, serverPath } from '../servers/queries.js';
import { serverReportsQuery } from './queries.js';
import { OpenOrClosed, ReportCard } from './report-card.js';

interface ReportsPageProps {
  server: Server;
  onOpen: (channelId: string, messageId: string) => void;
}

/** Messages that members reported to the moderators of their server. */
export function ReportsPage({ server, onOpen }: ReportsPageProps) {
  const [open, setOpen] = useState(true);
  const reports = useInfiniteQuery(serverReportsQuery(server.id, open));
  return (
    <>
      <OpenOrClosed open={open} onChange={setOpen} />
      <Pages
        query={reports}
        what="reports"
        label="Reports"
        empty={
          open
            ? 'Nothing is waiting. Messages that members report to you appear here.'
            : 'No report was closed yet.'
        }
        className="space-y-4"
      >
        {(report) => <Entry key={report.id} report={report} server={server} onOpen={onOpen} />}
      </Pages>
    </>
  );
}

function Entry({ report, server, onOpen }: { report: ServerReport } & ReportsPageProps) {
  const { id, messageId, channel, person } = report;
  const show = useMutation({
    mutationFn: async () => {
      if (!messageId || !channel) return;
      await showAround(channel.id, messageId);
      onOpen(channel.id, messageId);
    },
  });
  return (
    <ReportCard
      report={report}
      what={channel ? `in ${channel.name}` : 'in a channel that is gone'}
      onClose={(answer) =>
        change(server.id, 'POST', `${serverPath(server.id)}/reports/${id}/resolve`, answer)
      }
      actions={
        messageId && (
          <>
            <Button
              variant="quiet"
              disabled={show.isPending}
              onClick={() => {
                show.mutate();
              }}
            >
              Show message
            </Button>
            <Confirm
              trigger={<Button variant="danger">Delete message</Button>}
              title="Delete this message?"
              description={`It disappears for everybody, together with its files.${person ? ` ${person.name} is told, without your name.` : ''}`}
              action="Delete message"
              onConfirm={async () => {
                await api({ method: 'DELETE', path: `/messages/${messageId}` });
                await reload(server.id);
              }}
            />
          </>
        )
      }
    >
      {!messageId && <p className="text-muted mt-3">The message itself is already deleted.</p>}
      {show.error && (
        <p role="alert" className="text-flare mt-3">
          {show.error.message}
        </p>
      )}
    </ReportCard>
  );
}

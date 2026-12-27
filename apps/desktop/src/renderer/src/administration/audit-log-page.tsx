import { useState } from 'react';
import type { AuditEntry } from '@eclipse/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Pages } from '../components/pages.js';
import { Checkbox } from '../components/select.js';
import { when } from '../moderation/labels.js';
import { About } from './about.js';
import type { AdminPageProps } from './administration-screen.js';
import { auditLogQuery } from './queries.js';

/** What follows on the name of the person. An event without words here is shown as it is. */
const EVENTS: Record<string, string> = {
  'account.registered': 'created an account',
  'account.verified': 'confirmed their address',
  'account.deactivated': 'deactivated their account',
  'account.reactivated': 'came back to their account',
  'account.deleted': 'deleted their account',
  'login.succeeded': 'signed in',
  'login.failed': 'was not signed in: wrong password',
  logout: 'signed out',
  'session.revoked': 'signed out another device',
  'sessions.revoked': 'signed out all other devices',
  'refresh.reused': 'was signed out, because an old key of the session was used again',
  'password.changed': 'changed their password',
  'password.reset_requested': 'asked for a new password',
  'password.reset': 'set a new password by mail',
  'email.change_requested': 'asked to change their address',
  'email.changed': 'changed their address',
  'server.deleted': 'deleted a server',
  'admin.granted': 'became an administrator',
  'admin.revoked': 'is no longer an administrator',
  'admin.report_resolved': 'closed a report',
  'admin.report_file_opened': 'opened a reported file',
  'admin.message_removed': 'deleted a reported message',
  'admin.user_suspended': 'suspended an account',
  'admin.user_reinstated': 'ended a suspension',
  'admin.server_deleted': 'deleted somebody’s server',
};

export function AuditLogPage({ userId, onGo }: AdminPageProps & { userId: string | undefined }) {
  const [admin, setAdmin] = useState(false);
  const log = useInfiniteQuery(auditLogQuery({ admin, ...(userId && { userId }) }));
  return (
    <>
      {userId && (
        <About
          userId={userId}
          onClear={() => {
            onGo({ page: 'log' });
          }}
        />
      )}
      <div className="mb-4">
        <Checkbox
          label="Only what administrators did"
          checked={admin}
          onChange={({ target }) => {
            setAdmin(target.checked);
          }}
        />
      </div>
      <Pages query={log} what="the log" label="Audit log" empty="Nothing happened yet.">
        {(entry) => <Row key={entry.id} entry={entry} onGo={onGo} />}
      </Pages>
    </>
  );
}

function Row({ entry, onGo }: { entry: AuditEntry } & AdminPageProps) {
  const { event, person, ipAddress, details, createdAt } = entry;
  const facts = Object.entries(details).map(([name, value]) => `${name}: ${String(value)}`);
  return (
    <li className="border-line flex items-baseline gap-6 border-b py-3 last:border-0">
      <div className="min-w-0 grow break-words">
        <p>
          {person ? (
            <button
              type="button"
              title={`@${person.username}`}
              className="font-semibold hover:underline"
              onClick={() => {
                onGo({ page: 'people', userId: person.id });
              }}
            >
              {person.name}
            </button>
          ) : (
            'Somebody who is gone'
          )}{' '}
          {EVENTS[event] ?? event}
        </p>
        {facts.length > 0 && (
          <p className="text-muted text-xs break-all select-text">{facts.join(', ')}</p>
        )}
      </div>
      <p className="text-muted shrink-0 text-right text-xs">
        <time dateTime={createdAt}>{when(createdAt)}</time>
        <span className="block select-text">{ipAddress ?? 'On the server'}</span>
      </p>
    </li>
  );
}

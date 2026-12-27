import type { ReactNode } from 'react';
import { type ModerationEntry, permissionSchema, type Person, type Server } from '@eclipse/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Pages } from '../components/pages.js';
import { PERMISSION_LABELS } from '../servers/permission-labels.js';
import { openProfile } from '../social/profile.js';
import { when } from './labels.js';
import { moderationLogQuery } from './queries.js';

/** What was done in a server, by whom. */
export function LogPage({ server }: { server: Server }) {
  const log = useInfiniteQuery(moderationLogQuery(server.id));
  return (
    <Pages query={log} what="the log" label="Moderation log" empty="Nothing happened here yet.">
      {(entry) => <LogEntry key={entry.id} entry={entry} />}
    </Pages>
  );
}

type OnPerson = (userId: string) => void;

export function LogEntry({
  entry,
  onPerson = openProfile,
}: {
  entry: ModerationEntry;
  onPerson?: OnPerson;
}) {
  const { actor, reason, before, after, createdAt, action } = entry;
  const names = action === 'ROLE_UPDATED' ? permissionName : (name: string) => name;
  const lists = action === 'MEMBER_ROLES_CHANGED' || action === 'ROLE_UPDATED';
  const given = lists ? (after ?? []).filter((name) => !before?.includes(name)) : [];
  const taken = lists ? (before ?? []).filter((name) => !after?.includes(name)) : [];
  return (
    <li className="border-line flex items-baseline gap-6 border-b py-3 last:border-0">
      <div className="min-w-0 grow break-words">
        <p>
          {actor ? <Name person={actor} onPerson={onPerson} /> : 'Somebody who runs Eclipse'}{' '}
          {sentence(entry, onPerson)}
        </p>
        {reason && <p className="text-muted select-text">{reason}</p>}
        {given.length > 0 && <p className="text-muted">Given: {given.map(names).join(', ')}</p>}
        {taken.length > 0 && (
          <p className="text-muted">Taken away: {taken.map(names).join(', ')}</p>
        )}
      </div>
      <time dateTime={createdAt} className="text-muted shrink-0 text-xs">
        {when(createdAt)}
      </time>
    </li>
  );
}

function permissionName(name: string): string {
  const { data } = permissionSchema.safeParse(name);
  return data ? PERMISSION_LABELS[data] : name;
}

function Name({ person, onPerson }: { person: Person | null; onPerson: OnPerson }) {
  if (!person) return 'somebody who is gone';
  return (
    <button
      type="button"
      title={`@${person.username}`}
      className="font-semibold hover:underline"
      onClick={() => {
        onPerson(person.id);
      }}
    >
      {person.name}
    </button>
  );
}

/** What follows on the name of whoever did it. */
function sentence(
  { action, target, channel, name, before }: ModerationEntry,
  onPerson: OnPerson,
): ReactNode {
  const whom = <Name person={target} onPerson={onPerson} />;
  const where = channel?.name ?? 'a channel that is gone';
  const called = name === null ? '' : ` “${name}”`;
  switch (action) {
    case 'MEMBER_KICKED':
      return <>removed {whom} from the server</>;
    case 'MEMBER_BANNED':
      return <>banned {whom}</>;
    case 'MEMBER_UNBANNED':
      return <>lifted the ban of {whom}</>;
    case 'MEMBER_ROLES_CHANGED':
      return <>changed the roles of {whom}</>;
    case 'MEMBER_RENAMED':
      return name === null ? (
        <>took away the nickname of {whom}</>
      ) : (
        <>
          gave {whom} the nickname{called}
        </>
      );
    case 'MEMBER_LEFT':
      return 'left the server';
    case 'MEMBER_DISCONNECTED':
      return (
        <>
          removed {whom} from the voice channel {where}
        </>
      );
    case 'MEMBER_SERVER_MUTED':
      return <>muted {whom}</>;
    case 'MESSAGE_REMOVED':
      return (
        <>
          deleted a message of {whom} in {where}
        </>
      );
    case 'ROLE_CREATED':
      return `created the role${called}`;
    case 'ROLE_UPDATED':
      return name === null ? 'changed the order of the roles' : `changed the role${called}`;
    case 'ROLE_DELETED':
      return `deleted the role${called}`;
    case 'CHANNEL_CREATED':
      return `created the channel${called}`;
    case 'CHANNEL_UPDATED':
      if (name === null) return 'changed the order of the channels';
      return before?.[0] !== undefined && before[0] !== name
        ? `renamed the channel “${before[0]}” to${called}`
        : `changed the channel${called}`;
    case 'CHANNEL_DELETED':
      return `deleted the channel${called}`;
    case 'CHANNEL_PERMISSIONS_CHANGED':
      return `changed who can use ${where}`;
    case 'INVITATION_CREATED':
      return 'created an invitation';
    case 'INVITATION_REVOKED':
      return 'revoked an invitation';
    case 'SERVER_UPDATED':
      return 'changed the server’s details';
    case 'OWNERSHIP_TRANSFERRED':
      return <>handed the server to {whom}</>;
    case 'REPORT_RESOLVED':
      return (
        <>
          closed the reports about a message of {whom} in {where}
        </>
      );
    case 'USER_SUSPENDED':
      return <>suspended {whom}</>;
    case 'USER_REINSTATED':
      return <>ended the suspension of {whom}</>;
    case 'SERVER_REMOVED':
      return (
        <>
          deleted the server{called} of {whom}
        </>
      );
  }
}

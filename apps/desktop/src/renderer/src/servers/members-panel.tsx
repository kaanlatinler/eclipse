import type { Server } from '@eclipse/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Avatar, PRESENCE_LABELS } from '../components/avatar.js';
import { Button } from '../components/button.js';
import { Panel } from '../messages/side-panel.js';
import { openProfile } from '../social/profile.js';
import { membersQuery } from './queries.js';

/** Nobody is told how strangers in a server come and go, so it is read again now and then. */
const REFRESH_MS = 60_000;

/** Who is in the server, next to what they write. */
export function MembersPanel({ server, onClose }: { server: Server; onClose: () => void }) {
  const members = useInfiniteQuery({
    ...membersQuery(server.id, ''),
    refetchInterval: REFRESH_MS,
    staleTime: 0,
  });
  const list = members.data?.pages.flatMap(({ items }) => items) ?? [];
  return (
    <Panel title="Members" onClose={onClose} className="w-60">
      {members.error && <p role="alert">{members.error.message}</p>}
      <ul aria-label="Members" className="-mx-2">
        {list.map((member) => {
          const { userId, username, displayName, nickname, accentColor, avatar, presence } = member;
          const name = nickname ?? displayName;
          return (
            <li key={userId}>
              <button
                type="button"
                aria-label={`${name}, ${PRESENCE_LABELS[presence]}`}
                onClick={() => {
                  openProfile(userId);
                }}
                className="hover:bg-raised flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left compact:py-0.5"
              >
                <Avatar
                  name={name}
                  color={accentColor}
                  picture={avatar}
                  presence={presence}
                  className="size-8 text-xs"
                />
                <span className="min-w-0">
                  <span className="block truncate font-medium">{name}</span>
                  <span className="text-muted block truncate text-xs">
                    {member.customStatus ?? `@${username}`}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {members.hasNextPage && (
        <Button
          variant="quiet"
          disabled={members.isFetching}
          onClick={() => void members.fetchNextPage()}
        >
          Show more
        </Button>
      )}
    </Panel>
  );
}

import { useEffect } from 'react';
import type { Notification } from '@eclipse/shared';
import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { Shield } from 'lucide-react';
import { Avatar } from '../components/avatar.js';
import { Button } from '../components/button.js';
import { api } from '../lib/api.js';
import { cn } from '../lib/cn.js';
import { go } from '../lib/navigation.js';
import { queryClient } from '../lib/query-client.js';
import { showAround } from '../messages/queries.js';
import { serversQuery } from '../servers/queries.js';
import { openProfile } from './profile.js';
import { changePeople, friendsQuery, notificationsQuery } from './queries.js';

const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** What a notification says after the name of the person, or by itself if there is none. */
export function describe({ type, server, channel, moderation }: Notification): string {
  switch (type) {
    case 'MENTION':
      return `mentioned you in ${channel?.name ?? 'a channel'}`;
    case 'REPLY':
      return `answered you in ${channel?.name ?? 'a channel'}`;
    case 'FRIEND_REQUEST':
      return 'wants to be friends';
    case 'FRIEND_ACCEPTED':
      return 'is now your friend';
    case 'SERVER_INVITATION':
      return `invited you to ${server?.name ?? 'a server'}`;
    case 'MISSED_CALL':
      return 'called you';
    case 'MODERATION':
      switch (moderation) {
        case 'MEMBER_KICKED':
          return `You were removed from ${server?.name ?? 'a server'}`;
        case 'MEMBER_BANNED':
          return `You were banned from ${server?.name ?? 'a server'}`;
        default:
          return server
            ? 'A moderator deleted a message of yours'
            : 'The people who run Eclipse deleted a message of yours';
      }
  }
}
/** Those that name the server themselves. */
const namesServer = ({ type, moderation }: Notification) =>
  type === 'SERVER_INVITATION' || (type === 'MODERATION' && moderation !== 'MESSAGE_REMOVED');

/** Goes where a notification points. */
export async function follow({
  type,
  server,
  channel,
  message,
  conversationId,
}: Notification): Promise<void> {
  if (type === 'FRIEND_REQUEST' || type === 'FRIEND_ACCEPTED') {
    go({ to: 'friends' });
  } else if (type === 'MODERATION') {
    go({ to: 'notifications' });
  } else if (conversationId) {
    go({ to: 'conversation', id: conversationId });
  } else if (server && channel && message) {
    await showAround(channel.id, message.id);
    go({ to: 'server', id: server.id, channelId: channel.id, messageId: message.id });
  } else {
    go({ to: 'notifications' });
  }
}

export function NotificationsPage() {
  const notifications = useInfiniteQuery(notificationsQuery);
  const { data, error, isPending } = notifications;
  const items = data?.pages.flatMap((page) => page.items) ?? [];
  const latest = items[0];
  const unread = (data?.pages[0]?.unread ?? 0) > 0;
  const latestId = latest?.id;
  useEffect(() => {
    if (!latestId || !unread) return;
    api({ method: 'PUT', path: '/notifications/read', body: { notificationId: latestId } }).catch(
      (reason: unknown) => {
        console.warn('Could not save that notifications were read:', reason);
      },
    );
  }, [latestId, unread]);
  return (
    <div className="mx-auto max-w-170 px-8 py-10">
      <h2 className="mb-6 text-2xl font-semibold tracking-tight">Notifications</h2>
      {isPending && <p className="text-muted">Loading your notifications.</p>}
      {error && (
        <div className="mb-4 space-y-3">
          <p role="alert">{error.message}</p>
          <Button variant="quiet" onClick={() => void notifications.refetch()}>
            Try again
          </Button>
        </div>
      )}
      {data && items.length === 0 && (
        <p className="text-muted">
          Nothing yet. Mentions, answers, friend requests, invitations, missed calls and what
          moderators do about your messages appear here.
        </p>
      )}
      <ul aria-label="Notifications" className="space-y-1.5">
        {items.map((notification) => (
          <Entry key={notification.id} notification={notification} />
        ))}
      </ul>
      {notifications.hasNextPage && (
        <Button
          variant="quiet"
          className="mt-4"
          disabled={notifications.isFetchingNextPage}
          onClick={() => void notifications.fetchNextPage()}
        >
          Show more
        </Button>
      )}
    </div>
  );
}

function Entry({ notification }: { notification: Notification }) {
  const { type, actor, message, server, invitationCode, read, createdAt } = notification;
  const act = useMutation({ mutationFn: (work: () => Promise<unknown>) => work() });
  const accept = async () => {
    const { requests } = await queryClient.query({ ...friendsQuery, staleTime: 0 });
    const request = requests.find(({ incoming, person }) => incoming && person.id === actor?.id);
    if (request) await changePeople('POST', `/friend-requests/${request.id}/accept`);
  };
  const join = async () => {
    if (!invitationCode || !server) return;
    await api({ method: 'POST', path: `/invitations/${invitationCode}/accept` });
    await queryClient.invalidateQueries({ queryKey: serversQuery.queryKey });
    go({ to: 'server', id: server.id });
  };
  const [label, work] = {
    MENTION: ['Show', () => follow(notification)] as const,
    REPLY: ['Show', () => follow(notification)] as const,
    MISSED_CALL: ['Show', () => follow(notification)] as const,
    FRIEND_REQUEST: ['Accept', accept] as const,
    FRIEND_ACCEPTED: [null, null] as const,
    MODERATION: [null, null] as const,
    SERVER_INVITATION: invitationCode ? (['Join', join] as const) : ([null, null] as const),
  }[type];
  return (
    <li className={cn('flex items-center gap-3 rounded-xl px-4 py-3', !read && 'bg-violet/10')}>
      {actor ? (
        <Avatar name={actor.name} color={actor.accentColor} picture={actor.avatar} />
      ) : (
        <span className="bg-raised text-muted grid size-9 shrink-0 place-items-center rounded-full">
          <Shield size={18} aria-hidden />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p>
          {actor && (
            <>
              <button
                type="button"
                className="font-semibold hover:underline"
                onClick={() => {
                  openProfile(actor.id);
                }}
              >
                {actor.name}
              </button>{' '}
            </>
          )}
          {describe(notification)}
          {server && !namesServer(notification) && (
            <span className="text-muted">, {server.name}</span>
          )}
        </p>
        {message && <p className="text-muted truncate">{message.excerpt || 'a file'}</p>}
        <time dateTime={createdAt} className="text-muted text-xs">
          {when.format(new Date(createdAt))}
        </time>
        {type === 'SERVER_INVITATION' && !invitationCode && (
          <p className="text-muted text-xs">This invitation no longer works.</p>
        )}
        {act.error && (
          <p role="alert" className="text-flare text-xs">
            {act.error.message}
          </p>
        )}
      </div>
      {work && (
        <Button
          variant="quiet"
          disabled={act.isPending}
          onClick={() => {
            act.mutate(work);
          }}
        >
          {label}
        </Button>
      )}
    </li>
  );
}

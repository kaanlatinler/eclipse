import type { ReactNode } from 'react';
import type { Conversation, SelfUser, UnreadPlace } from '@eclipse/shared';
import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';
import { Bell, type LucideIcon, UsersRound, X } from 'lucide-react';
import { Avatar, PRESENCE_LABELS } from '../components/avatar.js';
import { Badge } from '../components/badge.js';
import { IconButton } from '../components/icon-button.js';
import { Loadable } from '../components/loadable.js';
import { cn } from '../lib/cn.js';
import { type Destination, go } from '../lib/navigation.js';
import { neighbour, useShortcut } from '../lib/shortcuts.js';
import { unreadQuery } from '../messages/queries.js';
import { callsQuery } from '../voice/queries.js';
import { ConversationView } from './conversation-view.js';
import { FriendsPage } from './friends-page.js';
import { NewConversation } from './new-conversation.js';
import { NotificationsPage } from './notifications-page.js';
import {
  changePeople,
  conversationsQuery,
  friendsQuery,
  notificationsQuery,
  othersIn,
  titleOf,
  useMuted,
} from './queries.js';

export type HomePlace = Extract<Destination, { to: 'friends' | 'notifications' | 'conversation' }>;

/** Everything between people, outside of servers. */
export function HomeScreen({ at, self }: { at: HomePlace; self: SelfUser }) {
  const conversations = useQuery(conversationsQuery);
  const { data: unread = [] } = useQuery(unreadQuery);
  const requests = useQuery(friendsQuery).data?.requests.filter(({ incoming }) => incoming) ?? [];
  const news = useInfiniteQuery(notificationsQuery).data?.pages[0]?.unread ?? 0;
  const step = (by: 1 | -1) => () => {
    const isOpen = ({ id }: Conversation) => at.to === 'conversation' && at.id === id;
    const next = neighbour(conversations.data ?? [], isOpen, by);
    if (next) go({ to: 'conversation', id: next.id });
  };
  useShortcut('previousPlace', step(-1));
  useShortcut('nextPlace', step(1));
  return (
    <div className="grid h-full grid-cols-[15rem_minmax(0,1fr)]">
      <aside className="bg-penumbra flex min-h-0 flex-col overflow-y-auto py-5">
        <h1 className="truncate px-5 pb-4 text-base font-semibold">Home</h1>
        <nav aria-label="Home" className="space-y-0.5 px-2">
          <Page to="friends" at={at} Icon={UsersRound} count={requests.length}>
            Friends
          </Page>
          <Page to="notifications" at={at} Icon={Bell} count={news}>
            Notifications
          </Page>
        </nav>
        <div className="mt-6 flex items-center justify-between pr-3 pb-1 pl-5">
          <h2 className="text-muted text-xs font-semibold">Messages</h2>
          <NewConversation selfId={self.id} />
        </div>
        <div className="px-2">
          <Loadable query={conversations} what="your messages">
            {(list) =>
              list.length === 0 ? (
                <p className="text-muted px-3">Conversations with your friends appear here.</p>
              ) : (
                <ul aria-label="Conversations">
                  {list.map((conversation) => (
                    <Entry
                      key={conversation.id}
                      conversation={conversation}
                      selfId={self.id}
                      open={at.to === 'conversation' && at.id === conversation.id}
                      news={unread.find(({ placeId }) => placeId === conversation.id)}
                    />
                  ))}
                </ul>
              )
            }
          </Loadable>
        </div>
      </aside>
      {at.to === 'conversation' ? (
        <ConversationView key={at.id} conversationId={at.id} self={self} />
      ) : (
        <div className="overflow-y-auto">
          {at.to === 'friends' ? <FriendsPage /> : <NotificationsPage />}
        </div>
      )}
    </div>
  );
}

function Page({
  to,
  at,
  Icon,
  count,
  children,
}: {
  to: 'friends' | 'notifications';
  at: HomePlace;
  Icon: LucideIcon;
  count: number;
  children: string;
}) {
  return (
    <button
      type="button"
      aria-label={count > 0 ? `${children}, ${count} new` : children}
      aria-current={at.to === to ? 'page' : undefined}
      onClick={() => {
        go({ to });
      }}
      className={cn(
        'text-muted hover:text-moonlight flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left font-medium',
        at.to === to && 'bg-raised text-moonlight',
      )}
    >
      <Icon size={16} aria-hidden />
      <span className="grow">{children}</span>
      <Badge count={count} shown={count > 0} />
    </button>
  );
}

function Entry({
  conversation,
  selfId,
  open,
  news,
}: {
  conversation: Conversation;
  selfId: string;
  open: boolean;
  news: UnreadPlace | undefined;
}) {
  const { id, type } = conversation;
  const title = titleOf(conversation, selfId);
  const [other] = othersIn(conversation, selfId);
  const direct = type === 'DIRECT' && other;
  const muted = useMuted()({ serverId: null, placeId: id });
  const hide = useMutation({
    mutationFn: () => changePeople('POST', `/conversations/${id}/hide`),
    onSuccess: () => {
      if (open) go({ to: 'friends' });
    },
  });
  const calling = useQuery(callsQuery).data?.some(({ conversationId }) => conversationId === id);
  let note: ReactNode = `${conversation.members.length} people`;
  if (direct) note = other.customStatus ?? PRESENCE_LABELS[other.presence];
  if (calling) note = <span className="text-corona">A call is going on</span>;
  return (
    <li className="group relative">
      <button
        type="button"
        aria-label={news ? `${title}, ${news.mentions} unread` : title}
        aria-current={open ? 'page' : undefined}
        onClick={() => {
          go({ to: 'conversation', id });
        }}
        className={cn(
          'text-muted hover:text-moonlight flex w-full items-center gap-2.5 rounded-lg px-3 py-1.5 text-left compact:py-0.5',
          news && 'text-moonlight font-semibold',
          open && 'bg-raised text-moonlight',
        )}
      >
        <Avatar
          name={title}
          color={direct ? other.accentColor : null}
          picture={direct ? other.avatar : null}
          {...(direct && { presence: other.presence })}
          className="compact:size-6 compact:text-[10px] size-8 text-xs"
        />
        <span className="min-w-0 grow">
          <span className="block truncate">{title}</span>
          <span className="text-muted block truncate text-xs font-normal">{note}</span>
        </span>
        <Badge
          count={news?.mentions ?? 0}
          shown={news !== undefined && !muted}
          className="group-hover:opacity-0"
        />
      </button>
      <IconButton
        label={`Close ${title}`}
        Icon={X}
        disabled={hide.isPending}
        className="absolute top-1/2 right-2 size-7 -translate-y-1/2 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
        onClick={() => {
          hide.mutate();
        }}
      />
    </li>
  );
}

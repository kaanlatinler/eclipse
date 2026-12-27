import type { ReactNode } from 'react';
import type { Channel } from '@eclipse/shared';
import { useQuery } from '@tanstack/react-query';
import { FolderClosed, Hash, type LucideIcon, Megaphone, Volume2 } from 'lucide-react';
import { Badge } from '../components/badge.js';
import { cn } from '../lib/cn.js';
import { unreadQuery } from '../messages/queries.js';
import { useMuted } from '../social/queries.js';

export const CHANNEL_TYPES: Record<Channel['type'], { label: string; Icon: LucideIcon }> = {
  TEXT: { label: 'Text', Icon: Hash },
  ANNOUNCEMENT: { label: 'Announcements', Icon: Megaphone },
  VOICE: { label: 'Voice', Icon: Volume2 },
  CATEGORY: { label: 'Category', Icon: FolderClosed },
};

/** Display order: channels without a category first, then each category with its own. */
export function inOrder(channels: Channel[]): Channel[] {
  const inside = (parentId: string | null) =>
    channels.filter((channel) => channel.parentId === parentId && channel.type !== 'CATEGORY');
  return [
    ...inside(null),
    ...channels
      .filter(({ type }) => type === 'CATEGORY')
      .flatMap((category) => [category, ...inside(category.id)]),
  ];
}

/** Whether people write in a channel of this type. */
export const isWritten = ({ type }: Channel) => type === 'TEXT' || type === 'ANNOUNCEMENT';

interface ChannelListProps {
  channels: Channel[];
  openId: string | null;
  onOpen: (channel: Channel) => void;
  /** What to show below a voice channel. */
  children: (channel: Channel) => ReactNode;
}

export function ChannelList({ channels, openId, onOpen, children }: ChannelListProps) {
  const isMuted = useMuted();
  const { data: unread = [] } = useQuery(unreadQuery);
  if (channels.length === 0) return <p className="text-muted px-3">No channels you can see.</p>;
  return (
    <ul aria-label="Channels">
      {inOrder(channels).map((channel) => {
        const { id, type, name } = channel;
        const { Icon } = CHANNEL_TYPES[type];
        const news = unread.find((entry) => entry.placeId === id);
        if (type !== 'CATEGORY') {
          return (
            <li key={id}>
              <button
                type="button"
                aria-label={type === 'VOICE' ? `${name}, voice` : news ? `${name}, unread` : name}
                aria-current={id === openId ? 'page' : undefined}
                onClick={() => {
                  onOpen(channel);
                }}
                className={cn(
                  'text-muted hover:text-moonlight flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left compact:py-0.5',
                  news && 'text-moonlight font-semibold',
                  id === openId && 'bg-raised text-moonlight',
                )}
              >
                <Icon size={16} className="text-muted shrink-0" aria-hidden />
                <span className="grow truncate">{name}</span>
                <Badge count={news?.mentions ?? 0} shown={news !== undefined && !isMuted(news)} />
              </button>
              {type === 'VOICE' && children(channel)}
            </li>
          );
        }
        return (
          <li key={id} className="text-muted mt-4 truncate px-3 pb-1 text-xs font-semibold">
            {name}
          </li>
        );
      })}
    </ul>
  );
}

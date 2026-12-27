import type { Channel } from '@eclipse/shared';
import { FolderClosed, Hash, type LucideIcon, Megaphone, Volume2 } from 'lucide-react';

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

export function ChannelList({ channels }: { channels: Channel[] }) {
  if (channels.length === 0) return <p className="text-muted px-3">No channels you can see.</p>;
  return (
    <ul aria-label="Channels">
      {inOrder(channels).map(({ id, type, name }) => {
        const { Icon, label } = CHANNEL_TYPES[type];
        return type === 'CATEGORY' ? (
          <li key={id} className="text-muted mt-4 truncate px-3 pb-1 text-xs font-semibold">
            {name}
          </li>
        ) : (
          <li key={id} className="flex items-center gap-2 px-3 py-1.5">
            <Icon size={16} className="text-muted shrink-0" aria-label={label} />
            <span className="truncate">{name}</span>
          </li>
        );
      })}
    </ul>
  );
}

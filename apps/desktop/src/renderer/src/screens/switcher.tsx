import { type KeyboardEvent, type ReactNode, useId, useMemo, useState } from 'react';
import { userSearchSchema } from '@eclipse/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Search, Settings, UsersRound } from 'lucide-react';
import { Dialog as Radix } from 'radix-ui';
import { Avatar } from '../components/avatar.js';
import { cn } from '../lib/cn.js';
import { type Destination, go } from '../lib/navigation.js';
import { useSettled } from '../lib/use-settled.js';
import { CHANNEL_TYPES } from '../servers/channel-list.js';
import { channelsQuery, serversQuery } from '../servers/queries.js';
import { openConversation, openProfile } from '../social/profile.js';
import {
  conversationsQuery,
  friendsQuery,
  othersIn,
  peopleQuery,
  titleOf,
  useBlocked,
} from '../social/queries.js';

const MOST = 12;

interface Entry {
  id: string;
  name: string;
  /** What kind of thing it is, or where. */
  note: string;
  /** More words to find it by. */
  also?: string;
  icon: ReactNode;
  open: () => unknown;
}

const to = (destination: Destination) => () => {
  go(destination);
};
const ICON = 'text-muted size-7 p-1.5';

const PAGES: Entry[] = [
  {
    id: 'friends',
    name: 'Friends',
    note: 'Page',
    icon: <UsersRound className={ICON} />,
    open: to({ to: 'friends' }),
  },
  {
    id: 'account',
    name: 'Your account',
    note: 'Page',
    also: 'settings preferences',
    icon: <Settings className={ICON} />,
    open: to({ to: 'account' }),
  },
];

/** Finds servers, channels, conversations and people by name, and goes there. */
export function Switcher({ selfId, onClose }: { selfId: string; onClose: () => void }) {
  const [text, setText] = useState('');
  const [index, setIndex] = useState(0);
  const listId = useId();
  const entries = useEntries(selfId);
  const words = text.trim().toLowerCase();
  const near = search(entries, words);
  const others = usePeople(words, near);
  const found = [...near, ...others.people].slice(0, MOST);
  const chosen = Math.min(index, found.length - 1);

  const open = useMutation({
    mutationFn: async (entry: Entry) => {
      await entry.open();
    },
    onSuccess: onClose,
  });
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    const entry = found[chosen];
    if (step && found.length > 0) {
      event.preventDefault();
      setIndex((chosen + step + found.length) % found.length);
    } else if (event.key === 'Enter' && entry) {
      event.preventDefault();
      open.mutate(entry);
    }
  };
  return (
    <Radix.Root open onOpenChange={onClose}>
      <Radix.Portal>
        <Radix.Overlay className="fixed inset-0 z-30 bg-black/60" />
        <Radix.Content
          aria-describedby={undefined}
          className="bg-penumbra border-line fixed top-[14vh] left-1/2 z-30 flex max-h-[70vh] w-140 max-w-[92vw] -translate-x-1/2 flex-col overflow-hidden rounded-2xl border shadow-2xl"
        >
          <Radix.Title className="sr-only">Go to</Radix.Title>
          <div className="border-line flex items-center gap-3 border-b px-5">
            <Search size={18} className="text-muted shrink-0" aria-hidden />
            <input
              role="combobox"
              aria-label="Server, channel or person"
              aria-expanded={found.length > 0}
              aria-controls={listId}
              {...(found.length > 0 && { 'aria-activedescendant': `${listId}-${chosen}` })}
              autoComplete="off"
              spellCheck={false}
              maxLength={100}
              placeholder="Go to a server, channel or person"
              value={text}
              onChange={({ target }) => {
                setText(target.value);
                setIndex(0);
              }}
              onKeyDown={onKeyDown}
              className="placeholder:text-muted h-14 grow bg-transparent text-base select-text focus-visible:outline-none"
            />
          </div>
          {open.error && (
            <p role="alert" className="text-flare px-5 pt-3">
              {open.error.message}
            </p>
          )}
          <ul id={listId} role="listbox" aria-label="Results" className="overflow-y-auto p-2">
            {found.map((entry, position) => (
              <li
                key={entry.id}
                id={`${listId}-${position}`}
                ref={(row) => {
                  if (position === chosen) row?.scrollIntoView({ block: 'nearest' });
                }}
                role="option"
                aria-selected={position === chosen}
                onMouseMove={() => {
                  setIndex(position);
                }}
                onClick={() => {
                  open.mutate(entry);
                }}
                className={cn(
                  'flex h-11 items-center gap-3 rounded-lg px-3',
                  position === chosen && 'bg-raised',
                )}
              >
                {entry.icon}
                <span className="truncate font-medium">{entry.name}</span>
                <span className="text-muted ml-auto max-w-1/2 shrink-0 truncate pl-3 text-xs">
                  {entry.note}
                </span>
              </li>
            ))}
          </ul>
          {found.length === 0 && (
            <p role="status" className="text-muted px-5 pb-5">
              {others.searching ? 'Searching.' : 'Nothing you can go to has this name.'}
            </p>
          )}
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}

function useEntries(selfId: string): Entry[] {
  const { data: servers } = useQuery(serversQuery);
  const { data: channels } = useQuery(channelsQuery);
  const { data: conversations } = useQuery(conversationsQuery);
  const { data: people } = useQuery(friendsQuery);
  return useMemo(() => {
    const icon = (name: string, color: string | null, picture: string | null) => (
      <Avatar name={name} color={color} picture={picture} className="size-7 text-xs" />
    );
    const direct = new Set<string>();
    const entries: Entry[] = [];
    for (const conversation of conversations ?? []) {
      const { id, type } = conversation;
      const name = titleOf(conversation, selfId);
      const [other] = type === 'DIRECT' ? othersIn(conversation, selfId) : [];
      if (other) direct.add(other.id);
      entries.push({
        id,
        name,
        note: other ? `@${other.username}` : 'Group',
        ...(other && { also: other.username }),
        icon: icon(name, other?.accentColor ?? null, other?.avatar ?? null),
        open: to({ to: 'conversation', id }),
      });
    }
    for (const { id, name, username, accentColor, avatar } of people?.friends ?? []) {
      if (direct.has(id)) continue;
      entries.push({
        id,
        name,
        note: `@${username}`,
        also: username,
        icon: icon(name, accentColor, avatar),
        open: () => openConversation({ type: 'DIRECT', userId: id }),
      });
    }
    for (const { id, name, icon: picture } of servers ?? []) {
      entries.push({
        id,
        name,
        note: 'Server',
        icon: icon(name, null, picture),
        open: to({ to: 'server', id }),
      });
    }
    for (const { id, serverId, name, type } of channels ?? []) {
      const { Icon } = CHANNEL_TYPES[type];
      entries.push({
        id,
        name,
        note: servers?.find((server) => server.id === serverId)?.name ?? '',
        icon: <Icon className={ICON} />,
        open: to({ to: 'server', id: serverId, channelId: id }),
      });
    }
    return [...entries, ...PAGES];
  }, [servers, channels, conversations, people, selfId]);
}

/** Names that begin with the text come first, then words that do, then the rest. */
function search(entries: Entry[], text: string): Entry[] {
  if (text === '') return entries;
  const rank = ({ name, also }: Entry): number => {
    const words = `${name} ${also ?? ''}`.toLowerCase();
    if (words.startsWith(text)) return 0;
    if (words.includes(` ${text}`)) return 1;
    return words.includes(text) ? 2 : 3;
  };
  return entries
    .map((entry) => ({ entry, rank: rank(entry) }))
    .filter((found) => found.rank < 3)
    .sort((a, b) => a.rank - b.rank)
    .map(({ entry }) => entry);
}

/** People from shared servers, who are not in any list here. */
function usePeople(text: string, near: Entry[]): { people: Entry[]; searching: boolean } {
  const { data: q } = userSearchSchema.shape.q.safeParse(useSettled(text));
  const { data: found = [], isFetching } = useQuery({
    ...peopleQuery(q ?? ''),
    enabled: q !== undefined,
  });
  const blocked = useBlocked();
  const known = new Set(near.map(({ note }) => note));
  const people = text === '' ? [] : found;
  return {
    searching: isFetching,
    people: people
      .filter(({ id, username }) => !blocked.has(id) && !known.has(`@${username}`))
      .map(({ id, name, username, accentColor, avatar }) => ({
        id,
        name,
        note: `@${username}`,
        icon: (
          <Avatar name={name} color={accentColor} picture={avatar} className="size-7 text-xs" />
        ),
        open: () => {
          openProfile(id);
        },
      })),
  };
}

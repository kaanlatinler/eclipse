import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  type Channel,
  MAX_ATTACHMENTS,
  type Message,
  type Person,
  type SelfUser,
} from '@eclipse/shared';
import { useQuery } from '@tanstack/react-query';
import { type LucideIcon, Pin, Search, Users } from 'lucide-react';
import { create } from 'zustand';
import { IconButton } from '../components/icon-button.js';
import { Loadable } from '../components/loadable.js';
import { ApiError } from '../lib/api.js';
import { useLive } from '../lib/live.js';
import { useShortcut } from '../lib/shortcuts.js';
import { Composer } from './composer.js';
import { addFiles } from './drafts.js';
import { MessageList } from './message-list.js';
import type { Rights } from './message-row.js';
import {
  loadMore,
  markRead,
  showAround,
  showLatest,
  timelineQuery,
  unreadIn,
  unreadQuery,
} from './queries.js';
import { SearchPanel, PinsPanel } from './side-panel.js';
import type { Timeline } from './timeline.js';

/** A channel or a conversation. */
export interface Place {
  id: string;
  name: string;
  description?: string | null | undefined;
  Icon: LucideIcon;
  iconLabel: string;
  rights: Rights & { attach: boolean };
  /** What to show where the history begins. */
  beginning: string;
  /** Why there is no place to write. */
  readOnly: string;
  search: SearchScope;
  /** Who can be mentioned: everybody in a conversation, or the members of a server. */
  people: Person[] | { serverId: string };
}
export interface SearchScope {
  name: string;
  path: string;
  /** Names the channel of each result. */
  channels?: Channel[];
}

/** Stays as it is from one place to the next. */
const usePanels = create<{ members: boolean }>(() => ({ members: false }));

interface PlaceViewProps {
  place: Place;
  self: SelfUser;
  /** The message that brought the person here. */
  arriveAt: string | null;
  /** For search results in other channels. */
  onOpenPlace?: (placeId: string, messageId: string) => void;
  /** More buttons for the header. */
  children?: ReactNode;
  /** Who is here, as a panel of its own. */
  members?: (onClose: () => void) => ReactNode;
  /** Something that goes on here, above the messages. */
  stage?: ReactNode;
}

/** One place where people write. Mounted anew for each. */
export function PlaceView({
  place,
  self,
  arriveAt,
  onOpenPlace,
  children,
  members,
  stage,
}: PlaceViewProps) {
  const { id: placeId, rights, Icon } = place;
  const timeline = useQuery(timelineQuery(placeId));
  const [panel, setPanel] = useState<'search' | 'pins' | null>(null);
  const showsMembers = usePanels(({ members: shown }) => shown) && panel === null;
  const setMembers = (shown: boolean) => {
    setPanel(null);
    usePanels.setState({ members: shown });
  };
  const searchField = useRef<HTMLInputElement>(null);
  useShortcut('search', () => {
    setPanel('search');
    searchField.current?.focus();
  });
  const [target, setTarget] = useState<string | null>(arriveAt);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  /** Runs something that may fail without the person having asked for it directly. */
  const attempt = useCallback((work: () => Promise<void>) => {
    setProblem(null);
    work().catch((error: unknown) => {
      if (!(error instanceof ApiError)) throw error;
      setProblem(error.message);
    });
  }, []);
  const jump = useCallback(
    (messageId: string) => {
      attempt(async () => {
        setTarget(null);
        await showAround(placeId, messageId);
        setTarget(messageId);
      });
    },
    [attempt, placeId],
  );
  const open = (message: Message) => {
    if (message.placeId === placeId) {
      jump(message.id);
      return;
    }
    attempt(async () => {
      await showAround(message.placeId, message.id);
      onOpenPlace?.(message.placeId, message.id);
    });
  };
  const [atEnd, setAtEnd] = useState(false);
  const readUpTo = useReading(placeId, timeline.data, atEnd);
  const toggle = (name: 'search' | 'pins') => () => {
    setPanel((current) => (current === name ? null : name));
  };

  return (
    <div className="flex min-h-0 min-w-0">
      <section
        aria-label={place.name}
        className="flex min-w-0 grow flex-col"
        onDragOver={(event) => {
          event.preventDefault();
        }}
        onDrop={(event) => {
          event.preventDefault();
          if (rights.attach) {
            addFiles(placeId, [...event.dataTransfer.files], MAX_ATTACHMENTS);
          }
        }}
      >
        <header className="border-line flex h-14 shrink-0 items-center gap-2.5 border-b max-lg:gap-1 pr-3 pl-5">
          <Icon size={18} className="text-muted shrink-0" aria-label={place.iconLabel} />
          <h2 className="min-w-0 truncate text-base font-semibold" title={place.name}>
            {place.name}
          </h2>
          {/* Gives way first when there is little room. */}
          <p
            className="text-muted ml-1 min-w-0 shrink-[9999] grow truncate"
            title={place.description ?? undefined}
          >
            {place.description}
          </p>
          {children}
          <IconButton
            label="Pinned messages"
            Icon={Pin}
            aria-pressed={panel === 'pins'}
            onClick={toggle('pins')}
          />
          <IconButton
            label="Search messages"
            Icon={Search}
            aria-pressed={panel === 'search'}
            onClick={toggle('search')}
          />
          {members && (
            <IconButton
              label="Members of the server"
              Icon={Users}
              aria-pressed={showsMembers}
              onClick={() => {
                setMembers(!showsMembers);
              }}
            />
          )}
        </header>
        {stage}
        {timeline.data ? (
          <MessageList
            placeId={placeId}
            beginning={place.beginning}
            timeline={timeline.data}
            self={{
              id: self.id,
              name: self.displayName,
              accentColor: self.accentColor,
              avatar: self.avatar,
            }}
            rights={rights}
            readUpTo={readUpTo}
            target={target}
            editingId={editingId}
            onEdit={setEditingId}
            onJump={jump}
            onMore={(direction) => {
              attempt(() => loadMore(placeId, direction));
            }}
            onLatest={() => {
              setTarget(null);
              attempt(() => showLatest(placeId));
            }}
            onAtEnd={setAtEnd}
          />
        ) : (
          <div className="grow p-5">
            <Loadable query={timeline} what="messages">
              {() => null}
            </Loadable>
          </div>
        )}
        {problem && (
          <p role="alert" className="text-flare px-5 pb-2">
            {problem}
          </p>
        )}
        {rights.write ? (
          <Composer
            place={place}
            onEditLast={() => {
              const own = timeline.data?.items.findLast(({ author }) => author.id === self.id);
              if (own) setEditingId(own.id);
            }}
          />
        ) : (
          <p className="text-muted bg-penumbra mx-5 rounded-xl px-4 py-3">{place.readOnly}</p>
        )}
        <Typing placeId={placeId} />
      </section>
      {panel === 'pins' && (
        <PinsPanel
          place={place}
          onOpen={open}
          onClose={() => {
            setPanel(null);
          }}
        />
      )}
      {panel === 'search' && (
        <SearchPanel
          scope={place.search}
          field={searchField}
          onOpen={open}
          onClose={() => {
            setPanel(null);
          }}
        />
      )}
      {showsMembers &&
        members?.(() => {
          setMembers(false);
        })}
    </div>
  );
}

function Typing({ placeId }: { placeId: string }) {
  const names = Object.values(useLive(({ typing }) => typing[placeId]) ?? {});
  let text = '';
  if (names.length === 1) text = `${names[0]} is typing`;
  else if (names.length === 2) text = `${names[0]} and ${names[1]} are typing`;
  else if (names.length > 2) text = 'Several people are typing';
  return (
    <p role="status" className="text-muted h-7 shrink-0 truncate px-6 pt-1 text-xs">
      {text}
    </p>
  );
}

function watchFocus(notify: () => void): () => void {
  window.addEventListener('focus', notify);
  window.addEventListener('blur', notify);
  return () => {
    window.removeEventListener('focus', notify);
    window.removeEventListener('blur', notify);
  };
}

/**
 * Marks what is on screen as read while the window is in use. Returns where the line goes that
 * separates what is new: where reading stopped when the place was opened, or when the person
 * last looked away.
 */
function useReading(
  placeId: string,
  timeline: Timeline | undefined,
  atEnd: boolean,
): string | null {
  const { data: unread } = useQuery(unreadQuery);
  const entry = unread?.find((other) => other.placeId === placeId);
  const focused = useSyncExternalStore(watchFocus, () => document.hasFocus());
  const [line, setLine] = useState<string | null>(() => unreadIn(placeId)?.readUpTo ?? null);
  const looking = focused && atEnd;
  // Something arrived while the person looked elsewhere. What they see live gets no line.
  if (entry && !looking && line !== entry.readUpTo) setLine(entry.readUpTo);
  const last = timeline?.newer === null ? timeline.items.at(-1)?.id : undefined;
  useEffect(() => {
    if (looking && last && unread) markRead(placeId, last);
  }, [looking, last, unread, placeId]);
  return line;
}

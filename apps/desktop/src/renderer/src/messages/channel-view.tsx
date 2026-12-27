import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import {
  canWrite,
  type Channel,
  MAX_ATTACHMENTS,
  type Message,
  type SelfUser,
  type Server,
} from '@eclipse/shared';
import { useQuery } from '@tanstack/react-query';
import { Pin, Search } from 'lucide-react';
import { IconButton } from '../components/icon-button.js';
import { Loadable } from '../components/loadable.js';
import { ApiError } from '../lib/api.js';
import { useLive } from '../lib/live.js';
import { CHANNEL_TYPES } from '../servers/channel-list.js';
import { Composer } from './composer.js';
import { addFiles } from './drafts.js';
import { MessageList } from './message-list.js';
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

interface ChannelViewProps {
  server: Server;
  channel: Channel;
  self: SelfUser;
  /** The message that brought the person here. */
  arriveAt: string | null;
  onOpenChannel: (channelId: string, messageId: string) => void;
}

/** One text channel. Mounted anew for each channel. */
export function ChannelView({ server, channel, self, arriveAt, onOpenChannel }: ChannelViewProps) {
  const { id: channelId } = channel;
  const timeline = useQuery(timelineQuery(channelId));
  const [panel, setPanel] = useState<'search' | 'pins' | null>(null);
  const [target, setTarget] = useState<string | null>(arriveAt);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const rights = {
    write: canWrite(channel.type, new Set(channel.permissions)),
    manage: channel.permissions.includes('MANAGE_MESSAGES'),
  };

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
        await showAround(channelId, messageId);
        setTarget(messageId);
      });
    },
    [attempt, channelId],
  );
  const open = (message: Message) => {
    if (message.channelId === channelId) {
      jump(message.id);
      return;
    }
    attempt(async () => {
      await showAround(message.channelId, message.id);
      onOpenChannel(message.channelId, message.id);
    });
  };
  const [atEnd, setAtEnd] = useState(false);
  const readUpTo = useReading(channelId, timeline.data, atEnd);
  const { Icon, label } = CHANNEL_TYPES[channel.type];
  const toggle = (name: 'search' | 'pins') => () => {
    setPanel((current) => (current === name ? null : name));
  };

  return (
    <div className="flex min-h-0 min-w-0">
      <section
        aria-label={channel.name}
        className="flex min-w-0 grow flex-col"
        onDragOver={(event) => {
          event.preventDefault();
        }}
        onDrop={(event) => {
          event.preventDefault();
          if (rights.write && channel.permissions.includes('ATTACH_FILES')) {
            addFiles(channelId, [...event.dataTransfer.files], MAX_ATTACHMENTS);
          }
        }}
      >
        <header className="border-line flex h-14 shrink-0 items-center gap-2.5 border-b pr-3 pl-5">
          <Icon size={18} className="text-muted shrink-0" aria-label={label} />
          <h2 className="shrink-0 text-base font-semibold">{channel.name}</h2>
          <p className="text-muted min-w-0 grow truncate" title={channel.description ?? undefined}>
            {channel.description}
          </p>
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
        </header>
        {timeline.data ? (
          <MessageList
            channelId={channelId}
            beginning={`This is where ${channel.name} begins.`}
            timeline={timeline.data}
            self={{ id: self.id, name: self.displayName, accentColor: self.accentColor }}
            rights={rights}
            readUpTo={readUpTo}
            target={target}
            editingId={editingId}
            onEdit={setEditingId}
            onJump={jump}
            onMore={(direction) => {
              attempt(() => loadMore(channelId, direction));
            }}
            onLatest={() => {
              setTarget(null);
              attempt(() => showLatest(channelId));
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
            serverId={server.id}
            channel={channel}
            onEditLast={() => {
              const own = timeline.data?.items.findLast(({ author }) => author.id === self.id);
              if (own) setEditingId(own.id);
            }}
          />
        ) : (
          <p className="text-muted bg-penumbra mx-5 rounded-xl px-4 py-3">
            You can read this channel, but not write in it.
          </p>
        )}
        <Typing channelId={channelId} />
      </section>
      {panel === 'pins' && (
        <PinsPanel
          channel={channel}
          onOpen={open}
          onClose={() => {
            setPanel(null);
          }}
        />
      )}
      {panel === 'search' && (
        <SearchPanel
          server={server}
          onOpen={open}
          onClose={() => {
            setPanel(null);
          }}
        />
      )}
    </div>
  );
}

function Typing({ channelId }: { channelId: string }) {
  const names = Object.values(useLive(({ typing }) => typing[channelId]) ?? {});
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
 * separates what is new: where reading stopped when the channel was opened, or when the person
 * last looked away.
 */
function useReading(
  channelId: string,
  timeline: Timeline | undefined,
  atEnd: boolean,
): string | null {
  const { data: unread } = useQuery(unreadQuery);
  const entry = unread?.find((other) => other.channelId === channelId);
  const focused = useSyncExternalStore(watchFocus, () => document.hasFocus());
  const [line, setLine] = useState<string | null>(() => unreadIn(channelId)?.readUpTo ?? null);
  const looking = focused && atEnd;
  // Something arrived while the person looked elsewhere. What they see live gets no line.
  if (entry && !looking && line !== entry.readUpTo) setLine(entry.readUpTo);
  const last = timeline?.newer === null ? timeline.items.at(-1)?.id : undefined;
  useEffect(() => {
    if (looking && last && unread) markRead(channelId, last);
  }, [looking, last, unread, channelId]);
  return line;
}

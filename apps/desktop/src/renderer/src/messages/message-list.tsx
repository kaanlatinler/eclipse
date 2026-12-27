import {
  Component,
  Fragment,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react';
import type { Message } from '@eclipse/shared';
import { RotateCcw, Trash2 } from 'lucide-react';
import { Avatar } from '../components/avatar.js';
import { Button } from '../components/button.js';
import { IconButton } from '../components/icon-button.js';
import { useBlocked } from '../social/queries.js';
import { discard, type Outgoing, sendAgain, useOutgoing } from './drafts.js';
import { Body, MessageRow, type Rights } from './message-row.js';
import { isAfter, type Timeline } from './timeline.js';

const TOGETHER_MS = 7 * 60_000;
const day = new Intl.DateTimeFormat(undefined, { dateStyle: 'full' });

interface MessageListProps {
  placeId: string;
  /** What to show where the history begins. */
  beginning: string;
  timeline: Timeline;
  self: { id: string; name: string; accentColor: string | null; avatar: string | null };
  rights: Rights;
  /** Where reading stopped before the place was opened. */
  readUpTo: string | null;
  target: string | null;
  editingId: string | null;
  onEdit: (messageId: string | null) => void;
  onJump: (messageId: string) => void;
  onMore: (direction: 'older' | 'newer') => void;
  onLatest: () => void;
  onAtEnd: (atEnd: boolean) => void;
}

export function MessageList(props: MessageListProps) {
  const { placeId, timeline, self, rights, readUpTo, target, onMore, onAtEnd } = props;
  const { items } = timeline;
  const scroller = useRef<HTMLDivElement>(null);
  const outgoing = useOutgoing(placeId);
  const blocked = useBlocked();

  useEffect(() => {
    if (!target) return;
    scroller.current
      ?.querySelector(`[data-message="${target}"]`)
      ?.scrollIntoView({ block: 'center' });
  }, [target]);

  // Somebody who sends a message wants to see it.
  const sending = outgoing.length;
  useEffect(() => {
    if (sending > 0) scroller.current?.scrollTo({ top: 0 });
  }, [sending]);

  const firstNew = items.find(
    ({ id, author }) => readUpTo !== null && isAfter(id, readUpTo) && author.id !== self.id,
  )?.id;
  return (
    // Reversed, so the browser itself keeps the end in view and nothing moves when older
    // messages are put in front.
    <div
      ref={scroller}
      tabIndex={0}
      role="region"
      aria-label="Message history"
      className="flex min-h-0 grow flex-col-reverse overflow-y-auto pb-4 focus-visible:outline-none"
    >
      <KeepPlace scroller={scroller} timeline={timeline} />
      <Edge
        key={`end ${timeline.newer ?? ''}`}
        onSeen={(seen) => {
          if (timeline.newer) {
            if (seen) onMore('newer');
          } else onAtEnd(seen);
        }}
      />
      <div>
        {timeline.older ? (
          <Edge
            key={`start ${timeline.older}`}
            onSeen={(seen) => {
              if (seen) onMore('older');
            }}
          />
        ) : (
          <p className="text-muted px-5 pt-10">{props.beginning}</p>
        )}
        <ol aria-label="Messages">
          {items.map((message, index) => {
            const before = items[index - 1];
            const newDay = !before || !sameDay(before, message);
            return (
              <Fragment key={message.id}>
                {newDay && (
                  <li className="text-muted mt-6 mb-2 text-center text-xs font-medium">
                    {day.format(new Date(message.createdAt))}
                  </li>
                )}
                {message.id === firstNew && (
                  <li className="text-violet-bright my-2 flex items-center gap-3 px-5 text-xs font-semibold">
                    <span className="bg-violet h-px grow" aria-hidden />
                    New
                  </li>
                )}
                <Unless
                  blocked={blocked.has(message.author.id) && message.id !== target}
                  name={message.author.name}
                >
                  <MessageRow
                    message={message}
                    selfId={self.id}
                    rights={rights}
                    continues={!newDay && message.id !== firstNew && continues(before, message)}
                    marked={message.id === target}
                    editing={message.id === props.editingId}
                    onEdit={props.onEdit}
                    onJump={props.onJump}
                  />
                </Unless>
              </Fragment>
            );
          })}
        </ol>
        {timeline.newer === null && outgoing.length > 0 && (
          <ol aria-label="Sending">
            {outgoing.map((message) => (
              <OutgoingRow
                key={message.clientNonce}
                placeId={placeId}
                message={message}
                self={self}
              />
            ))}
          </ol>
        )}
      </div>
      {timeline.newer !== null && (
        <div className="sticky bottom-0 z-10 flex justify-center">
          <Button onClick={props.onLatest}>Go to the latest messages</Button>
        </div>
      )}
    </div>
  );
}

interface KeepPlaceProps {
  scroller: RefObject<HTMLDivElement | null>;
  timeline: Timeline;
}
interface Spot {
  element: Element;
  top: number;
}

/**
 * What somebody reads stays where it is when messages below it come or go. The browser does the
 * same on its own, but not where the list begins or ends. A class, because only this way React
 * tells before it changes the page.
 */
class KeepPlace extends Component<KeepPlaceProps> {
  override getSnapshotBeforeUpdate(before: KeepPlaceProps): Spot | null {
    const list = this.props.scroller.current;
    if (!list || before.timeline === this.props.timeline) return null;
    // Whoever is at the newest message follows the conversation.
    if (before.timeline.newer === null && list.scrollTop > -1) return null;
    const { top } = list.getBoundingClientRect();
    for (const element of list.querySelectorAll('[data-message]')) {
      const box = element.getBoundingClientRect();
      if (box.bottom > top) return { element, top: box.top };
    }
    return null;
  }

  override componentDidUpdate(_before: KeepPlaceProps, _state: unknown, spot: Spot | null): void {
    const list = this.props.scroller.current;
    if (!list || !spot?.element.isConnected) return;
    const moved = spot.element.getBoundingClientRect().top - spot.top;
    if (Math.abs(moved) >= 1) list.scrollTop += moved;
  }

  override render(): null {
    return null;
  }
}

/** Folds away what somebody wrote whom the person has blocked, until they ask for it. */
function Unless({
  blocked,
  name,
  children,
}: {
  blocked: boolean;
  name: string;
  children: ReactNode;
}) {
  const [shown, setShown] = useState(false);
  if (!blocked || shown) return children;
  return (
    <li className="text-muted px-5 py-1 pl-18">
      A message from {name}, whom you blocked.{' '}
      <Button
        variant="link"
        onClick={() => {
          setShown(true);
        }}
      >
        Show it
      </Button>
    </li>
  );
}

/** Tells whether one end of the list is in view, or nearly. */
function Edge({ onSeen }: { onSeen: (seen: boolean) => void }) {
  const element = useRef<HTMLDivElement>(null);
  const report = useRef(onSeen);
  useEffect(() => {
    report.current = onSeen;
  });
  useEffect(() => {
    if (!element.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        report.current(entries.at(-1)?.isIntersecting ?? false);
      },
      { root: element.current.closest('[role=region]'), rootMargin: '80px' },
    );
    observer.observe(element.current);
    return () => {
      observer.disconnect();
    };
  }, []);
  return <div ref={element} className="h-px shrink-0" />;
}

function OutgoingRow({
  placeId,
  message,
  self,
}: {
  placeId: string;
  message: Outgoing;
  self: MessageListProps['self'];
}) {
  const { clientNonce, content, attachments, error } = message;
  return (
    <li className="mt-3 grid grid-cols-[2.5rem_minmax(0,1fr)] gap-x-3 px-5 py-0.5">
      <Avatar
        name={self.name}
        color={self.accentColor}
        picture={self.avatar}
        className="size-10 opacity-60"
      />
      <div className="min-w-0">
        <p className="font-semibold opacity-60">{self.name}</p>
        <div className="opacity-60">
          <Body>{content || attachments.map(({ name }) => name).join(', ')}</Body>
        </div>
        {error && (
          <div className="flex items-center gap-1">
            <p role="alert" className="text-flare text-xs">
              Not sent. {error}
            </p>
            <IconButton
              label="Send again"
              Icon={RotateCcw}
              onClick={() => {
                sendAgain(placeId, message);
              }}
            />
            <IconButton
              label="Discard"
              Icon={Trash2}
              onClick={() => {
                discard(placeId, clientNonce);
              }}
            />
          </div>
        )}
      </div>
    </li>
  );
}

function sameDay(a: Message, b: Message): boolean {
  return new Date(a.createdAt).toDateString() === new Date(b.createdAt).toDateString();
}

function continues(before: Message | undefined, message: Message): boolean {
  return (
    before !== undefined &&
    before.author.id === message.author.id &&
    !message.replyTo &&
    !message.pinned &&
    Date.parse(message.createdAt) - Date.parse(before.createdAt) < TOGETHER_MS
  );
}

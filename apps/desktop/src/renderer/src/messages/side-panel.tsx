import { type ReactNode, type RefObject, useState } from 'react';
import { type Channel, type Message, searchQuerySchema } from '@eclipse/shared';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { Button } from '../components/button.js';
import { Field } from '../components/field.js';
import { IconButton } from '../components/icon-button.js';
import { Loadable } from '../components/loadable.js';
import { cn } from '../lib/cn.js';
import { useSettled } from '../lib/use-settled.js';
import { useBlocked } from '../social/queries.js';
import type { Place, SearchScope } from './place-view.js';
import { pinsQuery, searchQuery } from './queries.js';
import { RichText } from './rich-text.js';

const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

interface PanelProps {
  onClose: () => void;
  onOpen: (message: Message) => void;
}

export function Panel({
  title,
  onClose,
  className = 'w-88 max-lg:w-72',
  children,
}: {
  title: string;
  className?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <aside
      aria-label={title}
      className={cn('border-line flex min-h-0 shrink-0 flex-col border-l', className)}
      onKeyDown={({ key }) => {
        if (key === 'Escape') onClose();
      }}
    >
      <header className="flex items-center justify-between py-3 pr-3 pl-5">
        <h2 className="text-base font-semibold">{title}</h2>
        <IconButton label="Close" Icon={X} onClick={onClose} />
      </header>
      <div className="min-h-0 grow space-y-3 overflow-y-auto px-5 pb-5">{children}</div>
    </aside>
  );
}

export function PinsPanel({ place, onClose, onOpen }: PanelProps & { place: Place }) {
  const pins = useQuery(pinsQuery(place.id));
  return (
    <Panel title="Pinned messages" onClose={onClose}>
      <Loadable query={pins} what="pinned messages">
        {(messages) =>
          messages.length === 0 ? (
            <p className="text-muted">Nothing is pinned in {place.name} yet.</p>
          ) : (
            <Results messages={messages} onOpen={onOpen} />
          )
        }
      </Loadable>
    </Panel>
  );
}

export function SearchPanel({
  scope,
  field,
  onClose,
  onOpen,
}: PanelProps & { scope: SearchScope; field: RefObject<HTMLInputElement | null> }) {
  const [text, setText] = useState('');
  const { data: q } = searchQuerySchema.shape.q.safeParse(useSettled(text));
  const found = useInfiniteQuery({ ...searchQuery(scope.path, q ?? ''), enabled: q !== undefined });
  const messages = found.data?.pages.flatMap(({ items }) => items) ?? [];
  return (
    <Panel title="Search" onClose={onClose}>
      <Field
        label={`Messages in ${scope.name}`}
        ref={field}
        type="search"
        autoFocus
        value={text}
        maxLength={200}
        hint="Finds whole words. Put a phrase in quotes."
        onChange={({ target }) => {
          setText(target.value);
        }}
      />
      {found.error && <p role="alert">{found.error.message}</p>}
      {q && found.isSuccess && messages.length === 0 && (
        <p className="text-muted">No message has these words.</p>
      )}
      <Results
        messages={messages}
        {...(scope.channels && { channels: scope.channels })}
        onOpen={onOpen}
      />
      {found.hasNextPage && (
        <Button
          variant="quiet"
          disabled={found.isFetchingNextPage}
          onClick={() => void found.fetchNextPage()}
        >
          Show more
        </Button>
      )}
    </Panel>
  );
}

function Results({
  messages,
  channels,
  onOpen,
}: {
  messages: Message[];
  /** Names the channel of each result. */
  channels?: Channel[];
  onOpen: PanelProps['onOpen'];
}) {
  const blocked = useBlocked();
  return (
    <ul className="space-y-2">
      {messages.map((message) => {
        const { id, author, createdAt, placeId, content, attachments } = message;
        const channel = channels?.find((entry) => entry.id === placeId);
        return (
          <li key={id} className="bg-penumbra rounded-lg p-3">
            <p className="flex items-baseline justify-between gap-2">
              <span className="truncate font-semibold">{author.name}</span>
              {channel && <span className="text-muted truncate text-xs">{channel.name}</span>}
            </p>
            <div className="mt-1 line-clamp-4 break-words whitespace-pre-wrap">
              {blocked.has(author.id) ? (
                <span className="text-muted">From somebody you blocked</span>
              ) : content ? (
                <RichText
                  content={content}
                  mentions={message.mentions}
                  mentionsEveryone={message.mentionsEveryone}
                />
              ) : (
                attachments.map(({ name }) => name).join(', ')
              )}
            </div>
            <p className="text-muted mt-2 flex items-center justify-between text-xs">
              <time dateTime={createdAt}>{when.format(new Date(createdAt))}</time>
              <Button
                variant="link"
                onClick={() => {
                  onOpen(message);
                }}
              >
                Show
              </Button>
            </p>
          </li>
        );
      })}
    </ul>
  );
}

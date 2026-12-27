import { type ClipboardEvent, type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import {
  FILE_TYPES,
  MAX_ATTACHMENTS,
  MAX_MESSAGE_LENGTH,
  type Member,
  type Message,
  type Person,
} from '@eclipse/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Paperclip, SendHorizontal, Smile, X } from 'lucide-react';
import { Avatar } from '../components/avatar.js';
import { IconButton } from '../components/icon-button.js';
import { api } from '../lib/api.js';
import { cn } from '../lib/cn.js';
import { membersQuery } from '../servers/queries.js';
import { formatSize } from './attachments.js';
import {
  addFiles,
  changeDraft,
  type DraftFile,
  removeFile,
  sendDraft,
  useDraft,
} from './drafts.js';
import type { Place } from './place-view.js';
import { EmojiPicker } from './emoji-picker.js';

const TYPING_EVERY_MS = 4_000;
const SUGGESTIONS = 6;
const ACCEPT = Object.values(FILE_TYPES)
  .flat()
  .map((extension) => `.${extension}`)
  .join(',');

interface ComposerProps {
  place: Place;
  /** For the arrow key that goes back to the last own message. */
  onEditLast: () => void;
}

export function Composer({ place, onEditLast }: ComposerProps) {
  const { id: placeId, name, rights } = place;
  const { text, replyTo, files } = useDraft(placeId);
  const input = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const typing = useTypingReport(placeId);
  const [cursor, setCursor] = useState(0);
  const mention = useMentionSearch(place.people, text, cursor);

  useEffect(() => {
    input.current?.focus();
  }, [placeId, replyTo]);

  const canAttach = rights.attach;
  const waiting = files.some(({ attachment }) => !attachment);
  const canSend = (text.trim() !== '' || files.length > 0) && !waiting;

  const send = () => {
    sendDraft(placeId);
    typing.reset();
  };
  const write = (next: string, position: number) => {
    changeDraft(placeId, () => ({ text: next.slice(0, MAX_MESSAGE_LENGTH) }));
    setCursor(position);
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(position, position);
    });
  };
  const insertText = (added: string) => {
    const { selectionStart: from, selectionEnd: to } = input.current ?? {
      selectionStart: text.length,
      selectionEnd: text.length,
    };
    write(text.slice(0, from) + added + text.slice(to), from + added.length);
  };
  const complete = (username: string) => {
    if (!mention) return;
    const before = `${text.slice(0, mention.start)}@${username} `;
    write(before + text.slice(cursor).trimStart(), before.length);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    // Enter also accepts a suggestion of the input method, which must not send.
    if (event.nativeEvent.isComposing) return;
    // With these, the arrows go to another channel.
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (mention && mention.options.length > 0) {
      const { options, index, setIndex } = mention;
      const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (step) {
        event.preventDefault();
        setIndex((index + step + options.length) % options.length);
        return;
      }
      const chosen = options[index];
      if ((event.key === 'Enter' || event.key === 'Tab') && chosen) {
        event.preventDefault();
        complete(chosen.username);
        return;
      }
      if (event.key === 'Escape') {
        mention.dismiss();
        return;
      }
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (canSend) send();
    } else if (event.key === 'ArrowUp' && text === '') {
      event.preventDefault();
      onEditLast();
    } else if (event.key === 'Escape' && replyTo) {
      changeDraft(placeId, () => ({ replyTo: null }));
    }
  };
  const onPaste = (event: ClipboardEvent) => {
    const pasted = [...event.clipboardData.files];
    if (pasted.length === 0 || !canAttach) return;
    event.preventDefault();
    addFiles(placeId, pasted, MAX_ATTACHMENTS);
  };

  return (
    <div className="relative px-5">
      {mention && mention.options.length > 0 && <Suggestions {...mention} onChoose={complete} />}
      <div className="bg-raised focus-within:border-violet rounded-xl border border-transparent">
        {replyTo && (
          <Replying
            to={replyTo}
            onCancel={() => {
              changeDraft(placeId, () => ({ replyTo: null }));
            }}
          />
        )}
        {files.length > 0 && (
          <ul aria-label="Files to send" className="flex flex-wrap gap-2 px-3 pt-3">
            {files.map((file) => (
              <FileChip
                key={file.key}
                file={file}
                onRemove={() => {
                  removeFile(placeId, file.key);
                }}
              />
            ))}
          </ul>
        )}
        <div className="flex items-end gap-1 p-1.5">
          {canAttach && (
            <>
              <IconButton
                label="Attach files"
                Icon={Paperclip}
                disabled={files.length >= MAX_ATTACHMENTS}
                className="size-9"
                onClick={() => picker.current?.click()}
              />
              <input
                ref={picker}
                type="file"
                multiple
                hidden
                accept={ACCEPT}
                aria-label="Files"
                onChange={({ target }) => {
                  addFiles(placeId, [...(target.files ?? [])], MAX_ATTACHMENTS);
                  target.value = '';
                }}
              />
            </>
          )}
          <textarea
            ref={input}
            aria-label={`Message ${name}`}
            placeholder={`Message ${name}`}
            value={text}
            maxLength={MAX_MESSAGE_LENGTH}
            rows={1}
            {...(mention &&
              mention.options.length > 0 && {
                'aria-controls': mention.listId,
                'aria-activedescendant': `${mention.listId}-${mention.index}`,
              })}
            onChange={({ target }) => {
              changeDraft(placeId, () => ({ text: target.value }));
              setCursor(target.selectionStart);
              if (target.value.trim() !== '') typing.report();
            }}
            onSelect={({ currentTarget }) => {
              setCursor(currentTarget.selectionStart);
            }}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            className="placeholder:text-muted field-sizing-content max-h-60 min-w-0 grow resize-none px-1.5 py-1.5 text-[15px] leading-6 select-text focus-visible:outline-none"
          />
          <EmojiPicker onPick={insertText}>
            <IconButton label="Emoji" Icon={Smile} className="size-9" />
          </EmojiPicker>
          <IconButton
            label="Send"
            Icon={SendHorizontal}
            disabled={!canSend}
            className="text-violet hover:text-violet-bright size-9"
            onClick={() => {
              send();
            }}
          />
        </div>
      </div>
    </div>
  );
}

function Replying({ to, onCancel }: { to: Message; onCancel: () => void }) {
  return (
    <div className="border-line text-muted flex items-center gap-2 border-b py-1 pr-1.5 pl-4 text-xs">
      <p className="min-w-0 grow truncate">
        Answering <span className="text-moonlight font-semibold">{to.author.name}</span>:{' '}
        {to.content || 'a file'}
      </p>
      <IconButton label="Don’t answer" Icon={X} onClick={onCancel} />
    </div>
  );
}

function FileChip({ file, onRemove }: { file: DraftFile; onRemove: () => void }) {
  const { name, size, attachment, error } = file;
  return (
    <li className="bg-penumbra flex max-w-72 items-center gap-1 rounded-lg py-1 pr-1 pl-3">
      <div className="min-w-0">
        <p className="truncate font-medium">{name}</p>
        {error ? (
          <p role="alert" className="text-flare text-xs">
            {error}
          </p>
        ) : (
          <p className="text-muted text-xs">{attachment ? formatSize(size) : 'Uploading'}</p>
        )}
      </div>
      <IconButton label={`Remove ${name}`} Icon={X} onClick={onRemove} />
    </li>
  );
}

interface MentionSearch {
  listId: string;
  /** Where the @ is. */
  start: number;
  options: Person[];
  index: number;
  setIndex: (index: number) => void;
  dismiss: () => void;
}

/** Finds people while somebody writes an @ and the beginning of a name. */
function useMentionSearch(
  people: Place['people'],
  text: string,
  cursor: number,
): MentionSearch | null {
  const listId = useId();
  const [choice, setChoice] = useState({ term: '', index: 0 });
  const [dismissed, setDismissed] = useState<string | null>(null);
  const match = /(?:^|[^\w.@/])@([a-z0-9_.]{0,32})$/i.exec(text.slice(0, cursor));
  const term = match?.[1]?.toLowerCase();
  const start = cursor - (term?.length ?? 0) - 1;
  const active = term !== undefined && dismissed !== `${start}`;
  const members = useInfiniteQuery({
    ...membersQuery('serverId' in people ? people.serverId : '', term ?? ''),
    enabled: active && 'serverId' in people,
    placeholderData: (previous) => previous,
  });
  if (!active) return null;
  const options =
    'serverId' in people
      ? (members.data?.pages[0]?.items.map(toPerson) ?? [])
      : people.filter(
          ({ username, name }) => username.startsWith(term) || name.toLowerCase().startsWith(term),
        );
  // Nothing left to complete, so Enter sends.
  if (options.length === 1 && options[0]?.username === term) return null;
  return {
    listId,
    start,
    options: options.slice(0, SUGGESTIONS),
    index: choice.term === term ? choice.index : 0,
    setIndex: (index) => {
      setChoice({ term, index });
    },
    dismiss: () => {
      setDismissed(`${start}`);
    },
  };
}

const toPerson = ({
  userId,
  username,
  displayName,
  nickname,
  accentColor,
  avatar,
}: Member): Person => ({
  id: userId,
  username,
  name: nickname ?? displayName,
  accentColor,
  avatar,
});

function Suggestions({
  listId,
  options,
  index,
  onChoose,
}: MentionSearch & { onChoose: (username: string) => void }) {
  return (
    <ul
      id={listId}
      role="listbox"
      aria-label="People to mention"
      className="bg-raised border-line absolute bottom-full left-5 z-10 mb-2 w-72 rounded-xl border p-1.5 shadow-2xl"
    >
      {options.map(({ id, username, name, accentColor, avatar }, position) => (
        <li
          key={id}
          id={`${listId}-${position}`}
          role="option"
          aria-selected={position === index}
          // Before the text field loses its focus.
          onMouseDown={(event) => {
            event.preventDefault();
            onChoose(username);
          }}
          className={cn(
            'hover:bg-line flex items-center gap-2.5 rounded-lg px-2 py-1.5',
            position === index && 'bg-line',
          )}
        >
          <Avatar
            name={name}
            color={accentColor}
            picture={avatar}
            className="bg-penumbra size-7 text-xs"
          />
          <span className="truncate font-medium">{name}</span>
          <span className="text-muted truncate text-xs">@{username}</span>
        </li>
      ))}
    </ul>
  );
}

function useTypingReport(placeId: string): { report: () => void; reset: () => void } {
  const last = useRef(0);
  const report = () => {
    if (Date.now() - last.current < TYPING_EVERY_MS) return;
    last.current = Date.now();
    api({ method: 'POST', path: `/places/${placeId}/typing` }).catch((error: unknown) => {
      // Nobody misses it, and sending itself reports real problems.
      console.debug('Could not tell others about typing:', error);
    });
  };
  // The next message is a new occasion, however soon it follows.
  const reset = () => {
    last.current = 0;
  };
  return { report, reset };
}

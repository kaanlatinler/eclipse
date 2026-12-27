import { memo, type ReactNode, useState } from 'react';
import type { Message } from '@eclipse/shared';
import { useMutation } from '@tanstack/react-query';
import { CornerUpLeft, Flag, Pencil, Pin, PinOff, SmilePlus, Trash2 } from 'lucide-react';
import { Avatar } from '../components/avatar.js';
import { Confirm } from '../components/confirm.js';
import { IconButton } from '../components/icon-button.js';
import { api } from '../lib/api.js';
import { cn } from '../lib/cn.js';
import { Report } from '../moderation/report.js';
import { openProfile } from '../social/profile.js';
import { useBlocked } from '../social/queries.js';
import { Attachments, LinkPreviews } from './attachments.js';
import { changeDraft } from './drafts.js';
import { EmojiPicker } from './emoji-picker.js';
import { EditBox } from './edit-box.js';
import { RichText } from './rich-text.js';

const clock = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });
const full = new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeStyle: 'short' });

/** What the person may do here. */
export interface Rights {
  write: boolean;
  pin: boolean;
  /** Delete what others wrote. */
  manage: boolean;
}

interface MessageRowProps {
  message: Message;
  selfId: string;
  rights: Rights;
  /** Follows directly on another message of the same person. */
  continues: boolean;
  /** Just jumped to. */
  marked: boolean;
  editing: boolean;
  onEdit: (messageId: string | null) => void;
  onJump: (messageId: string) => void;
}

export const MessageRow = memo(function MessageRow({
  message,
  selfId,
  rights,
  continues,
  marked,
  editing,
  onEdit,
  onJump,
}: MessageRowProps) {
  const { id, author, content, createdAt, editedAt, replyTo } = message;
  const blocked = useBlocked();
  const meant =
    !blocked.has(author.id) &&
    (message.mentionsEveryone || message.mentions.some((person) => person.id === selfId));
  const reaction = useReaction(id);
  return (
    <li
      data-message={id}
      className={cn(
        'group hover:bg-penumbra/70 focus-within:bg-penumbra/70 relative grid grid-cols-[2.5rem_minmax(0,1fr)] gap-x-3 px-5 py-0.5',
        'compact:grid-cols-[1.75rem_minmax(0,1fr)] compact:py-0',
        !continues && 'compact:mt-1.5 mt-3',
        meant && author.id !== selfId && 'bg-violet/8',
        marked && 'bg-violet/20',
      )}
    >
      {replyTo && (
        <button
          type="button"
          disabled={!replyTo.author}
          onClick={() => {
            onJump(replyTo.id);
          }}
          className="text-muted enabled:hover:text-moonlight col-start-2 mb-0.5 flex min-w-0 items-center gap-1.5 text-left text-xs"
        >
          <CornerUpLeft size={12} className="shrink-0" aria-label="Answer to" />
          {replyTo.author ? (
            <span className="truncate">
              <span className="font-semibold">{replyTo.author.name}</span>{' '}
              {blocked.has(replyTo.author.id) ? 'whom you blocked' : replyTo.content || 'a file'}
            </span>
          ) : (
            'a deleted message'
          )}
        </button>
      )}
      {continues ? (
        <time
          dateTime={createdAt}
          title={full.format(new Date(createdAt))}
          className="text-muted col-start-1 self-start compact:text-[9px] pt-1 text-right text-[11px] opacity-0 group-hover:opacity-100"
        >
          {clock.format(new Date(createdAt))}
        </time>
      ) : (
        <Avatar
          name={author.name}
          color={author.accentColor}
          picture={author.avatar}
          className="compact:size-7 compact:text-xs col-start-1 size-10"
        />
      )}
      <div className="col-start-2 min-w-0">
        {!continues && (
          <p className="flex items-baseline gap-2">
            <button
              type="button"
              className="truncate font-semibold hover:underline"
              title={`@${author.username}`}
              onClick={() => {
                openProfile(author.id);
              }}
            >
              {author.name}
            </button>
            <time
              dateTime={createdAt}
              title={full.format(new Date(createdAt))}
              className="text-muted shrink-0 text-xs"
            >
              {clock.format(new Date(createdAt))}
            </time>
            {message.pinned && <Pin size={12} className="text-muted" aria-label="Pinned" />}
          </p>
        )}
        {editing ? (
          <EditBox
            message={message}
            onDone={() => {
              onEdit(null);
            }}
          />
        ) : (
          <Body>
            <RichText
              content={content}
              mentions={message.mentions}
              mentionsEveryone={message.mentionsEveryone}
            />
            {editedAt && (
              <span className="text-muted ml-1.5 text-xs" title={full.format(new Date(editedAt))}>
                edited
              </span>
            )}
          </Body>
        )}
        <Attachments files={message.attachments} />
        <LinkPreviews previews={message.linkPreviews} />
        {message.reactions.length > 0 && (
          <ul aria-label="Reactions" className="mt-1.5 mb-1 flex flex-wrap gap-1.5">
            {message.reactions.map(({ emoji, count, mine }) => (
              <li key={emoji}>
                <button
                  type="button"
                  aria-pressed={mine}
                  aria-label={`${emoji} ${count}`}
                  disabled={!mine && !rights.write}
                  onClick={() => {
                    reaction.mutate({ emoji, on: !mine });
                  }}
                  className="bg-raised enabled:hover:border-muted aria-pressed:border-violet aria-pressed:bg-violet/20 flex h-7 items-center gap-1.5 rounded-full border border-transparent px-2.5 tabular-nums"
                >
                  <span aria-hidden>{emoji}</span>
                  <span aria-hidden className="text-xs font-semibold">
                    {count}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {reaction.error && (
          <p role="alert" className="text-flare text-xs">
            {reaction.error.message}
          </p>
        )}
      </div>
      {!editing && (
        <Actions
          message={message}
          own={author.id === selfId}
          rights={rights}
          onEdit={onEdit}
          onReact={(emoji) => {
            reaction.mutate({ emoji, on: true });
          }}
        />
      )}
    </li>
  );
});

/** Shared with messages that are still on their way. */
export function Body({ children }: { children: ReactNode }) {
  return (
    <div className="compact:text-sm text-[15px] leading-normal break-words whitespace-pre-wrap select-text">
      {children}
    </div>
  );
}

/** The result comes back over the live connection, like everybody else's. */
function useReaction(messageId: string) {
  return useMutation({
    mutationFn: ({ emoji, on }: { emoji: string; on: boolean }) =>
      api({
        method: on ? 'PUT' : 'DELETE',
        path: `/messages/${messageId}/reactions/${encodeURIComponent(emoji)}`,
      }),
  });
}

interface ActionsProps {
  message: Message;
  own: boolean;
  rights: Rights;
  onEdit: (messageId: string) => void;
  onReact: (emoji: string) => void;
}

function Actions({ message, own, rights, onEdit, onReact }: ActionsProps) {
  const { id, placeId, serverId, author, pinned } = message;
  const [error, setError] = useState<string | null>(null);
  const pin = useMutation({
    mutationFn: () => api({ method: pinned ? 'DELETE' : 'PUT', path: `/messages/${id}/pin` }),
    onMutate: () => {
      setError(null);
    },
    onError: ({ message: reason }) => {
      setError(reason);
    },
  });
  return (
    <div className="bg-raised border-line absolute -top-4 right-5 z-10 flex items-center rounded-lg border opacity-0 shadow-lg group-focus-within:opacity-100 group-hover:opacity-100 has-data-[state=open]:opacity-100">
      {error && (
        <span role="alert" className="text-flare px-2 text-xs">
          {error}
        </span>
      )}
      {rights.write && (
        <>
          <EmojiPicker onPick={onReact}>
            <IconButton label="React" Icon={SmilePlus} />
          </EmojiPicker>
          <IconButton
            label="Reply"
            Icon={CornerUpLeft}
            onClick={() => {
              changeDraft(placeId, () => ({ replyTo: message }));
            }}
          />
        </>
      )}
      {own && rights.write && (
        <IconButton
          label="Edit"
          Icon={Pencil}
          onClick={() => {
            onEdit(id);
          }}
        />
      )}
      {rights.pin && (
        <IconButton
          label={pinned ? 'Unpin' : 'Pin'}
          Icon={pinned ? PinOff : Pin}
          onClick={() => {
            pin.mutate();
          }}
        />
      )}
      {!own && (
        <Report
          target={{ type: 'MESSAGE', id, inServer: serverId !== null }}
          title={`Report the message of ${author.name}`}
          trigger={<IconButton label="Report" Icon={Flag} />}
        />
      )}
      {(own || rights.manage) && (
        <Confirm
          trigger={<IconButton label="Delete" Icon={Trash2} className="hover:text-flare" />}
          title="Delete this message?"
          description="It disappears for everybody, together with its files."
          action="Delete"
          onConfirm={() => api({ method: 'DELETE', path: `/messages/${id}` })}
        />
      )}
    </div>
  );
}

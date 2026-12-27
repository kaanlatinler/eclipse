import { useState } from 'react';
import {
  editMessageSchema,
  MAX_MESSAGE_LENGTH,
  type Message,
  messageSchema,
} from '@eclipse/shared';
import { useMutation } from '@tanstack/react-query';
import { Button } from '../components/button.js';
import { api } from '../lib/api.js';
import { changeTimeline } from './queries.js';
import { update } from './timeline.js';

export function EditBox({ message, onDone }: { message: Message; onDone: () => void }) {
  const [text, setText] = useState(message.content);
  const save = useMutation({
    mutationFn: (content: string) =>
      api({
        method: 'PATCH',
        path: `/messages/${message.id}`,
        schema: messageSchema,
        body: { content },
      }),
    onSuccess: (edited) => {
      changeTimeline(message.channelId, (timeline) => update(timeline, edited));
      onDone();
    },
  });
  const empty = text.trim() === '' && message.attachments.length === 0;
  const submit = () => {
    const { data, error } = editMessageSchema.safeParse({ content: text });
    if (error || empty || save.isPending) return;
    if (data.content === message.content) onDone();
    else save.mutate(data.content);
  };
  return (
    <div className="my-1">
      <textarea
        aria-label="Edit message"
        autoFocus
        value={text}
        maxLength={MAX_MESSAGE_LENGTH}
        onFocus={({ target }) => {
          target.setSelectionRange(target.value.length, target.value.length);
        }}
        onChange={({ target }) => {
          setText(target.value);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Escape') onDone();
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            submit();
          }
        }}
        className="bg-raised border-line focus-visible:border-violet field-sizing-content max-h-80 w-full resize-none rounded-lg border px-3 py-2 text-[15px] select-text focus-visible:outline-none"
      />
      {save.error && (
        <p role="alert" className="text-flare text-xs">
          {save.error.message}
        </p>
      )}
      <div className="mt-1.5 flex gap-2">
        <Button onClick={submit} disabled={empty || save.isPending}>
          Save
        </Button>
        <Button variant="quiet" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

import { useState } from 'react';
import { MAX_GROUP_MEMBERS, type Person } from '@eclipse/shared';
import { MessageSquarePlus } from 'lucide-react';
import { z } from 'zod';
import { Dialog } from '../components/dialog.js';
import { Field } from '../components/field.js';
import { Form } from '../components/form.js';
import { IconButton } from '../components/icon-button.js';
import { useForm } from '../lib/use-form.js';
import { PeoplePicker } from './people-picker.js';
import { openConversation } from './profile.js';

const conversationForm = z.object({ name: z.string().default('') });

export function NewConversation({ selfId }: { selfId: string }) {
  return (
    <Dialog
      trigger={<IconButton label="New message" Icon={MessageSquarePlus} className="size-7" />}
      title="New message"
    >
      {(close) => <Choose selfId={selfId} onDone={close} />}
    </Dialog>
  );
}

function Choose({ selfId, onDone }: { selfId: string; onDone: () => void }) {
  const [chosen, setChosen] = useState<Person[]>([]);
  const [first] = chosen;
  const isGroup = chosen.length > 1;
  const form = useForm(conversationForm, async ({ name }) => {
    if (!first) return;
    await openConversation(
      isGroup
        ? { type: 'GROUP', name: name.trim() || null, userIds: chosen.map(({ id }) => id) }
        : { type: 'DIRECT', userId: first.id },
    );
    onDone();
  });
  return (
    <Form
      form={{ ...form, pending: form.pending || !first || chosen.length >= MAX_GROUP_MEMBERS }}
      submit={isGroup ? 'Start group' : 'Start conversation'}
    >
      <PeoplePicker without={[selfId]} chosen={chosen} onChange={setChosen} />
      {chosen.length >= MAX_GROUP_MEMBERS && (
        <p role="alert">A group can have {MAX_GROUP_MEMBERS} people, together with you.</p>
      )}
      {isGroup && (
        <Field
          label="Name of the group"
          name="name"
          autoComplete="off"
          maxLength={80}
          hint="Without one, the names of its people are shown."
          error={form.errors['name']}
        />
      )}
    </Form>
  );
}

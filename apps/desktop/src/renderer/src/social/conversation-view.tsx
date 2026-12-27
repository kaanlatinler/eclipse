import { useState } from 'react';
import {
  type Conversation,
  conversationSchema,
  MAX_GROUP_MEMBERS,
  type Person,
  type SelfUser,
} from '@eclipse/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  MessageCircle,
  Phone,
  SlidersHorizontal,
  UserRound,
  UsersRound,
  Video,
} from 'lucide-react';
import { z } from 'zod';
import { PRESENCE_LABELS } from '../components/avatar.js';
import { Button } from '../components/button.js';
import { Confirm } from '../components/confirm.js';
import { Dialog } from '../components/dialog.js';
import { Field } from '../components/field.js';
import { Form } from '../components/form.js';
import { IconButton } from '../components/icon-button.js';
import { Loadable } from '../components/loadable.js';
import { api } from '../lib/api.js';
import { cn } from '../lib/cn.js';
import { go } from '../lib/navigation.js';
import { useForm } from '../lib/use-form.js';
import { PlaceView } from '../messages/place-view.js';
import { callsQuery } from '../voice/queries.js';
import { Stage } from '../voice/stage.js';
import { join, useVoice } from '../voice/voice.js';
import { NotifyAbout } from './notify-about.js';
import { PeoplePicker } from './people-picker.js';
import { PersonRow } from './person-row.js';
import { openProfile } from './profile.js';
import {
  changePeople,
  conversationsQuery,
  keepConversation,
  othersIn,
  titleOf,
} from './queries.js';

export function ConversationView({
  conversationId,
  self,
}: {
  conversationId: string;
  self: SelfUser;
}) {
  // Read again on arrival: nobody is told when somebody else stops taking their messages.
  const conversations = useQuery({ ...conversationsQuery, staleTime: 0 });
  return (
    <Loadable query={conversations} what="the conversation">
      {(list) => {
        const conversation = list.find(({ id }) => id === conversationId);
        return conversation ? (
          <Loaded conversation={conversation} self={self} />
        ) : (
          <div className="p-12">
            <h2 className="text-2xl font-semibold tracking-tight">You’re not in this group</h2>
            <p className="text-muted mt-2 text-base">
              You left or were removed. Pick another conversation on the left.
            </p>
          </div>
        );
      }}
    </Loadable>
  );
}

function Loaded({ conversation, self }: { conversation: Conversation; self: SelfUser }) {
  const { id, type, members, canWrite } = conversation;
  const title = titleOf(conversation, self.id);
  const [other] = othersIn(conversation, self.id);
  const isGroup = type === 'GROUP';
  const call = useQuery(callsQuery).data?.find(({ conversationId }) => conversationId === id);
  const inside = useVoice(({ place }) => place?.id === id);
  const place = { id, serverId: null, name: title };
  return (
    <PlaceView
      place={{
        id,
        name: title,
        description: isGroup
          ? `${members.length} people`
          : other &&
            [PRESENCE_LABELS[other.presence], other.customStatus].filter(Boolean).join(', '),
        Icon: isGroup ? UsersRound : MessageCircle,
        iconLabel: isGroup ? 'Group' : 'Conversation',
        rights: { write: canWrite, attach: canWrite, pin: canWrite, manage: false },
        beginning: isGroup
          ? `This is where ${title} begins.`
          : `This is where your conversation with ${title} begins.`,
        readOnly: `You can’t write to ${title} at the moment.`,
        search: { name: title, path: `/conversations/${id}/search` },
        people: members,
      }}
      self={self}
      arriveAt={null}
      {...((call ?? inside) && {
        stage: (
          <section
            aria-label="Call"
            className={cn('border-line flex shrink-0 flex-col border-b', inside && 'h-3/5')}
          >
            <Stage place={place} members={call?.members ?? []} self={self} />
          </section>
        ),
      })}
    >
      {!call && !inside && canWrite && members.length > 1 && (
        <>
          <IconButton
            label="Start a call"
            Icon={Phone}
            onClick={() => {
              join(place);
            }}
          />
          <IconButton
            label="Start a video call"
            Icon={Video}
            onClick={() => {
              join(place, { camera: true });
            }}
          />
        </>
      )}
      {isGroup ? (
        <Dialog
          trigger={<IconButton label="Group settings" Icon={SlidersHorizontal} />}
          title={title}
        >
          <GroupSettings conversation={conversation} selfId={self.id} />
        </Dialog>
      ) : (
        <>
          {other && (
            <IconButton
              label="Profile"
              Icon={UserRound}
              onClick={() => {
                openProfile(other.id);
              }}
            />
          )}
          <Dialog
            trigger={<IconButton label="Conversation settings" Icon={SlidersHorizontal} />}
            title={`Conversation with ${title}`}
          >
            <NotifyAbout kind="CONVERSATION" targetId={id} />
          </Dialog>
        </>
      )}
    </PlaceView>
  );
}

const nameForm = z.object({ name: z.string().transform((name) => name.trim() || null) });

function GroupSettings({ conversation, selfId }: { conversation: Conversation; selfId: string }) {
  const { id, members, ownerId, name } = conversation;
  const isOwner = ownerId === selfId;
  const path = `/conversations/${id}`;
  const remove = useMutation({
    mutationFn: (userId: string) => changePeople('DELETE', `${path}/members/${userId}`),
  });
  const rename = useForm(nameForm, async (body) => {
    keepConversation(await api({ method: 'PATCH', path, body, schema: conversationSchema }));
  });
  return (
    <div className="space-y-6">
      <NotifyAbout kind="CONVERSATION" targetId={id} />
      <Form form={rename} submit="Save name">
        <Field
          label="Name of the group"
          name="name"
          autoComplete="off"
          maxLength={80}
          defaultValue={name ?? ''}
          error={rename.errors['name']}
        />
      </Form>
      <section>
        <h3 className="mb-1 font-medium">People</h3>
        {remove.error && (
          <p role="alert" className="text-flare">
            {remove.error.message}
          </p>
        )}
        <ul aria-label="People" className="px-3">
          {members.map((person) => (
            <PersonRow
              key={person.id}
              person={person}
              {...(person.id === ownerId && { note: 'Owner of the group' })}
            >
              {isOwner && person.id !== selfId && (
                <Button
                  variant="quiet"
                  aria-label={`Remove ${person.name}`}
                  disabled={remove.isPending}
                  onClick={() => {
                    remove.mutate(person.id);
                  }}
                >
                  Remove
                </Button>
              )}
            </PersonRow>
          ))}
        </ul>
      </section>
      <div className="border-line flex gap-3 border-t pt-5">
        {isOwner && members.length < MAX_GROUP_MEMBERS && (
          <Dialog trigger={<Button variant="quiet">Add people</Button>} title="Add people">
            {(close) => <AddPeople conversation={conversation} onDone={close} />}
          </Dialog>
        )}
        <Confirm
          trigger={<Button variant="danger">Leave group</Button>}
          title="Leave this group?"
          description={
            members.length === 1
              ? 'Nobody else is in it, so it is deleted with everything in it.'
              : 'You lose what was written in it, and need somebody to add you again.'
          }
          action="Leave group"
          onConfirm={async () => {
            await changePeople('DELETE', `${path}/members/${selfId}`);
            go({ to: 'friends' });
          }}
        />
      </div>
    </div>
  );
}

function AddPeople({ conversation, onDone }: { conversation: Conversation; onDone: () => void }) {
  const [chosen, setChosen] = useState<Person[]>([]);
  const { id, members } = conversation;
  const full = members.length + chosen.length > MAX_GROUP_MEMBERS;
  const form = useForm(z.object({}), async () => {
    for (const person of chosen) {
      await changePeople('PUT', `/conversations/${id}/members/${person.id}`);
    }
    onDone();
  });
  return (
    <Form
      form={{ ...form, pending: form.pending || chosen.length === 0 || full }}
      submit="Add to group"
    >
      <PeoplePicker without={members.map((one) => one.id)} chosen={chosen} onChange={setChosen} />
      <p className="text-muted">They see everything that was written so far.</p>
      {full && <p role="alert">A group can have {MAX_GROUP_MEMBERS} people.</p>}
    </Form>
  );
}

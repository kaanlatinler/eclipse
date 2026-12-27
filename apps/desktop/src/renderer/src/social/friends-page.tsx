import { createFriendRequestSchema, type FriendRequest } from '@eclipse/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '../components/button.js';
import { Field } from '../components/field.js';
import { Form } from '../components/form.js';
import { Loadable } from '../components/loadable.js';
import { useForm } from '../lib/use-form.js';
import { PersonRow } from './person-row.js';
import { openConversation } from './profile.js';
import { changePeople, friendsQuery } from './queries.js';

export function FriendsPage() {
  const friends = useQuery(friendsQuery);
  const act = useMutation({ mutationFn: (work: () => Promise<unknown>) => work() });
  const run = (work: () => Promise<unknown>) => () => {
    act.mutate(work);
  };
  return (
    <div className="mx-auto max-w-170 px-8 py-10">
      <h2 className="mb-6 text-2xl font-semibold tracking-tight">Friends</h2>
      <AddFriend />
      {act.error && (
        <p role="alert" className="text-flare mt-4">
          {act.error.message}
        </p>
      )}
      <Loadable query={friends} what="your friends">
        {({ friends: people, requests, blocked }) => (
          <>
            {requests.length > 0 && (
              <Group title="Requests">
                {requests.map((request) => (
                  <Request key={request.id} request={request} disabled={act.isPending} run={run} />
                ))}
              </Group>
            )}
            <Group title="Your friends">
              {people.length === 0 && (
                <li className="text-muted">
                  Nobody yet. Ask somebody by username, or open their profile from a message.
                </li>
              )}
              {people.map((person) => (
                <PersonRow key={person.id} person={person}>
                  <Button
                    variant="quiet"
                    aria-label={`Message ${person.name}`}
                    disabled={act.isPending}
                    onClick={run(() => openConversation({ type: 'DIRECT', userId: person.id }))}
                  >
                    Message
                  </Button>
                </PersonRow>
              ))}
            </Group>
            {blocked.length > 0 && (
              <Group title="Blocked">
                {blocked.map((person) => (
                  <PersonRow key={person.id} person={person}>
                    <Button
                      variant="quiet"
                      aria-label={`Unblock ${person.name}`}
                      disabled={act.isPending}
                      onClick={run(() => changePeople('DELETE', `/blocks/${person.id}`))}
                    >
                      Unblock
                    </Button>
                  </PersonRow>
                ))}
              </Group>
            )}
          </>
        )}
      </Loadable>
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-9">
      <h3 className="mb-2 text-base font-semibold">{title}</h3>
      <ul aria-label={title} className="space-y-1">
        {children}
      </ul>
    </section>
  );
}

function AddFriend() {
  const [asked, setAsked] = useState<{ name: string; version: number } | null>(null);
  const form = useForm(createFriendRequestSchema, async (body) => {
    setAsked(null);
    await changePeople('POST', '/friend-requests', body);
    setAsked({ name: 'username' in body ? body.username : '', version: Date.now() });
  });
  return (
    <Form form={form} submit="Send request">
      <Field
        // A new key empties the field.
        key={asked?.version}
        label="Add a friend by username"
        name="username"
        autoComplete="off"
        maxLength={33}
        error={form.errors['username']}
      />
      {asked && <p role="status">Your request to @{asked.name} is on its way.</p>}
    </Form>
  );
}

function Request({
  request: { id, person, incoming },
  disabled,
  run,
}: {
  request: FriendRequest;
  disabled: boolean;
  run: (work: () => Promise<unknown>) => () => void;
}) {
  const path = `/friend-requests/${id}`;
  const dismiss = run(() => changePeople('DELETE', path));
  return (
    <PersonRow person={person} note={incoming ? 'Wants to be friends' : 'Waiting for an answer'}>
      {incoming ? (
        <>
          <Button
            aria-label={`Accept ${person.name}`}
            disabled={disabled}
            onClick={run(() => changePeople('POST', `${path}/accept`))}
          >
            Accept
          </Button>
          <Button
            variant="quiet"
            aria-label={`Decline ${person.name}`}
            disabled={disabled}
            onClick={dismiss}
          >
            Decline
          </Button>
        </>
      ) : (
        <Button
          variant="quiet"
          aria-label={`Withdraw request to ${person.name}`}
          disabled={disabled}
          onClick={dismiss}
        >
          Withdraw
        </Button>
      )}
    </PersonRow>
  );
}

import {
  type Conversation,
  conversationSchema,
  type createConversationSchema,
  type User,
} from '@eclipse/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { z } from 'zod';
import { create } from 'zustand';
import { Avatar, PRESENCE_LABELS } from '../components/avatar.js';
import { Button } from '../components/button.js';
import { Confirm } from '../components/confirm.js';
import { OpenDialog } from '../components/dialog.js';
import { Loadable } from '../components/loadable.js';
import { api } from '../lib/api.js';
import { go } from '../lib/navigation.js';
import { Report } from '../moderation/report.js';
import { changePeople, keepConversation, userQuery } from './queries.js';

const useProfile = create<{ userId: string | null }>(() => ({ userId: null }));

export function openProfile(userId: string): void {
  useProfile.setState({ userId });
}
export function closeProfile(): void {
  useProfile.setState({ userId: null });
}

export async function openConversation(
  body: z.input<typeof createConversationSchema>,
): Promise<Conversation> {
  const conversation = await api({
    method: 'POST',
    path: '/conversations',
    schema: conversationSchema,
    body,
  });
  keepConversation(conversation);
  go({ to: 'conversation', id: conversation.id });
  return conversation;
}

/** Whoever was opened last, from wherever their name was. */
export function ProfileDialog() {
  const { userId } = useProfile();
  return userId ? <Profile key={userId} userId={userId} /> : null;
}

function Profile({ userId }: { userId: string }) {
  const user = useQuery(userQuery(userId));
  return (
    <OpenDialog title={user.data?.name ?? 'Profile'} onClose={closeProfile}>
      <Loadable query={user} what="the profile">
        {(data) => <Details user={data} />}
      </Loadable>
    </OpenDialog>
  );
}

function Details({ user }: { user: User }) {
  const { username, name, accentColor, avatar, presence, customStatus, bio } = user;
  return (
    <>
      <div className="flex items-center gap-4">
        <Avatar
          name={name}
          color={accentColor}
          picture={avatar}
          presence={presence}
          className="size-16 text-xl"
        />
        <div className="min-w-0">
          <p className="truncate select-text">@{username}</p>
          <p className="text-muted">{PRESENCE_LABELS[presence]}</p>
        </div>
      </div>
      {customStatus && <p className="mt-4 break-words select-text">{customStatus}</p>}
      {bio && <p className="text-muted mt-3 break-words whitespace-pre-wrap select-text">{bio}</p>}
      {user.relation !== 'SELF' && <Actions user={user} />}
    </>
  );
}

function Actions({ user }: { user: User }) {
  const { id, name, relation, requestId, canRequest, canMessage } = user;
  const act = useMutation({ mutationFn: (work: () => Promise<unknown>) => work() });
  const button = (label: string, work: () => Promise<unknown>, quiet = true) => (
    <Button
      variant={quiet ? 'quiet' : 'primary'}
      disabled={act.isPending}
      onClick={() => {
        act.mutate(work);
      }}
    >
      {label}
    </Button>
  );
  const request = `/friend-requests/${requestId ?? ''}`;
  return (
    <div className="border-line mt-6 border-t pt-5">
      <div className="flex flex-wrap gap-2.5">
        {canMessage &&
          button(
            'Message',
            async () => {
              await openConversation({ type: 'DIRECT', userId: id });
              closeProfile();
            },
            false,
          )}
        {relation === 'NONE' &&
          canRequest &&
          button('Add friend', () => changePeople('POST', '/friend-requests', { userId: id }))}
        {relation === 'REQUESTED' &&
          button('Withdraw request', () => changePeople('DELETE', request))}
        {relation === 'WAITING' && (
          <>
            {button('Accept request', () => changePeople('POST', `${request}/accept`))}
            {button('Decline', () => changePeople('DELETE', request))}
          </>
        )}
        {relation === 'FRIEND' && (
          <Confirm
            trigger={<Button variant="quiet">Remove friend</Button>}
            title={`Remove ${name}?`}
            description="You’re no longer friends. They aren’t told."
            action="Remove friend"
            onConfirm={() => changePeople('DELETE', `/friends/${id}`)}
          />
        )}
        {relation === 'BLOCKED' ? (
          button('Unblock', () => changePeople('DELETE', `/blocks/${id}`))
        ) : (
          <Confirm
            trigger={<Button variant="danger">Block</Button>}
            title={`Block ${name}?`}
            description="You can no longer write to each other directly, become friends or invite each other. In servers and groups that you share, what they write is folded away and never notifies you. They aren’t told."
            action="Block"
            onConfirm={() => changePeople('PUT', `/blocks/${id}`)}
          />
        )}
        <Report
          target={{ type: 'USER', id }}
          title={`Report ${name}`}
          trigger={<Button variant="quiet">Report</Button>}
        />
      </div>
      {act.error && (
        <p role="alert" className="text-flare mt-3">
          {act.error.message}
        </p>
      )}
    </div>
  );
}

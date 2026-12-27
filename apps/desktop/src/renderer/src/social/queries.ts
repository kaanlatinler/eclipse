import {
  type Contact,
  type Conversation,
  conversationListSchema,
  type conversationSchema,
  friendsSchema,
  levelFor,
  notificationPageSchema,
  type NotificationSetting,
  notificationSettingListSchema,
  type Person,
  personListSchema,
  type Presence,
  settingsSchema,
  userSchema,
} from '@eclipse/shared';
import { infiniteQueryOptions, queryOptions, useQuery } from '@tanstack/react-query';
import type { z } from 'zod';
import { api } from '../lib/api.js';
import { changeLive, readLive } from '../lib/live-data.js';
import { queryClient } from '../lib/query-client.js';

export const friendsQuery = queryOptions({
  queryKey: ['friends'],
  queryFn: ({ signal, queryKey }) =>
    readLive(queryKey, () =>
      api({ method: 'GET', path: '/friends', schema: friendsSchema, signal }),
    ),
  staleTime: Infinity,
});

export const conversationsQuery = queryOptions({
  queryKey: ['conversations'],
  queryFn: ({ signal, queryKey }) =>
    readLive(
      queryKey,
      async () =>
        (
          await api({
            method: 'GET',
            path: '/conversations',
            schema: conversationListSchema,
            signal,
          })
        ).conversations,
    ),
  staleTime: Infinity,
});

export const userQuery = (userId: string) =>
  queryOptions({
    queryKey: ['user', userId],
    queryFn: ({ signal, queryKey }) =>
      readLive(queryKey, () =>
        api({ method: 'GET', path: `/users/${userId}`, schema: userSchema, signal }),
      ),
    staleTime: 0,
  });

export const peopleQuery = (q: string) =>
  queryOptions({
    queryKey: ['people', q],
    queryFn: async ({ signal }) => {
      const path = `/users/search?q=${encodeURIComponent(q)}`;
      return (await api({ method: 'GET', path, schema: personListSchema, signal })).people;
    },
  });

export const settingsQuery = queryOptions({
  queryKey: ['settings'],
  queryFn: ({ signal }) =>
    api({ method: 'GET', path: '/users/me/settings', schema: settingsSchema, signal }),
  staleTime: Infinity,
});

export const notificationsQuery = infiniteQueryOptions({
  queryKey: ['notifications'],
  initialPageParam: null as string | null,
  queryFn: ({ pageParam, signal }) => {
    const path = `/notifications${pageParam ? `?before=${pageParam}` : ''}`;
    return api({ method: 'GET', path, schema: notificationPageSchema, signal });
  },
  getNextPageParam: ({ nextCursor }) => nextCursor,
  staleTime: Infinity,
});

export const levelsQuery = queryOptions({
  queryKey: ['notification-settings'],
  queryFn: async ({ signal }) =>
    (
      await api({
        method: 'GET',
        path: '/notification-settings',
        schema: notificationSettingListSchema,
        signal,
      })
    ).settings,
  staleTime: Infinity,
});

const NO_LEVELS: NotificationSetting[] = [];

/** Whether somebody wants to hear nothing about a place. */
export function useMuted(): (place: { serverId: string | null; placeId: string }) => boolean {
  const { data: levels = NO_LEVELS } = useQuery(levelsQuery);
  return (place) => levelFor(levels, place) === 'NONE';
}

export const isBlocked = (userId: string): boolean =>
  queryClient.getQueryData(friendsQuery.queryKey)?.blocked.some(({ id }) => id === userId) ?? false;

export function useBlocked(): ReadonlySet<string> {
  const { data } = useQuery({ ...friendsQuery, select: blockedIds });
  return data ?? NOBODY;
}
const NOBODY: ReadonlySet<string> = new Set();
const blockedIds = ({ blocked }: z.infer<typeof friendsSchema>): ReadonlySet<string> =>
  new Set(blocked.map(({ id }) => id));

/** Changes something about people, then reads what may look different now. */
export async function changePeople(
  method: 'POST' | 'PUT' | 'DELETE',
  path: string,
  body?: object,
): Promise<void> {
  try {
    await api({ method, path, body });
  } finally {
    await refreshPeople();
  }
}

export async function refreshPeople(): Promise<void> {
  await Promise.all(
    ['friends', 'user', 'people', 'conversations'].map((key) =>
      queryClient.invalidateQueries({ queryKey: [key] }),
    ),
  );
}

let refreshing: ReturnType<typeof setTimeout> | undefined;
/** Once for a series of events. */
export function refreshPeopleSoon(): void {
  clearTimeout(refreshing);
  refreshing = setTimeout(() => void refreshPeople(), 200);
}
export function forgetRefresh(): void {
  clearTimeout(refreshing);
}

export function setPresence(userId: string, presence: Presence): void {
  const change = <Entry extends Contact>(contact: Entry): Entry =>
    contact.id === userId ? { ...contact, presence } : contact;
  changeLive<z.output<typeof friendsSchema>>(friendsQuery.queryKey, (current) => ({
    ...current,
    friends: current.friends.map(change),
  }));
  changeLive<Conversation[]>(conversationsQuery.queryKey, (current) =>
    current.map((entry) => ({ ...entry, members: entry.members.map(change) })),
  );
  changeLive<z.output<typeof userSchema>>(userQuery(userId).queryKey, change);
}

/** Puts a conversation with a new message on top. */
export function moveUp(conversationId: string, at: string): void {
  const { queryKey } = conversationsQuery;
  const known = queryClient.getQueryData(queryKey);
  changeLive<Conversation[]>(queryKey, (current) => {
    const entry = current.find(({ id }) => id === conversationId);
    if (!entry) return current;
    return [{ ...entry, lastMessageAt: at }, ...current.filter((other) => other !== entry)];
  });
  if (!known?.some(({ id }) => id === conversationId)) {
    void queryClient.invalidateQueries({ queryKey });
  }
}

/** Adds a conversation the person just opened or changed. */
export function keepConversation(conversation: z.output<typeof conversationSchema>): void {
  const { queryKey } = conversationsQuery;
  if (!queryClient.getQueryData(queryKey)) queryClient.setQueryData(queryKey, []);
  changeLive<Conversation[]>(queryKey, (current) =>
    current.some(({ id }) => id === conversation.id)
      ? current.map((entry) => (entry.id === conversation.id ? conversation : entry))
      : [conversation, ...current],
  );
}

export const othersIn = ({ members }: Conversation, selfId: string): Contact[] =>
  members.filter(({ id }) => id !== selfId);

export function titleOf(conversation: Conversation, selfId: string): string {
  if (conversation.name) return conversation.name;
  const others: Person[] = othersIn(conversation, selfId);
  return others.length > 0 ? others.map(({ name }) => name).join(', ') : 'Only you';
}

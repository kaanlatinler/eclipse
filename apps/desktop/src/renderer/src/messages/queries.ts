import {
  type ChannelUnread,
  fileUrlSchema,
  type Message,
  messageListSchema,
  messagePageSchema,
  searchResultSchema,
  unreadSchema,
} from '@eclipse/shared';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { api } from '../lib/api.js';
import { queryClient } from '../lib/query-client.js';
import { append, isAfter, prepend, refresh, type Timeline } from './timeline.js';

const PAGE = 50;

function fetchPage(channelId: string, position: Record<string, string>, signal?: AbortSignal) {
  const query = new URLSearchParams({ limit: String(PAGE), ...position });
  const path = `/channels/${channelId}/messages?${query.toString()}`;
  return api({ method: 'GET', path, schema: messagePageSchema, ...(signal && { signal }) });
}

/** The live connection keeps every loaded timeline up to date, so it never goes stale. */
export const timelineQuery = (channelId: string) => {
  const queryKey = ['messages', channelId];
  return queryOptions({
    queryKey,
    queryFn: async ({ signal }): Promise<Timeline> => {
      const known = new Set(readTimeline(channelId)?.items.map(({ id }) => id));
      const page = await fetchPage(channelId, {}, signal);
      return refresh(readTimeline(channelId), known, page);
    },
    staleTime: Infinity,
  });
};

const readTimeline = (channelId: string) =>
  queryClient.getQueryData<Timeline>(['messages', channelId]);

/** Changes a timeline if it is loaded. */
export function changeTimeline(channelId: string, change: (timeline: Timeline) => Timeline): void {
  queryClient.setQueryData<Timeline>(
    timelineQuery(channelId).queryKey,
    (current) => current && change(current),
  );
}

const loading = new Set<string>();

/** Loads the next page in one direction, unless that is already happening. */
export async function loadMore(channelId: string, direction: 'older' | 'newer'): Promise<void> {
  const cursor = readTimeline(channelId)?.[direction];
  const key = `${direction} ${channelId}`;
  if (!cursor || loading.has(key)) return;
  loading.add(key);
  try {
    const page = await fetchPage(channelId, {
      [direction === 'older' ? 'before' : 'after']: cursor,
    });
    changeTimeline(channelId, (current) => {
      // Somebody may have jumped elsewhere meanwhile.
      if (current[direction] !== cursor) return current;
      return direction === 'older' ? prepend(current, page) : append(current, page);
    });
  } finally {
    loading.delete(key);
  }
}

/** Shows the part of the history around a message. */
export async function showAround(channelId: string, messageId: string): Promise<void> {
  if (readTimeline(channelId)?.items.some(({ id }) => id === messageId)) return;
  const { queryKey } = timelineQuery(channelId);
  await queryClient.cancelQueries({ queryKey });
  queryClient.setQueryData(queryKey, await fetchPage(channelId, { around: messageId }));
}

export async function showLatest(channelId: string): Promise<void> {
  const { queryKey } = timelineQuery(channelId);
  await queryClient.cancelQueries({ queryKey });
  queryClient.setQueryData(queryKey, await fetchPage(channelId, {}));
}

export const pinsQuery = (channelId: string) =>
  queryOptions({
    queryKey: ['pins', channelId],
    queryFn: async ({ signal }) => {
      const path = `/channels/${channelId}/pins`;
      return (await api({ method: 'GET', path, schema: messageListSchema, signal })).messages;
    },
    staleTime: 0,
  });

export const searchQuery = (serverId: string, q: string) =>
  infiniteQueryOptions({
    queryKey: ['search', serverId, q],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => {
      const query = new URLSearchParams({ q, ...(pageParam && { before: pageParam }) });
      const path = `/servers/${serverId}/search?${query.toString()}`;
      return api({ method: 'GET', path, schema: searchResultSchema, signal });
    },
    getNextPageParam: ({ nextCursor }) => nextCursor,
    gcTime: 0,
  });

/** Signed URLs last ten minutes. A picture that is already on screen does not need a new one. */
export const fileUrlQuery = (fileId: string) =>
  queryOptions({
    queryKey: ['file', fileId],
    queryFn: async ({ signal }) =>
      (await api({ method: 'GET', path: `/files/${fileId}/url`, schema: fileUrlSchema, signal }))
        .url,
    staleTime: 9 * 60_000,
    gcTime: 9 * 60_000,
  });

// What is unread

export const unreadQuery = queryOptions({
  queryKey: ['unread'],
  queryFn: async ({ signal }) =>
    (await api({ method: 'GET', path: '/unread', schema: unreadSchema, signal })).channels,
  staleTime: Infinity,
});

export const unreadIn = (channelId: string): ChannelUnread | undefined =>
  queryClient.getQueryData(unreadQuery.queryKey)?.find((entry) => entry.channelId === channelId);

export function addUnread(message: Omit<Message, 'reactions'>, selfId: string): void {
  const { serverId, channelId, id } = message;
  const meant = message.mentionsEveryone || message.mentions.some((person) => person.id === selfId);
  queryClient.setQueryData(unreadQuery.queryKey, (current) => {
    if (!current) return current;
    const entry = current.find((other) => other.channelId === channelId) ?? {
      serverId,
      channelId,
      unread: true,
      mentions: 0,
      // The earliest position within the same millisecond.
      readUpTo: `${id.slice(0, 13)}-7000-8000-000000000000`,
    };
    const next = { ...entry, mentions: Math.min(100, entry.mentions + (meant ? 1 : 0)) };
    return [...current.filter((other) => other.channelId !== channelId), next];
  });
}

const reported = new Map<string, string>();
const reports = new Map<string, ReturnType<typeof setTimeout>>();

/** Clears the mark at once, and tells the server a moment later about the last of a series. */
export function markRead(channelId: string, messageId: string): void {
  queryClient.setQueryData(unreadQuery.queryKey, (current) =>
    current?.some((entry) => entry.channelId === channelId)
      ? current.filter((entry) => entry.channelId !== channelId)
      : current,
  );
  const last = reported.get(channelId);
  if (last && !isAfter(messageId, last)) return;
  reported.set(channelId, messageId);
  clearTimeout(reports.get(channelId));
  reports.set(
    channelId,
    setTimeout(() => {
      reports.delete(channelId);
      api({ method: 'PUT', path: `/channels/${channelId}/read`, body: { messageId } }).catch(
        (error: unknown) => {
          // It stays unread on other devices until the next message is read here.
          reported.delete(channelId);
          console.warn('Could not save what was read:', error);
        },
      );
    }, 500),
  );
}

export function forgetReading(): void {
  for (const timer of reports.values()) clearTimeout(timer);
  reports.clear();
  reported.clear();
}

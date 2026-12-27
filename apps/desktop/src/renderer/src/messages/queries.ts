import {
  type UnreadPlace,
  fileUrlSchema,
  type Message,
  messageListSchema,
  messagePageSchema,
  searchResultSchema,
  unreadSchema,
} from '@eclipse/shared';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { api } from '../lib/api.js';
import { changeLive, readLive } from '../lib/live-data.js';
import { queryClient } from '../lib/query-client.js';
import { append, isAfter, prepend, refresh, type Timeline } from './timeline.js';

const PAGE = 50;

function fetchPage(placeId: string, position: Record<string, string>, signal?: AbortSignal) {
  const query = new URLSearchParams({ limit: String(PAGE), ...position });
  const path = `/places/${placeId}/messages?${query.toString()}`;
  return api({ method: 'GET', path, schema: messagePageSchema, ...(signal && { signal }) });
}

/** The live connection keeps every loaded timeline up to date, so it never goes stale. */
export const timelineQuery = (placeId: string) => {
  const queryKey = ['messages', placeId];
  return queryOptions({
    queryKey,
    queryFn: async ({ signal }): Promise<Timeline> => {
      const known = new Set(readTimeline(placeId)?.items.map(({ id }) => id));
      const page = await readLive(queryKey, () => fetchPage(placeId, {}, signal));
      return refresh(readTimeline(placeId), known, page);
    },
    staleTime: Infinity,
  });
};

const readTimeline = (placeId: string) => queryClient.getQueryData<Timeline>(['messages', placeId]);

/** Changes a timeline if it is loaded or loading. */
export function changeTimeline(
  placeId: string,
  change: (timeline: Timeline) => Timeline,
  again?: (timeline: Timeline) => Timeline,
): void {
  changeLive(timelineQuery(placeId).queryKey, change, again);
}

const loading = new Set<string>();

/** Loads the next page in one direction, unless that is already happening. */
export async function loadMore(placeId: string, direction: 'older' | 'newer'): Promise<void> {
  const cursor = readTimeline(placeId)?.[direction];
  const key = `${direction} ${placeId}`;
  if (!cursor || loading.has(key)) return;
  loading.add(key);
  try {
    const page = await fetchPage(placeId, {
      [direction === 'older' ? 'before' : 'after']: cursor,
    });
    changeTimeline(placeId, (current) => {
      // Somebody may have jumped elsewhere meanwhile.
      if (current[direction] !== cursor) return current;
      return direction === 'older' ? prepend(current, page) : append(current, page);
    });
  } finally {
    loading.delete(key);
  }
}

/** Shows the part of the history around a message. */
export async function showAround(placeId: string, messageId: string): Promise<void> {
  if (readTimeline(placeId)?.items.some(({ id }) => id === messageId)) return;
  const { queryKey } = timelineQuery(placeId);
  await queryClient.cancelQueries({ queryKey });
  queryClient.setQueryData(queryKey, await fetchPage(placeId, { around: messageId }));
}

export async function showLatest(placeId: string): Promise<void> {
  const { queryKey } = timelineQuery(placeId);
  await queryClient.cancelQueries({ queryKey });
  queryClient.setQueryData(queryKey, await readLive(queryKey, () => fetchPage(placeId, {})));
}

export const pinsQuery = (placeId: string) =>
  queryOptions({
    queryKey: ['pins', placeId],
    queryFn: async ({ signal }) => {
      const path = `/places/${placeId}/pins`;
      return (await api({ method: 'GET', path, schema: messageListSchema, signal })).messages;
    },
    staleTime: 0,
  });

export const searchQuery = (scope: string, q: string) =>
  infiniteQueryOptions({
    queryKey: ['search', scope, q],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => {
      const query = new URLSearchParams({ q, ...(pageParam && { before: pageParam }) });
      const path = `${scope}?${query.toString()}`;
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
  queryFn: async ({ signal, queryKey }): Promise<UnreadPlace[]> => {
    const places = await readLive(
      queryKey,
      async () =>
        (await api({ method: 'GET', path: '/unread', schema: unreadSchema, signal })).places,
    );
    // The server does not know yet what was read here in this moment.
    const isUntold = ({ placeId }: UnreadPlace) => untold.has(placeId);
    const known = queryClient.getQueryData<UnreadPlace[]>(queryKey)?.filter(isUntold) ?? [];
    return [...places.filter((place) => !isUntold(place)), ...known];
  },
  staleTime: Infinity,
});

export const unreadIn = (placeId: string): UnreadPlace | undefined =>
  queryClient.getQueryData(unreadQuery.queryKey)?.find((entry) => entry.placeId === placeId);

export function addUnread(message: Omit<Message, 'reactions'>, selfId: string): void {
  const { serverId, placeId, id } = message;
  const meant =
    serverId === null ||
    message.mentionsEveryone ||
    message.mentions.some((person) => person.id === selfId);
  const add = (current: UnreadPlace[]): UnreadPlace[] => {
    const entry = current.find((other) => other.placeId === placeId) ?? {
      serverId,
      placeId,
      mentions: 0,
      // The earliest position within the same millisecond.
      readUpTo: `${id.slice(0, 13)}-7000-8000-000000000000`,
    };
    const next = { ...entry, mentions: Math.min(100, entry.mentions + (meant ? 1 : 0)) };
    return [...current.filter((other) => other.placeId !== placeId), next];
  };
  // An answer that has the place has counted the message too.
  changeLive(unreadQuery.queryKey, add, (current) =>
    current.some((other) => other.placeId === placeId) ? current : add(current),
  );
}

const reported = new Map<string, string>();
const reports = new Map<string, ReturnType<typeof setTimeout>>();
/** Places with something that was read here and is not saved yet, with the message. */
const untold = new Map<string, string>();

/** Clears the mark at once, and tells the server a moment later about the last of a series. */
export function markRead(placeId: string, messageId: string): void {
  changeLive<UnreadPlace[]>(unreadQuery.queryKey, (current) =>
    current.some((entry) => entry.placeId === placeId)
      ? current.filter((entry) => entry.placeId !== placeId)
      : current,
  );
  const last = reported.get(placeId);
  if (last && !isAfter(messageId, last)) return;
  reported.set(placeId, messageId);
  untold.set(placeId, messageId);
  clearTimeout(reports.get(placeId));
  reports.set(
    placeId,
    setTimeout(() => {
      reports.delete(placeId);
      api({ method: 'PUT', path: `/places/${placeId}/read`, body: { messageId } })
        .catch((error: unknown) => {
          // It stays unread on other devices until the next message is read here.
          reported.delete(placeId);
          console.warn('Could not save what was read:', error);
        })
        .finally(() => {
          if (untold.get(placeId) === messageId) untold.delete(placeId);
        });
    }, 500),
  );
}

export function forgetReading(): void {
  for (const timer of reports.values()) clearTimeout(timer);
  reports.clear();
  reported.clear();
  untold.clear();
}

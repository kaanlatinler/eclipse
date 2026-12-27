import type { Message, MessagePage, ServerEventData } from '@eclipse/shared';

/**
 * A stretch of the history of a channel or conversation without gaps, oldest first. `older` and `newer` are null
 * where it reaches the end. Only a timeline that reaches the newest message takes new ones.
 */
export type Timeline = MessagePage;
type SharedMessage = ServerEventData<'message:created'>;

/** More would make scrolling and typing slow. The other end is loaded again when it is needed. */
const MOST_ITEMS = 300;

/** IDs begin with their time, so comparing them compares age. */
export const isAfter = (a: string, b: string) => a > b;

export function insert(timeline: Timeline, message: SharedMessage): Timeline {
  if (timeline.items.some(({ id }) => id === message.id)) return update(timeline, message);
  if (timeline.newer !== null) return timeline;
  const at = timeline.items.findLastIndex(({ id }) => isAfter(message.id, id)) + 1;
  // Older than everything here: it will come with the next page.
  if (at === 0 && timeline.older !== null) return timeline;
  const items = timeline.items.toSpliced(at, 0, { ...message, reactions: [] });
  if (items.length <= MOST_ITEMS) return { ...timeline, items };
  const recent = items.slice(-MOST_ITEMS / 2);
  return { ...timeline, items: recent, older: recent[0]?.id ?? null };
}

/** Events carry no reactions, so those stay as they are. Quotes of the message follow it. */
export function update(timeline: Timeline, message: SharedMessage): Timeline {
  return {
    ...timeline,
    items: timeline.items.map((item): Message => {
      if (item.id === message.id) return { ...message, reactions: item.reactions };
      if (item.replyTo?.id !== message.id) return item;
      return { ...item, replyTo: { ...item.replyTo, content: message.content.slice(0, 200) } };
    }),
  };
}

export function remove(timeline: Timeline, messageId: string): Timeline {
  return {
    ...timeline,
    items: timeline.items
      .filter(({ id }) => id !== messageId)
      .map((item) =>
        item.replyTo?.id === messageId
          ? { ...item, replyTo: { id: messageId, author: null, content: '' } }
          : item,
      ),
  };
}

export function react(
  timeline: Timeline,
  { messageId, emoji }: { messageId: string; emoji: string },
  change: 1 | -1,
  mine: boolean,
): Timeline {
  const apply = (reactions: Message['reactions']): Message['reactions'] => {
    const found = reactions.find((entry) => entry.emoji === emoji);
    if (!found) return change === 1 ? [...reactions, { emoji, count: 1, mine }] : reactions;
    return reactions
      .map((entry) =>
        entry === found
          ? { emoji, count: entry.count + change, mine: mine ? change === 1 : entry.mine }
          : entry,
      )
      .filter(({ count }) => count > 0);
  };
  return {
    ...timeline,
    items: timeline.items.map((item) =>
      item.id === messageId ? { ...item, reactions: apply(item.reactions) } : item,
    ),
  };
}

/**
 * Brings a timeline up to date with the newest page, after a time without a connection.
 * `known` are the messages that were there when the page was asked for. Whatever came in since
 * then is newer than the page.
 */
export function refresh(
  current: Timeline | undefined,
  known: ReadonlySet<string>,
  page: MessagePage,
): Timeline {
  if (!current) return page;
  // Somebody is reading old messages. Those did not change place.
  if (current.newer !== null) return current;
  const [first] = page.items;
  const since = current.items.filter(
    ({ id }) => !known.has(id) && !page.items.some((item) => item.id === id),
  );
  const items = [...page.items, ...since];
  if (!first || page.older === null) return { ...page, items };
  const before = current.items.filter(({ id }) => isAfter(first.id, id));
  const joined = before.length > 0 && current.items.some(({ id }) => !isAfter(first.id, id));
  return joined
    ? { items: [...before, ...items], older: current.older, newer: null }
    : { ...page, items };
}

export function prepend(timeline: Timeline, page: MessagePage): Timeline {
  const [first] = timeline.items;
  const items = page.items.filter(({ id }) => !first || isAfter(first.id, id));
  const all = [...items, ...timeline.items];
  const kept = all.slice(0, MOST_ITEMS);
  const newer = kept.length < all.length ? (kept.at(-1)?.id ?? null) : timeline.newer;
  return { items: kept, older: page.older, newer };
}

export function append(timeline: Timeline, page: MessagePage): Timeline {
  const last = timeline.items.at(-1);
  const items = page.items.filter(({ id }) => !last || isAfter(id, last.id));
  const all = [...timeline.items, ...items];
  const kept = all.slice(-MOST_ITEMS);
  const older = kept.length < all.length ? (kept[0]?.id ?? null) : timeline.older;
  return { items: kept, older, newer: page.newer };
}

import { expect, test } from '@playwright/test';
import type { Message } from '@eclipse/shared';
import {
  append,
  insert,
  prepend,
  react,
  refresh,
  remove,
  type Timeline,
  update,
} from '../src/renderer/src/messages/timeline.js';

// Pure functions, tested without the app.

const id = (n: number) => `${String(n).padStart(8, '0')}-0000-7000-8000-000000000000`;
const message = (n: number, changes: Partial<Message> = {}): Message => ({
  id: id(n),
  serverId: id(0),
  placeId: id(0),
  clientNonce: id(n),
  author: { id: id(9), username: 'a', name: 'A', accentColor: null, avatar: null },
  content: `${n}`,
  createdAt: '2026-12-27T00:00:00.000Z',
  editedAt: null,
  pinned: false,
  replyTo: null,
  mentionsEveryone: false,
  mentions: [],
  attachments: [],
  linkPreviews: [],
  reactions: [],
  ...changes,
});
const line = (from: number, to: number, ends: Partial<Timeline> = {}): Timeline => ({
  items: Array.from({ length: to - from + 1 }, (_, i) => message(from + i)),
  older: null,
  newer: null,
  ...ends,
});
const seen = ({ items }: Timeline) => items.map(({ content }) => content).join('');
const known = (timeline: Timeline) => new Set(timeline.items.map((item) => item.id));

test('puts messages in order, once, and only where the end is', () => {
  expect(seen(insert(insert(line(1, 2), message(5)), message(4)))).toBe('1245');
  expect(seen(insert(line(1, 2), message(2)))).toBe('12');
  expect(seen(insert(line(1, 2, { newer: id(2) }), message(5)))).toBe('12');
  expect(seen(insert(line(3, 4, { older: id(3) }), message(1)))).toBe('34');
  expect(seen(insert(line(3, 4), message(1)))).toBe('134');
});

test('keeps reactions when an event without them arrives', () => {
  const liked = react(line(1, 2), { messageId: id(1), emoji: '👍' }, 1, true);
  const edited = update(liked, message(1, { content: 'new' }));
  expect(edited.items[0]).toMatchObject({
    content: 'new',
    reactions: [{ emoji: '👍', count: 1, mine: true }],
  });
  const both = react(edited, { messageId: id(1), emoji: '👍' }, 1, false);
  expect(both.items[0]?.reactions).toEqual([{ emoji: '👍', count: 2, mine: true }]);
  const gone = react(
    react(both, { messageId: id(1), emoji: '👍' }, -1, true),
    { messageId: id(1), emoji: '👍' },
    -1,
    false,
  );
  expect(gone.items[0]?.reactions).toEqual([]);
});

test('empties quotes of a deleted message', () => {
  const quote = { id: id(1), author: message(1).author, content: '1' };
  const timeline = insert(line(1, 1), message(2));
  const quoted = { ...timeline, items: timeline.items.map((m) => ({ ...m, replyTo: quote })) };
  expect(remove(quoted, id(1)).items).toMatchObject([{ replyTo: { author: null, content: '' } }]);
});

test('catches up without leaving a gap or bringing back what was deleted', () => {
  const page = line(4, 6, { older: id(4) });
  // Overlaps: what was loaded before stays, and message 5 was deleted meanwhile.
  const before = line(1, 5, { older: id(1) });
  const without5 = { ...page, items: page.items.filter((m) => m.content !== '5') };
  expect(refresh(before, known(before), without5)).toMatchObject({ older: id(1), newer: null });
  expect(seen(refresh(before, known(before), without5))).toBe('12346');
  // Does not overlap: older messages would hide a gap, so they are loaded again on demand.
  const longAgo = line(1, 2);
  expect(refresh(longAgo, known(longAgo), page)).toEqual(page);
  // Arrived while the page was on its way.
  const during = insert(before, message(7));
  expect(seen(refresh(during, known(before), page))).toBe('1234567');
  // Somebody who reads old messages is not pulled away.
  const old = line(1, 2, { newer: id(2) });
  expect(refresh(old, known(old), page)).toBe(old);
});

test('joins pages without repeating anything', () => {
  const middle = line(4, 5, { older: id(4), newer: id(5) });
  expect(prepend(middle, line(2, 4, { older: id(2) }))).toMatchObject({ older: id(2) });
  expect(seen(prepend(middle, line(2, 4)))).toBe('2345');
  expect(append(middle, line(5, 7))).toMatchObject({ newer: null });
  expect(seen(append(middle, line(5, 7)))).toBe('4567');
});

test('forgets the far end, and knows where to load it again', () => {
  const count = ({ items }: Timeline) => items.length;
  const long = line(301, 600, { older: id(301) });
  const back = prepend(long, line(251, 300, { older: id(251) }));
  expect(back).toMatchObject({ older: id(251), newer: id(550) });
  expect([count(back), back.items[0]?.id, back.items.at(-1)?.id]).toEqual([300, id(251), id(550)]);
  // What is written meanwhile does not leave a gap.
  expect(insert(back, message(601))).toBe(back);
  const forth = append(back, line(551, 600));
  expect(forth).toMatchObject({ older: id(301), newer: null });
  expect(count(forth)).toBe(300);
  const live = insert(forth, message(601));
  expect(live.items.at(-1)?.id).toBe(id(601));
  expect(live.older).toBe(live.items[0]?.id);
});

import { levelFor, type Notification, type ServerEventData } from '@eclipse/shared';
import { type Destination, go } from '../lib/navigation.js';
import { queryClient } from '../lib/query-client.js';
import { describe, follow } from './notifications-page.js';
import { friendsQuery, isBlocked, levelsQuery, settingsQuery } from './queries.js';

const POINTS_TO_MESSAGE = new Set<Notification['type']>(['MENTION', 'REPLY']);

/** What a click on a notification does, by the ID it was shown under. */
const clicks = new Map<string, () => void>();
const MOST_CLICKS = 50;

window.eclipse.onNotificationClick((id) => {
  clicks.get(id)?.();
  clicks.delete(id);
});

export function forgetNotifications(): void {
  clicks.clear();
}

/** Only while the window is not in use: otherwise the badges say it. */
export function show(title: string, text: string | null, onClick: () => void): void {
  const settings = queryClient.getQueryData(settingsQuery.queryKey);
  if (!settings?.desktopNotifications || settings.chosenPresence === 'DND') return;
  if (document.hasFocus()) return;
  const id = crypto.randomUUID();
  clicks.set(id, onClick);
  const [oldest] = clicks.keys();
  if (clicks.size > MOST_CLICKS && oldest) clicks.delete(oldest);
  const body = settings.notificationPreviews ? (text ?? '') : '';
  window.eclipse
    .showNotification({
      id,
      title: title.slice(0, 100),
      body: body.slice(0, 200),
      silent: !settings.notificationSounds,
    })
    .catch((error: unknown) => {
      console.error('A notification was not shown:', error);
    });
}

export function notifyOfMessage(message: ServerEventData<'message:created'>, selfId: string): void {
  const { author, serverId, placeId, content } = message;
  const levels = queryClient.getQueryData(levelsQuery.queryKey);
  // Not before it is known what the person wants.
  if (!levels || !queryClient.getQueryData(friendsQuery.queryKey) || isBlocked(author.id)) return;
  const level = levelFor(levels, message);
  if (level === 'NONE') return;
  let at: Destination = { to: 'conversation', id: placeId };
  if (serverId) {
    const personal =
      message.replyTo?.author?.id === selfId || message.mentions.some(({ id }) => id === selfId);
    // Those come as a notification of their own.
    if (personal || (level === 'MENTIONS' && !message.mentionsEveryone)) return;
    at = { to: 'server', id: serverId, channelId: placeId };
  }
  const destination = at;
  show(`${author.name} wrote`, content || 'A file', () => {
    go(destination);
  });
}

export function notifyOf(notification: Notification): void {
  const { actor } = notification;
  const title = `${actor ? `${actor.name} ` : ''}${describe(notification)}`;
  const text = POINTS_TO_MESSAGE.has(notification.type)
    ? (notification.message?.excerpt ?? null)
    : null;
  show(title, text, () => {
    follow(notification).catch((error: unknown) => {
      console.warn('The message of a notification could not be opened:', error);
      go({ to: 'notifications' });
    });
  });
}

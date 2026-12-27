import { BrowserWindow, Notification, type WebContents } from 'electron';
import { type DesktopNotification, NOTIFICATION_CLICKED } from '../shared/ipc.js';

/** Without a reference here, the click of a notification could get lost. */
const open = new Set<Notification>();
const MOST_OPEN = 20;

/** Some Linux desktops read the text as markup. Without this sign there is none. */
const plain = (text: string) => (process.platform === 'linux' ? text.replaceAll('<', '‹') : text);

/** When the session ends: the next person at this computer should not read them. */
export function closeNotifications(): void {
  for (const notification of open) notification.close();
  open.clear();
}

export function showNotification(
  { id, title, body, silent }: DesktopNotification,
  sender: WebContents,
): void {
  if (!Notification.isSupported()) return;
  const notification = new Notification({ title: plain(title), body: plain(body), silent });
  open.add(notification);
  const [oldest] = open;
  if (open.size > MOST_OPEN && oldest) {
    open.delete(oldest);
    oldest.close();
  }
  notification.on('close', () => open.delete(notification));
  notification.on('click', () => {
    open.delete(notification);
    if (sender.isDestroyed()) return;
    const window = BrowserWindow.fromWebContents(sender);
    // It may be hidden in the tray.
    if (window?.isMinimized()) window.restore();
    window?.show();
    window?.focus();
    sender.send(NOTIFICATION_CLICKED, id);
  });
  notification.show();
}

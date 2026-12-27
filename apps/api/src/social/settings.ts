import type { Settings } from '@eclipse/shared';
import type { UserSettings } from '../generated/prisma/client.js';

/** The same as the defaults in the database. A row exists once somebody changed something. */
const DEFAULTS: Omit<Settings, 'onboarded'> = {
  density: 'COMFORTABLE',
  chosenPresence: 'ONLINE',
  friendRequestsFrom: 'EVERYONE',
  directMessagesFrom: 'SHARED_SERVERS',
  presenceVisibleTo: 'SHARED_SERVERS',
  profileVisibleTo: 'EVERYONE',
  desktopNotifications: true,
  notificationPreviews: true,
  notificationSounds: true,
};

export function settingsOf(row: UserSettings | null): Settings {
  const values = Object.keys(DEFAULTS).map((key) => [key, (row ?? DEFAULTS)[key as 'density']]);
  return {
    ...(Object.fromEntries(values) as typeof DEFAULTS),
    onboarded: !!row?.onboardingCompletedAt,
  };
}

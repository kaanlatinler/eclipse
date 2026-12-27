import { invitationCodeSchema } from '@eclipse/shared';
import { z } from 'zod';

/** How Eclipse behaves on this computer. Kept here, not in the account. */
const MODIFIER = '(?:CommandOrControl|Control|Command|Alt|Shift|Super)';
/** Any other key would be lost to every other program, and could tell what somebody types. */
export const globalShortcutSchema = z
  .string()
  .max(60)
  .regex(
    new RegExp(
      `^(?:(?:${MODIFIER}\\+)*F(?:[1-9]|1[0-9]|2[0-4])|(?!(?:Shift\\+)+.$)(?:${MODIFIER}\\+)+[A-Z0-9])$`,
    ),
  );

export const desktopSettingsSchema = z.strictObject({
  /** Closing the window leaves Eclipse running, so calls and notifications go on. */
  keepRunning: z.boolean(),
  /** Mutes and unmutes from any program. Null for none. Written the way Electron names keys. */
  muteShortcut: globalShortcutSchema.nullable(),
});
export type StoredDesktopSettings = z.output<typeof desktopSettingsSchema>;

export interface DesktopSettings extends StoredDesktopSettings {
  /** Null where the system cannot do it, such as for a copy that is not installed. */
  startAtLogin: boolean | null;
}

export const changeDesktopSettingsSchema = desktopSettingsSchema
  .extend({ startAtLogin: z.boolean() })
  .partial();
export type ChangeDesktopSettings = z.output<typeof changeDesktopSettingsSchema>;

export const LINK_PROTOCOL = 'eclipse';

/** The invitation that a link names, or null for everything else. */
export function invitationIn(link: string): string | null {
  if (!URL.canParse(link)) return null;
  const { protocol, host, pathname, search, hash } = new URL(link);
  if (protocol !== `${LINK_PROTOCOL}:` || host !== 'invite' || search || hash) return null;
  return invitationCodeSchema.safeParse(pathname.replace(/^\/|\/$/g, '')).data ?? null;
}

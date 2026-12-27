import { z } from 'zod';
import { idSchema } from './ids.js';
import { personSchema } from './people.js';

const placeSchema = z.object({ id: idSchema, name: z.string() });

export const notificationSchema = z.object({
  id: idSchema,
  type: z.enum([
    'MENTION',
    'REPLY',
    'FRIEND_REQUEST',
    'FRIEND_ACCEPTED',
    'SERVER_INVITATION',
    'MISSED_CALL',
    'MODERATION',
  ]),
  /** Null for moderation: nobody is told which moderator it was. */
  actor: personSchema.nullable(),
  server: placeSchema.nullable(),
  channel: placeSchema.nullable(),
  /** The beginning of the message, for mentions and replies. */
  message: z.object({ id: idSchema, excerpt: z.string() }).nullable(),
  /** For server invitations that can still be used. */
  invitationCode: z.string().nullable(),
  /** For missed calls. */
  conversationId: idSchema.nullable(),
  /** What a moderator did. Without a server it was somebody who runs Eclipse. */
  moderation: z.enum(['MEMBER_KICKED', 'MEMBER_BANNED', 'MESSAGE_REMOVED']).nullable(),
  read: z.boolean(),
  createdAt: z.iso.datetime(),
});
export type Notification = z.infer<typeof notificationSchema>;

/** Newest first. */
export const notificationPageSchema = z.object({
  items: z.array(notificationSchema),
  nextCursor: idSchema.nullable(),
  /** In total. Stops counting at 100. */
  unread: z.number(),
});
export const notificationQuerySchema = z.object({ before: idSchema.optional() });
/** Everything up to this one. */
export const readNotificationsSchema = z.object({ notificationId: idSchema });

/** What may interrupt somebody: every message, only what is meant for them, or nothing. */
export const notificationLevelSchema = z.enum(['ALL', 'MENTIONS', 'NONE']);
export type NotificationLevel = z.infer<typeof notificationLevelSchema>;

/** A choice for one server, channel or conversation. A channel's goes before its server's. */
export const notificationSettingSchema = z.object({
  kind: z.enum(['SERVER', 'CHANNEL', 'CONVERSATION']),
  targetId: idSchema,
  level: notificationLevelSchema,
});
export type NotificationSetting = z.infer<typeof notificationSettingSchema>;
export const notificationSettingListSchema = z.object({
  settings: z.array(notificationSettingSchema),
});
/** Null goes back to what applies without a choice. */
export const changeNotificationSettingSchema = notificationSettingSchema.extend({
  level: notificationLevelSchema.nullable(),
});

/** Without a choice, channels report what is meant for somebody, and conversations everything. */
export function levelFor(
  settings: readonly NotificationSetting[],
  place: { serverId: string | null; placeId: string },
): NotificationLevel {
  const own = settings.find(({ targetId }) => targetId === place.placeId);
  const server = settings.find(({ targetId }) => targetId === place.serverId);
  return (own ?? server)?.level ?? (place.serverId ? 'MENTIONS' : 'ALL');
}

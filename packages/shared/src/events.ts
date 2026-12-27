import { z } from 'zod';
import { idSchema } from './ids.js';
import { messageSchema } from './messages.js';
import { notificationSchema } from './notifications.js';
import { presenceSchema } from './social.js';
import { voiceChannelSchema } from './voice.js';

/** Socket.IO events. The server chooses who receives what. A client can never ask for a room. */

/** Without reactions: they look different to each person. */
const sharedMessageSchema = messageSchema.omit({ reactions: true });
const reactionChangeSchema = z.object({
  placeId: idSchema,
  messageId: idSchema,
  emoji: z.string(),
  userId: idSchema,
});

export const serverEvents = {
  /** Everything visible is subscribed. What was missed before this has to be fetched. */
  ready: z.object({}),
  /** Something in a server changed that the person can look at, or whether they can see it. */
  'server:changed': z.object({ serverId: idSchema }),
  'message:created': sharedMessageSchema,
  'message:updated': sharedMessageSchema,
  'message:deleted': z.object({ placeId: idSchema, messageId: idSchema }),
  'reaction:added': reactionChangeSchema,
  'reaction:removed': reactionChangeSchema,
  'typing:started': z.object({ placeId: idSchema, userId: idSchema, name: z.string() }),
  /** Read on another device. */
  'read:updated': z.object({ placeId: idSchema, messageId: idSchema }),
  /** Friends, requests or blocks of the receiver. */
  'friends:changed': z.object({}),
  /** A conversation of the receiver, its members, or whether they still are in it. */
  'conversation:changed': z.object({ conversationId: idSchema }),
  /** Who is in a voice channel now. */
  'voice:changed': voiceChannelSchema.extend({ serverId: idSchema }),
  /** A call in a conversation of the receiver began, changed or ended. */
  'call:changed': z.object({ conversationId: idSchema }),
  'presence:changed': z.object({ userId: idSchema, presence: presenceSchema }),
  'notification:created': notificationSchema,
  /** For whoever can act on them. `serverId` is null for the administrators of Eclipse. */
  'reports:changed': z.object({ serverId: idSchema.nullable() }),
  /** Read or changed on another device. */
  'notifications:changed': z.object({}),
  'settings:changed': z.object({}),
} as const;
export type ServerEvent = keyof typeof serverEvents;
export type ServerEventData<Event extends ServerEvent> = z.infer<(typeof serverEvents)[Event]>;

export const clientEvents = {
  /** A newer access token of the same session. Without one the server hangs up at expiry. */
  'session:refresh': z.object({ token: z.string().max(2048) }),
  /** Whether anybody is using this device. */
  'presence:idle': z.object({ idle: z.boolean() }),
} as const;
export type ClientEvent = keyof typeof clientEvents;

/** Every client event is answered with this. */
export const ackSchema = z.object({ ok: z.boolean() });

/** The reason a connection is refused. The client renews its token and tries again. */
export const SOCKET_UNAUTHENTICATED = 'UNAUTHENTICATED';
/** Too many connections, or something behind the server fails. The client waits longer. */
export const SOCKET_BUSY = 'BUSY';

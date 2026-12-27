import { z } from 'zod';
import { idSchema } from './ids.js';
import { personSchema } from './people.js';

/** Voice channels, and calls in conversations. The media itself goes through LiveKit. */

/** In one voice channel or call. Lower where the channel has its own limit. */
export const MAX_VOICE_MEMBERS = 99;
/** After this a call that nobody answered is a missed call. */
export const RING_MS = 45_000;

/** What somebody chose for themselves. Only shown to others: the client is what stops sending. */
export const voiceStateSchema = z.object({ muted: z.boolean(), deafened: z.boolean() });
export type VoiceState = z.infer<typeof voiceStateSchema>;

export const voiceMemberSchema = personSchema.extend({
  ...voiceStateSchema.shape,
  camera: z.boolean(),
  screen: z.boolean(),
});
export type VoiceMember = z.infer<typeof voiceMemberSchema>;

export const voiceChannelSchema = z.object({
  channelId: idSchema,
  members: z.array(voiceMemberSchema),
});
export type VoiceChannel = z.infer<typeof voiceChannelSchema>;
/** Only channels with somebody in them. */
export const voiceChannelListSchema = z.object({ channels: z.array(voiceChannelSchema) });

/** A way into one room, for one session. Good for one minute, and only for connecting. */
export const voiceTicketSchema = z.object({ url: z.string(), token: z.string() });
export type VoiceTicket = z.infer<typeof voiceTicketSchema>;

/** A call that has not ended, in a conversation of the caller. */
export const callSchema = z.object({
  id: idSchema,
  conversationId: idSchema,
  startedBy: personSchema,
  /** Until when it rings for the person asking. Null if it does not. */
  ringsUntil: z.iso.datetime().nullable(),
  members: z.array(voiceMemberSchema),
  createdAt: z.iso.datetime(),
});
export type Call = z.infer<typeof callSchema>;
export const callListSchema = z.object({ calls: z.array(callSchema) });

/** How LiveKit names somebody: a person can be signed in on several devices. */
export const voiceIdentity = (userId: string, sessionId: string): string =>
  `${userId}:${sessionId}`;
export function parseVoiceIdentity(identity: string): { userId: string; sessionId: string } | null {
  const [userId, sessionId, ...rest] = identity.split(':');
  const valid = idSchema.safeParse(userId).success && idSchema.safeParse(sessionId).success;
  return valid && userId && sessionId && rest.length === 0 ? { userId, sessionId } : null;
}

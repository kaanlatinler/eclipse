import { z } from 'zod';
import { idSchema } from './ids.js';
import { nameSchema, personSchema } from './people.js';

/** What others see. Invisible looks like offline. */
export const presenceSchema = z.enum(['ONLINE', 'IDLE', 'DND', 'OFFLINE']);
export type Presence = z.infer<typeof presenceSchema>;
/** What somebody chose for themselves. */
export const chosenPresenceSchema = z.enum(['ONLINE', 'IDLE', 'DND', 'INVISIBLE']);
export const audienceSchema = z.enum(['EVERYONE', 'SHARED_SERVERS', 'FRIENDS', 'NOBODY']);
export type Audience = z.infer<typeof audienceSchema>;

export const settingsSchema = z.object({
  density: z.enum(['COMFORTABLE', 'COMPACT']),
  /** Whether the person has been through the first steps. */
  onboarded: z.boolean(),
  chosenPresence: chosenPresenceSchema,
  friendRequestsFrom: audienceSchema,
  directMessagesFrom: audienceSchema,
  presenceVisibleTo: audienceSchema,
  profileVisibleTo: audienceSchema,
  desktopNotifications: z.boolean(),
  notificationPreviews: z.boolean(),
  notificationSounds: z.boolean(),
});
export type Settings = z.infer<typeof settingsSchema>;
export const updateSettingsSchema = settingsSchema.partial();

const contactSchema = personSchema.extend({
  presence: presenceSchema,
  customStatus: z.string().nullable(),
});
export type Contact = z.infer<typeof contactSchema>;

export const friendRequestSchema = z.object({
  id: idSchema,
  person: personSchema,
  /** Sent to the caller, not by them. */
  incoming: z.boolean(),
  createdAt: z.iso.datetime(),
});
export type FriendRequest = z.infer<typeof friendRequestSchema>;
export const friendsSchema = z.object({
  friends: z.array(contactSchema),
  requests: z.array(friendRequestSchema),
  blocked: z.array(personSchema),
});
export type Friends = z.infer<typeof friendsSchema>;

export const createFriendRequestSchema = z.union([
  z.object({ userId: idSchema }),
  z.object({
    username: z
      .string()
      .trim()
      .toLowerCase()
      .transform((name) => name.replace(/^@/, ''))
      .pipe(
        z
          .string()
          .min(1, 'Enter a username')
          .max(32, 'Usernames are shorter')
          .regex(/^\P{Cc}*$/u, 'Usernames have no such characters'),
      ),
  }),
]);

/** A person as somebody else sees them. What they keep private is empty. */
export const userSchema = contactSchema.extend({
  bio: z.string().nullable(),
  relation: z.enum(['SELF', 'NONE', 'FRIEND', 'REQUESTED', 'WAITING', 'BLOCKED']),
  /** The open friend request between the two. */
  requestId: idSchema.nullable(),
  canRequest: z.boolean(),
  canMessage: z.boolean(),
});
export type User = z.infer<typeof userSchema>;

export const userSearchSchema = z.object({
  q: z
    .string()
    .trim()
    .min(1)
    .max(48)
    .regex(/^\P{Cc}*$/u)
    .transform((q) => q.replace(/^@/, '')),
});
export const personListSchema = z.object({ people: z.array(personSchema) });

// Conversations

/** Including the one who made it. */
export const MAX_GROUP_MEMBERS = 10;

export const conversationSchema = z.object({
  id: idSchema,
  /** Two people, for good, or a group that people join and leave. */
  type: z.enum(['DIRECT', 'GROUP']),
  /** Only groups can have one. */
  name: z.string().nullable(),
  ownerId: idSchema.nullable(),
  /** Everybody in it, also the caller. */
  members: z.array(contactSchema),
  /** False if one of the two has blocked the other, or is gone. */
  canWrite: z.boolean(),
  lastMessageAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type Conversation = z.infer<typeof conversationSchema>;
export const conversationListSchema = z.object({ conversations: z.array(conversationSchema) });

export const createConversationSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('DIRECT'), userId: idSchema }),
  z.object({
    type: z.literal('GROUP'),
    name: nameSchema(80).nullable().default(null),
    userIds: z
      .array(idSchema)
      .min(1, 'Choose at least one person')
      .max(MAX_GROUP_MEMBERS - 1, `A group can have ${MAX_GROUP_MEMBERS} people`)
      .transform((ids) => [...new Set(ids)]),
  }),
]);
export const updateConversationSchema = z.object({ name: nameSchema(80).nullable() });

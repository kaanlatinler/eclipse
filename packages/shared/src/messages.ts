import { z } from 'zod';
import { attachmentSchema } from './files.js';
import { idSchema } from './ids.js';
import type { Permission } from './permissions.js';
import type { Channel } from './servers.js';

export const MAX_MESSAGE_LENGTH = 4000;
export const MAX_ATTACHMENTS = 10;

/** `@name` anywhere but inside a word or an address. Names are looked up in the server. */
export const MENTION = /(?<![\w.@/])@([a-z0-9_.]{2,32})/gi;

/** Announcement channels are for the staff to write and for everybody to read. */
export function canWrite(type: Channel['type'], permissions: ReadonlySet<Permission>): boolean {
  if (type === 'TEXT') return permissions.has('SEND_MESSAGES');
  return (
    type === 'ANNOUNCEMENT' &&
    permissions.has('SEND_MESSAGES') &&
    permissions.has('MANAGE_MESSAGES')
  );
}

const contentSchema = z
  .string()
  .max(MAX_MESSAGE_LENGTH, `Use at most ${MAX_MESSAGE_LENGTH} characters`)
  .transform((value) => value.replaceAll('\r\n', '\n').trim())
  .pipe(
    z.string().regex(/^(?:\P{Cc}|[\t\n])*$/u, 'This message has characters that cannot be shown'),
  );

export const createMessageSchema = z
  .object({
    /** Chosen by the client. Sending the same one again returns the first message. */
    clientNonce: idSchema,
    content: contentSchema.default(''),
    replyToId: idSchema.nullable().default(null),
    attachmentIds: z
      .array(idSchema)
      .max(MAX_ATTACHMENTS, `Attach at most ${MAX_ATTACHMENTS} files`)
      .transform((ids) => [...new Set(ids)])
      .default([]),
  })
  .refine(({ content, attachmentIds }) => content !== '' || attachmentIds.length > 0, {
    path: ['content'],
    error: 'Write something first',
  });
export const editMessageSchema = z.object({ content: contentSchema });

const personSchema = z.object({
  id: idSchema,
  username: z.string(),
  /** The nickname in this server if there is one, otherwise the display name. */
  name: z.string(),
  accentColor: z.string().nullable(),
});
export type MessagePerson = z.infer<typeof personSchema>;

export const linkPreviewSchema = z.object({
  url: z.string(),
  title: z.string().nullable(),
  description: z.string().nullable(),
  siteName: z.string().nullable(),
});
export type LinkPreview = z.infer<typeof linkPreviewSchema>;

export const reactionSchema = z.object({
  emoji: z.string(),
  count: z.number(),
  /** Whether the caller is among them. */
  mine: z.boolean(),
});

export const messageSchema = z.object({
  id: idSchema,
  serverId: idSchema,
  channelId: idSchema,
  clientNonce: idSchema,
  author: personSchema,
  content: z.string(),
  createdAt: z.iso.datetime(),
  editedAt: z.iso.datetime().nullable(),
  pinned: z.boolean(),
  /** `author` is null when the message answered has been deleted. */
  replyTo: z
    .object({ id: idSchema, author: personSchema.nullable(), content: z.string() })
    .nullable(),
  mentionsEveryone: z.boolean(),
  mentions: z.array(personSchema),
  attachments: z.array(attachmentSchema),
  linkPreviews: z.array(linkPreviewSchema),
  reactions: z.array(reactionSchema),
});
export type Message = z.infer<typeof messageSchema>;

/** Oldest first. A cursor is null when there is nothing further in that direction. */
export const messagePageSchema = z.object({
  items: z.array(messageSchema),
  older: idSchema.nullable(),
  newer: idSchema.nullable(),
});
export type MessagePage = z.infer<typeof messagePageSchema>;

export const messageQuerySchema = z
  .object({
    before: idSchema.optional(),
    after: idSchema.optional(),
    around: idSchema.optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .refine(({ before, after, around }) => [before, after, around].filter(Boolean).length <= 1, {
    error: 'Use only one of before, after and around',
  });

export const messageListSchema = z.object({ messages: z.array(messageSchema) });

export const searchQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .min(2, 'Type at least two characters')
    .max(200)
    .regex(/^\P{Cc}*$/u),
  channelId: idSchema.optional(),
  before: idSchema.optional(),
});
export const searchResultSchema = z.object({
  /** Newest first. */
  items: z.array(messageSchema),
  nextCursor: idSchema.nullable(),
});

/** One emoji, as people see it. Skin tones, flags and families count as one. */
export const emojiSchema = z
  .string()
  .max(32)
  // Not a literal: the `v` flag is newer than the compile target. Node 24 and Electron have it.
  .regex(new RegExp('^\\p{RGI_Emoji}$', 'v'), 'This is not an emoji');

export const readSchema = z.object({ messageId: idSchema });
export const channelUnreadSchema = z.object({
  serverId: idSchema,
  channelId: idSchema,
  unread: z.boolean(),
  /** Unread messages that mention the caller. Stops counting at 100. */
  mentions: z.number(),
  /** The messages up to this position are read. No message needs to have this ID. */
  readUpTo: idSchema,
});
export type ChannelUnread = z.infer<typeof channelUnreadSchema>;
export const unreadSchema = z.object({ channels: z.array(channelUnreadSchema) });

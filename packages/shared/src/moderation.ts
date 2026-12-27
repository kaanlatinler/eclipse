import { z } from 'zod';
import { attachmentSchema } from './files.js';
import { idSchema } from './ids.js';
import { personSchema } from './people.js';

const note = (max: number) =>
  z
    .string()
    .trim()
    .regex(/^(?:\P{Cc}|[\t\n\r])*$/u, 'This text has characters that cannot be shown')
    .max(max, `Use at most ${max} characters`);
/** Empty text means none. */
const optionalNote = (max: number) =>
  note(max)
    .transform((value) => value || null)
    .nullable()
    .default(null);
const cursorSchema = idSchema.optional();
const placeSchema = z.object({ id: idSchema, name: z.string() });

// Reports

export const reportTargetSchema = z.enum(['USER', 'MESSAGE', 'SERVER']);
export type ReportTarget = z.infer<typeof reportTargetSchema>;
export const reportReasonSchema = z.enum([
  'SPAM',
  'HARASSMENT',
  'HATE',
  'SEXUAL_CONTENT',
  'VIOLENCE',
  'SELF_HARM',
  'ILLEGAL',
  'OTHER',
]);
export type ReportReason = z.infer<typeof reportReasonSchema>;
export const reportStatusSchema = z.enum(['OPEN', 'RESOLVED', 'DISMISSED']);
export type ReportStatus = z.infer<typeof reportStatusSchema>;

export const createReportSchema = z.object({
  type: reportTargetSchema,
  targetId: idSchema,
  reason: reportReasonSchema,
  details: optionalNote(1000),
  /**
   * Who should look at it. The moderators of a server handle messages in it. Everything else, and
   * whatever those moderators should not decide, goes to the people who run Eclipse.
   */
  to: z.enum(['SERVER', 'PLATFORM']).default('PLATFORM'),
});

export const resolveReportSchema = z.object({
  /** Whether something was done, or nothing had to be. */
  status: z.enum(['RESOLVED', 'DISMISSED']),
  note: optionalNote(1000),
});

const reportSchema = z.object({
  id: idSchema,
  reason: reportReasonSchema,
  details: z.string().nullable(),
  /** The message, profile or server name as it was when it was reported. */
  snapshot: z.string().nullable(),
  status: reportStatusSchema,
  /** Who wrote it, or who was reported. */
  person: personSchema.nullable(),
  /** Null once it is deleted. */
  messageId: idSchema.nullable(),
  channel: placeSchema.nullable(),
  createdAt: z.iso.datetime(),
  resolvedAt: z.iso.datetime().nullable(),
  resolvedBy: z.string().nullable(),
  resolution: z.string().nullable(),
});

/** A reported message, for the moderators of its server. They are not told who reported it. */
export type ServerReport = z.infer<typeof reportSchema>;
export const serverReportPageSchema = z.object({
  items: z.array(reportSchema),
  nextCursor: idSchema.nullable(),
});
export const serverReportQuerySchema = z.object({
  open: z.stringbool().default(true),
  before: cursorSchema,
});

// Moderation log

export const moderationActionSchema = z.enum([
  'MEMBER_KICKED',
  'MEMBER_BANNED',
  'MEMBER_UNBANNED',
  'MEMBER_ROLES_CHANGED',
  'MEMBER_RENAMED',
  'MEMBER_LEFT',
  'MEMBER_DISCONNECTED',
  'MEMBER_SERVER_MUTED',
  'MESSAGE_REMOVED',
  'ROLE_CREATED',
  'ROLE_UPDATED',
  'ROLE_DELETED',
  'CHANNEL_CREATED',
  'CHANNEL_UPDATED',
  'CHANNEL_DELETED',
  'CHANNEL_PERMISSIONS_CHANGED',
  'INVITATION_CREATED',
  'INVITATION_REVOKED',
  'SERVER_UPDATED',
  'OWNERSHIP_TRANSFERRED',
  'REPORT_RESOLVED',
  'USER_SUSPENDED',
  'USER_REINSTATED',
  'SERVER_REMOVED',
]);
export type ModerationAction = z.infer<typeof moderationActionSchema>;

export const moderationEntrySchema = z.object({
  id: idSchema,
  action: moderationActionSchema,
  /** Null if the people who run Eclipse did it. */
  actor: personSchema.nullable(),
  target: personSchema.nullable(),
  channel: placeSchema.nullable(),
  reason: z.string().nullable(),
  /** The role, channel or nickname that it is about. */
  name: z.string().nullable(),
  /** Roles or permissions, where those changed. */
  before: z.array(z.string()).nullable(),
  after: z.array(z.string()).nullable(),
  createdAt: z.iso.datetime(),
});
export type ModerationEntry = z.infer<typeof moderationEntrySchema>;
export const moderationLogSchema = z.object({
  items: z.array(moderationEntrySchema),
  nextCursor: idSchema.nullable(),
});
export const moderationLogQuerySchema = z.object({
  /** Only what this person did or what was done to them. */
  userId: idSchema.optional(),
  before: cursorSchema,
});

// Platform administration

export const adminReportSchema = reportSchema.extend({
  type: reportTargetSchema,
  reporter: personSchema,
  server: placeSchema.nullable(),
  /** Of a message that is still there. */
  attachments: z.array(attachmentSchema),
});
export type AdminReport = z.infer<typeof adminReportSchema>;
export const adminReportPageSchema = z.object({
  items: z.array(adminReportSchema),
  nextCursor: idSchema.nullable(),
});
export const adminReportQuerySchema = z.object({
  open: z.stringbool().default(true),
  type: reportTargetSchema.optional(),
  /** Reports about this person or what they wrote. */
  userId: idSchema.optional(),
  before: cursorSchema,
});

const search = z
  .string()
  .trim()
  .max(80)
  .regex(/^\P{Cc}*$/u)
  .transform((q) => q.replace(/^@/, ''))
  .optional();

export const accountStatusSchema = z.enum(['ACTIVE', 'DEACTIVATED', 'SUSPENDED', 'DELETED']);
export type AccountStatus = z.infer<typeof accountStatusSchema>;
export const adminUserSchema = personSchema.extend({
  status: accountStatusSchema,
  admin: z.boolean(),
  openReports: z.number(),
  createdAt: z.iso.datetime(),
});
export type AdminUser = z.infer<typeof adminUserSchema>;
export const adminUserPageSchema = z.object({
  items: z.array(adminUserSchema),
  nextCursor: idSchema.nullable(),
});
export const adminUserQuerySchema = z.object({
  /** The beginning of a username or display name. */
  q: search,
  status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
  before: cursorSchema,
});
export const adminUserDetailSchema = adminUserSchema.extend({
  bio: z.string().nullable(),
  customStatus: z.string().nullable(),
  serversOwned: z.number(),
  serversJoined: z.number(),
  /** Suspensions and their ends, newest first. */
  history: z.array(moderationEntrySchema),
});
export type AdminUserDetail = z.infer<typeof adminUserDetailSchema>;

/** For what cannot be taken back, or shuts somebody out. */
export const adminActionSchema = z.object({
  reason: note(500).min(1, 'Say why'),
  currentPassword: z.string().min(1, 'Enter your password').max(128),
});

export const adminServerSchema = z.object({
  id: idSchema,
  name: z.string(),
  description: z.string().nullable(),
  icon: idSchema.nullable(),
  owner: personSchema,
  members: z.number(),
  openReports: z.number(),
  createdAt: z.iso.datetime(),
});
export type AdminServer = z.infer<typeof adminServerSchema>;
export const adminServerPageSchema = z.object({
  items: z.array(adminServerSchema),
  nextCursor: idSchema.nullable(),
});
export const adminServerQuerySchema = z.object({ q: search, before: cursorSchema });

export const auditEntrySchema = z.object({
  id: idSchema,
  event: z.string(),
  /** Who did it, or whose account it is about. */
  person: personSchema.nullable(),
  ipAddress: z.string().nullable(),
  details: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
  createdAt: z.iso.datetime(),
});
export type AuditEntry = z.infer<typeof auditEntrySchema>;
export const auditLogSchema = z.object({
  items: z.array(auditEntrySchema),
  nextCursor: idSchema.nullable(),
});
export const auditLogQuerySchema = z.object({
  userId: idSchema.optional(),
  /** Only what administrators did. */
  admin: z.stringbool().default(false),
  before: cursorSchema,
});

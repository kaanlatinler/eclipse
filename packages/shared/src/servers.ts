import { z } from 'zod';
import { channelPermissionSchema, permissionSchema } from './permissions.js';

/** One line of text. Control characters and invisible direction marks could disguise a name. */
const nameSchema = (max: number) =>
  z
    .string()
    .trim()
    .min(1, 'Enter a name')
    .max(max, `Use at most ${max} characters`)
    .regex(
      /^[^\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]*$/u,
      'This name has characters that cannot be shown',
    )
    .regex(/[^\p{Cf}\p{Z}\p{M}]/u, 'Enter a name');
/** Empty text means none. */
const textSchema = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use at most ${max} characters`)
    .transform((value) => value || null)
    .nullable();
export const colorSchema = z
  .string()
  .regex(/^#[0-9a-f]{6}$/i, 'Use a color like #9583f5')
  .toLowerCase();

const unique = <T>(values: T[]) => [...new Set(values)];

// Profile
export const updateProfileSchema = z.object({
  displayName: nameSchema(48).optional(),
  bio: textSchema(500).optional(),
  accentColor: colorSchema.nullable().optional(),
  customStatus: textSchema(128).optional(),
});

// Servers
export const createServerSchema = z.object({ name: nameSchema(80) });
export const updateServerSchema = z.object({
  name: nameSchema(80).optional(),
  description: textSchema(500).optional(),
});
export const transferServerSchema = z.object({
  userId: z.uuid(),
  currentPassword: z.string().min(1, 'Enter your password').max(128),
});

export const serverSummarySchema = z.object({ id: z.uuid(), name: z.string() });
export type ServerSummary = z.infer<typeof serverSummarySchema>;
export const serverListSchema = z.object({ servers: z.array(serverSummarySchema) });

// Roles
export const roleSchema = z.object({
  id: z.uuid(),
  kind: z.enum(['ADMINISTRATOR', 'MODERATOR', 'MEMBER', 'CUSTOM']),
  name: z.string(),
  color: z.string().nullable(),
  /** Higher outranks lower. The role that every member has is 0. */
  position: z.number(),
  permissions: z.array(permissionSchema),
});
export type Role = z.infer<typeof roleSchema>;
export const createRoleSchema = z.object({
  name: nameSchema(48),
  color: colorSchema.nullable().default(null),
  permissions: z.array(permissionSchema).max(64).transform(unique).default([]),
});
export const updateRoleSchema = z.object({
  name: nameSchema(48).optional(),
  color: colorSchema.nullable().optional(),
  permissions: z.array(permissionSchema).max(64).transform(unique).optional(),
});
/** Every role except the one all members have, highest first. */
export const roleOrderSchema = z.object({ roleIds: z.array(z.uuid()).max(200) });
export const memberRolesSchema = z.object({
  roleIds: z.array(z.uuid()).max(200).transform(unique),
});

// Channels
export const channelTypeSchema = z.enum(['CATEGORY', 'TEXT', 'ANNOUNCEMENT', 'VOICE']);
export const channelSchema = z.object({
  id: z.uuid(),
  type: channelTypeSchema,
  name: z.string(),
  description: z.string().nullable(),
  parentId: z.uuid().nullable(),
  userLimit: z.number().nullable(),
  /** What the caller may do in it. */
  permissions: z.array(channelPermissionSchema),
});
export type Channel = z.infer<typeof channelSchema>;
const userLimitSchema = z.number().int().min(1).max(99).nullable();
export const createChannelSchema = z
  .object({
    type: channelTypeSchema,
    name: nameSchema(80),
    description: textSchema(1000).default(null),
    parentId: z.uuid().nullable().default(null),
    userLimit: userLimitSchema.default(null),
  })
  .refine(({ type, parentId }) => type !== 'CATEGORY' || parentId === null, {
    path: ['parentId'],
    error: 'A category cannot be inside another',
  })
  .refine(({ type, userLimit }) => type === 'VOICE' || userLimit === null, {
    path: ['userLimit'],
    error: 'Only voice channels have a limit',
  });
export const updateChannelSchema = z.object({
  name: nameSchema(80).optional(),
  description: textSchema(1000).optional(),
  userLimit: userLimitSchema.optional(),
});
/** Every channel the caller can see, in the new order. */
export const channelOrderSchema = z.object({
  channels: z.array(z.object({ id: z.uuid(), parentId: z.uuid().nullable() })).max(500),
});

export const overrideSchema = z.object({
  roleId: z.uuid().nullable(),
  userId: z.uuid().nullable(),
  permission: channelPermissionSchema,
  effect: z.enum(['ALLOW', 'DENY']),
});
export type ChannelOverride = z.infer<typeof overrideSchema>;
export const overridesSchema = z
  .object({ overrides: z.array(overrideSchema).max(1000) })
  .refine(
    ({ overrides }) =>
      overrides.every(({ roleId, userId }) => (roleId === null) !== (userId === null)),
    { path: ['overrides'], error: 'Each entry needs either a role or a member' },
  )
  .refine(
    ({ overrides }) =>
      new Set(overrides.map((o) => `${o.roleId ?? o.userId ?? ''} ${o.permission}`)).size ===
      overrides.length,
    { path: ['overrides'], error: 'A permission can be set once per role or member' },
  );

export const serverSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  ownerId: z.uuid(),
  /** What the caller may do in the server as a whole. */
  permissions: z.array(permissionSchema),
  /** Position of the caller's highest role. */
  rank: z.number(),
  /** Highest first. */
  roles: z.array(roleSchema),
  /** Only those the caller can see, in display order. */
  channels: z.array(channelSchema),
});
export type Server = z.infer<typeof serverSchema>;

// Members
export const memberSchema = z.object({
  userId: z.uuid(),
  username: z.string(),
  displayName: z.string(),
  nickname: z.string().nullable(),
  bio: z.string().nullable(),
  accentColor: z.string().nullable(),
  customStatus: z.string().nullable(),
  /** Without the role that every member has. */
  roleIds: z.array(z.uuid()),
  joinedAt: z.iso.datetime(),
});
export type Member = z.infer<typeof memberSchema>;
export const memberPageSchema = z.object({
  items: z.array(memberSchema),
  nextCursor: z.uuid().nullable(),
});
export const memberQuerySchema = z.object({
  q: z.string().trim().max(48).optional(),
  after: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export const updateMemberSchema = z.object({ nickname: nameSchema(48).nullable() });

export const banSchema = z.object({
  userId: z.uuid(),
  username: z.string(),
  displayName: z.string(),
  reason: z.string().nullable(),
  createdAt: z.iso.datetime(),
});
export const banListSchema = z.object({ bans: z.array(banSchema) });
export const createBanSchema = z.object({ reason: textSchema(500).default(null) });

// Invitations
export const invitationSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  createdBy: z.string().nullable(),
  maxUses: z.number().nullable(),
  useCount: z.number(),
  expiresAt: z.iso.datetime().nullable(),
});
export type Invitation = z.infer<typeof invitationSchema>;
export const invitationListSchema = z.object({ invitations: z.array(invitationSchema) });
export const createInvitationSchema = z.object({
  maxUses: z.number().int().min(1).max(1000).nullable().default(null),
  /** Null never expires. */
  expiresInHours: z
    .number()
    .int()
    .min(1)
    .max(24 * 30)
    .nullable()
    .default(24 * 7),
});
export const invitationCodeSchema = z
  .string()
  .regex(/^[0-9A-Za-z]{12}$/, 'Enter the 12-character invitation code');
export const invitationPreviewSchema = z.object({
  serverName: z.string(),
  description: z.string().nullable(),
  memberCount: z.number(),
  /** Set when the caller is already a member. */
  serverId: z.uuid().nullable(),
});
export const joinedServerSchema = z.object({ serverId: z.uuid() });

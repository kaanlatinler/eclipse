import { z } from 'zod';
import { idSchema } from './ids.js';
import { nameSchema } from './people.js';
import { channelPermissionSchema, permissionSchema } from './permissions.js';
import { presenceSchema } from './social.js';

/** Empty text means none. Tabs and line breaks are fine, other control characters are not. */
const textSchema = (max: number) =>
  z
    .string()
    .trim()
    .regex(/^(?:\P{Cc}|[\t\n\r])*$/u, 'This text has characters that cannot be shown')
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
  userId: idSchema,
  currentPassword: z.string().min(1, 'Enter your password').max(128),
});

export const serverSummarySchema = z.object({
  id: idSchema,
  name: z.string(),
  icon: idSchema.nullable(),
});
export type ServerSummary = z.infer<typeof serverSummarySchema>;
export const serverListSchema = z.object({ servers: z.array(serverSummarySchema) });

// Roles
export const roleSchema = z.object({
  id: idSchema,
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
export const roleOrderSchema = z.object({ roleIds: z.array(idSchema).max(200) });
/** Only the differences, so that two people who edit at once do not undo each other. */
export const changeMemberRolesSchema = z.object({
  add: z.array(idSchema).max(200).transform(unique).default([]),
  remove: z.array(idSchema).max(200).transform(unique).default([]),
});

// Channels
export const channelTypeSchema = z.enum(['CATEGORY', 'TEXT', 'ANNOUNCEMENT', 'VOICE']);
export const channelSchema = z.object({
  id: idSchema,
  type: channelTypeSchema,
  name: z.string(),
  description: z.string().nullable(),
  parentId: idSchema.nullable(),
  userLimit: z.number().nullable(),
  /** What the caller may do in it. */
  permissions: z.array(channelPermissionSchema),
});
export type Channel = z.infer<typeof channelSchema>;
/** Of all servers of a person, to find one by name. */
export const channelListSchema = z.object({
  channels: z.array(
    channelSchema.pick({ id: true, name: true, type: true }).extend({ serverId: idSchema }),
  ),
});
export type ListedChannel = z.infer<typeof channelListSchema>['channels'][number];
const userLimitSchema = z.number().int().min(1).max(99).nullable();
export const createChannelSchema = z
  .object({
    type: channelTypeSchema,
    name: nameSchema(80),
    description: textSchema(1000).default(null),
    parentId: idSchema.nullable().default(null),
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
  channels: z.array(z.object({ id: idSchema, parentId: idSchema.nullable() })).max(500),
});

export const overrideSchema = z.object({
  roleId: idSchema.nullable(),
  userId: idSchema.nullable(),
  permission: channelPermissionSchema,
  effect: z.enum(['ALLOW', 'DENY']),
});
export type ChannelOverride = z.infer<typeof overrideSchema>;
export const overridesSchema = z.object({ overrides: z.array(overrideSchema) });
/** Only the differences. No effect means the override goes away. */
export const changeOverridesSchema = z
  .object({
    changes: z
      .array(overrideSchema.extend({ effect: z.enum(['ALLOW', 'DENY']).nullable() }))
      .min(1)
      .max(200),
  })
  .refine(
    ({ changes }) => changes.every(({ roleId, userId }) => (roleId === null) !== (userId === null)),
    { path: ['changes'], error: 'Each entry needs either a role or a member' },
  )
  .refine(
    ({ changes }) =>
      new Set(changes.map((o) => `${o.roleId ?? o.userId ?? ''} ${o.permission}`)).size ===
      changes.length,
    { path: ['changes'], error: 'A permission can be set once per role or member' },
  );
export type OverrideChange = z.infer<typeof changeOverridesSchema>['changes'][number];

export const serverSchema = z.object({
  id: idSchema,
  name: z.string(),
  description: z.string().nullable(),
  icon: idSchema.nullable(),
  ownerId: idSchema,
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
  userId: idSchema,
  username: z.string(),
  displayName: z.string(),
  nickname: z.string().nullable(),
  /** This, the presence and the status are empty for whoever may not see them. */
  bio: z.string().nullable(),
  accentColor: z.string().nullable(),
  avatar: idSchema.nullable(),
  presence: presenceSchema,
  customStatus: z.string().nullable(),
  /** Without the role that every member has. */
  roleIds: z.array(idSchema),
  joinedAt: z.iso.datetime(),
});
export type Member = z.infer<typeof memberSchema>;
export const memberPageSchema = z.object({
  items: z.array(memberSchema),
  nextCursor: idSchema.nullable(),
});
export const memberQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .max(48)
    .regex(/^\P{Cc}*$/u)
    .optional(),
  after: idSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export const updateMemberSchema = z.object({ nickname: nameSchema(48).nullable() });

export const banSchema = z.object({
  userId: idSchema,
  username: z.string(),
  displayName: z.string(),
  reason: z.string().nullable(),
  createdAt: z.iso.datetime(),
});
export const banListSchema = z.object({ bans: z.array(banSchema) });
export const createBanSchema = z.object({ reason: textSchema(500).default(null) });

// Invitations
export const invitationSchema = z.object({
  id: idSchema,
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
export const sendInvitationSchema = z.object({ userId: idSchema });
export const invitationPreviewSchema = z.object({
  serverName: z.string(),
  description: z.string().nullable(),
  memberCount: z.number(),
  icon: idSchema.nullable(),
  /** Set when the caller is already a member. */
  serverId: idSchema.nullable(),
});
export const joinedServerSchema = z.object({ serverId: idSchema });

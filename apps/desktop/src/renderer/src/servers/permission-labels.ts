import type { Permission } from '@eclipse/shared';

export const PERMISSION_LABELS: Record<Permission, string> = {
  ADMINISTRATOR: 'Administrator: everything, in every channel',
  MANAGE_SERVER: 'Change the server’s name and description, and read the moderation log',
  MANAGE_CHANNELS: 'Create, change and delete channels',
  MANAGE_ROLES: 'Manage roles and channel permissions',
  MANAGE_MEMBERS: 'Change nicknames',
  KICK_MEMBERS: 'Remove members',
  BAN_MEMBERS: 'Ban members, and read the moderation log',
  MANAGE_INVITATIONS: 'Create and revoke invitations',
  VIEW_CHANNEL: 'See channels',
  SEND_MESSAGES: 'Send messages',
  ATTACH_FILES: 'Attach files',
  MANAGE_MESSAGES: 'Delete and pin messages, and handle reports',
  MENTION_EVERYONE: 'Mention everyone',
  CONNECT: 'Join voice channels',
  SPEAK: 'Speak',
  USE_VIDEO: 'Turn on the camera',
  SHARE_SCREEN: 'Share the screen',
};

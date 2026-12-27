import { z } from 'zod';
import { idSchema } from './ids.js';

const RESERVED_USERNAMES = new Set([
  'admin',
  'administrator',
  'eclipse',
  'everyone',
  'here',
  'moderator',
  'official',
  'security',
  'staff',
  'support',
  'system',
]);

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, 'Use at least 3 characters')
  .max(32, 'Use at most 32 characters')
  .regex(/^[a-z0-9_.]+$/, 'Use only letters a to z, numbers, dots and underscores')
  .regex(/^(?!\.)(?!.*\.\.).*(?<!\.)$/, 'Dots cannot come first, last or twice in a row')
  .refine((name) => !RESERVED_USERNAMES.has(name), 'This username is reserved');

/** The signed-in person's own account. */
export const selfUserSchema = z.object({
  id: idSchema,
  username: z.string(),
  email: z.string(),
  displayName: z.string(),
  bio: z.string().nullable(),
  accentColor: z.string().nullable(),
  avatar: idSchema.nullable(),
  customStatus: z.string().nullable(),
  platformRole: z.enum(['USER', 'ADMIN']),
  createdAt: z.iso.datetime(),
});
export type SelfUser = z.infer<typeof selfUserSchema>;

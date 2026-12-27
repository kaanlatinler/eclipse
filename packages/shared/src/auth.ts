import { z } from 'zod';
import { idSchema } from './ids.js';
import { selfUserSchema, usernameSchema } from './users.js';

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, 'This address is too long')
  .pipe(z.email('Enter a valid email address'));

/** A password being chosen. Existing passwords are checked by `currentPasswordSchema`. */
export const newPasswordSchema = z
  .string()
  .min(10, 'Use at least 10 characters')
  .max(128, 'Use at most 128 characters');

export const currentPasswordSchema = z.string().min(1, 'Enter your password').max(128);

const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const EMAIL_CODE_LENGTH = 10;
export { CODE_ALPHABET as EMAIL_CODE_ALPHABET };

/** A code from an email. Forgives case, spaces, dashes and look-alike letters. */
export const emailCodeSchema = z
  .string()
  .max(40)
  .transform((value) =>
    value.toUpperCase().replaceAll(/[\s-]/g, '').replaceAll('O', '0').replaceAll(/[IL]/g, '1'),
  )
  .pipe(
    z
      .string()
      .regex(
        new RegExp(`^[${CODE_ALPHABET}]{${EMAIL_CODE_LENGTH}}$`),
        'Enter the 10-character code from the email',
      ),
  );

export const registerSchema = z.object({
  email: emailSchema,
  username: usernameSchema,
  password: newPasswordSchema,
});

export const emailOnlySchema = z.object({ email: emailSchema });
export const resetPasswordSchema = z.object({
  email: emailSchema,
  code: emailCodeSchema,
  newPassword: newPasswordSchema,
});

export const credentialsSchema = z.object({ email: emailSchema, password: currentPasswordSchema });
export type Credentials = z.infer<typeof credentialsSchema>;

/** The password proves that this registration, not another one for the address, is meant. */
export const verifyEmailSchema = credentialsSchema.extend({ code: emailCodeSchema });

const PRINTABLE = /^\P{Cc}*$/u;
export const deviceSchema = z.object({
  /** Sent when this device signed in before, so it is listed once. */
  id: idSchema.optional(),
  name: z.string().trim().min(1).max(100).regex(PRINTABLE),
  platform: z.enum(['win32', 'darwin', 'linux']),
  appVersion: z.string().min(1).max(32).regex(PRINTABLE),
});
export const loginSchema = credentialsSchema.extend({ device: deviceSchema });

export const refreshSchema = z.object({ refreshToken: z.string().min(1).max(128) });

export const tokensSchema = z.object({
  accessToken: z.string(),
  accessTokenExpiresAt: z.iso.datetime(),
  refreshToken: z.string(),
});
export const loginResultSchema = tokensSchema.extend({
  deviceId: idSchema,
  user: selfUserSchema,
});
export type LoginResult = z.infer<typeof loginResultSchema>;

export const changePasswordSchema = z.object({
  currentPassword: currentPasswordSchema,
  newPassword: newPasswordSchema,
});
export const changeEmailSchema = z.object({
  currentPassword: currentPasswordSchema,
  newEmail: emailSchema,
});
export const confirmEmailChangeSchema = z.object({ code: emailCodeSchema });
export const confirmPasswordSchema = z.object({ currentPassword: currentPasswordSchema });

export const sessionInfoSchema = z.object({
  id: idSchema,
  current: z.boolean(),
  deviceName: z.string(),
  platform: z.string(),
  ipAddress: z.string().nullable(),
  createdAt: z.iso.datetime(),
  lastActiveAt: z.iso.datetime(),
});
export const sessionListSchema = z.object({ sessions: z.array(sessionInfoSchema) });
export type SessionInfo = z.infer<typeof sessionInfoSchema>;

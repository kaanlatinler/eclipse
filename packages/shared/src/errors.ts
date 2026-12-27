import { z } from 'zod';

/** Codes that clients handle. Anything else is shown as a general failure. */
export const ErrorCode = {
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  RATE_LIMITED: 'RATE_LIMITED',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  WRONG_PASSWORD: 'WRONG_PASSWORD',
  EMAIL_TAKEN: 'EMAIL_TAKEN',
  ACCOUNT_SUSPENDED: 'ACCOUNT_SUSPENDED',
  USERNAME_TAKEN: 'USERNAME_TAKEN',
  INVALID_CODE: 'INVALID_CODE',
  INVALID_REFRESH_TOKEN: 'INVALID_REFRESH_TOKEN',
  OWNS_SERVERS: 'OWNS_SERVERS',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  INVITATION_INVALID: 'INVITATION_INVALID',
  LIMIT_REACHED: 'LIMIT_REACHED',
  FILE_TOO_LARGE: 'FILE_TOO_LARGE',
  STORAGE_FULL: 'STORAGE_FULL',
  /** The content is not what the name says, or never arrived. */
  FILE_REJECTED: 'FILE_REJECTED',
  /** Somebody else changed it first. Reload and try again. */
  OUT_OF_DATE: 'OUT_OF_DATE',
} as const;
export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

/** The body of every failed API response. Clients act on `code`, never on `message`. */
export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    /** Messages per input path, for validation failures. */
    fields: z.record(z.string(), z.array(z.string())).optional(),
  }),
});
export type ApiErrorBody = z.infer<typeof apiErrorSchema>;

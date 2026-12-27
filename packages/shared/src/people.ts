import { z } from 'zod';
import { idSchema } from './ids.js';

/** One line of text. Control characters and invisible direction marks could disguise a name. */
export const nameSchema = (max: number) =>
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

/** Somebody as they appear in a list or next to a message. */
export const personSchema = z.object({
  id: idSchema,
  username: z.string(),
  /** The nickname in this server if there is one, otherwise the display name. */
  name: z.string(),
  accentColor: z.string().nullable(),
  /** The picture, for `POST /files/pictures`. */
  avatar: idSchema.nullable(),
});
export type Person = z.infer<typeof personSchema>;

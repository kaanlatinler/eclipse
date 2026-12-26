import { z } from 'zod';

/** `GET /v1/meta`: lets a client confirm it is talking to an Eclipse API. */
export const metaSchema = z.object({
  product: z.literal('eclipse'),
  version: z.string(),
});
export type Meta = z.infer<typeof metaSchema>;

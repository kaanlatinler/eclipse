import { z } from 'zod';

/**
 * The database finds an ID in any case, but code compares text. So there is one spelling, and
 * every ID that comes in passes through here.
 */
export const idSchema = z.uuid().toLowerCase();

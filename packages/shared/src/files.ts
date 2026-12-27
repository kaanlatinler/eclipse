import { z } from 'zod';
import { idSchema } from './ids.js';

/** What may be uploaded. Extension, declared type and content have to agree. */
export const FILE_TYPES = {
  'image/png': ['png'],
  'image/jpeg': ['jpg', 'jpeg'],
  'image/gif': ['gif'],
  'image/webp': ['webp'],
  'video/mp4': ['mp4'],
  'video/webm': ['webm'],
  'audio/mpeg': ['mp3'],
  'audio/ogg': ['ogg'],
  'audio/wav': ['wav'],
  'application/pdf': ['pdf'],
  'application/zip': ['zip'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['docx'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['xlsx'],
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': ['pptx'],
  'text/plain': ['txt', 'log', 'md'],
  'text/csv': ['csv'],
} as const satisfies Record<string, readonly string[]>;
export type FileType = keyof typeof FILE_TYPES;

/** The type that belongs to a file name, or null if such files are not accepted. */
export function typeOfName(name: string): FileType | null {
  const extension = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
  if (!extension) return null;
  for (const [type, extensions] of Object.entries(FILE_TYPES)) {
    if ((extensions as readonly string[]).includes(extension)) return type as FileType;
  }
  return null;
}

const pixels = z.number().int().min(1).max(20_000).nullable();

/** Pictures of people and servers. All of them have this size, so none can surprise a viewer. */
export const PICTURE = { type: 'image/png', pixels: 256, maxBytes: 300 * 1024 } as const;

export const createFileSchema = z.object({
  purpose: z.enum(['ATTACHMENT', 'AVATAR', 'SERVER_ICON']).default('ATTACHMENT'),
  name: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .regex(/^[^\p{Cc}\p{Bidi_Control}/\\]+$/u, 'This file name has characters that are not allowed')
    .refine((name) => typeOfName(name) !== null, 'Files of this kind can’t be uploaded'),
  size: z.number().int().min(1, 'This file is empty'),
  /** Size on screen. Only to keep space for a picture before it arrives. */
  width: pixels.default(null),
  height: pixels.default(null),
});

export const uploadSchema = z.object({
  id: idSchema,
  /** Accepts one PUT of exactly this file. */
  url: z.url(),
  headers: z.record(z.string(), z.string()),
});

export const attachmentSchema = z.object({
  id: idSchema,
  name: z.string(),
  type: z.string(),
  size: z.number(),
  width: z.number().nullable(),
  height: z.number().nullable(),
});
export type Attachment = z.infer<typeof attachmentSchema>;

/** Null takes the picture away. */
export const setPictureSchema = z.object({ fileId: idSchema.nullable() });
export const pictureQuerySchema = z.object({ ids: z.array(idSchema).min(1).max(100) });
/** Those that are the picture of somebody or something now. */
export const pictureUrlsSchema = z.object({ urls: z.record(idSchema, z.url()) });

export const fileUrlSchema = z.object({ url: z.url(), expiresAt: z.iso.datetime() });

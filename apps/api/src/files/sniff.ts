import { type FileType, PICTURE } from '@eclipse/shared';

/** How much of a file `contentMatches` looks at. */
export const SNIFF_BYTES = 4096;

const startsWith =
  (text: string, offset = 0) =>
  (head: Buffer) =>
    head.subarray(offset, offset + text.length).equals(Buffer.from(text, 'latin1'));
const zip = startsWith('PK\x03\x04');

const SIGNATURES: Record<FileType, (head: Buffer) => boolean> = {
  'image/png': startsWith('\x89PNG\r\n\x1a\n'),
  'image/jpeg': startsWith('\xff\xd8\xff'),
  'image/gif': (head) => startsWith('GIF87a')(head) || startsWith('GIF89a')(head),
  'image/webp': (head) => startsWith('RIFF')(head) && startsWith('WEBP', 8)(head),
  'video/mp4': startsWith('ftyp', 4),
  'video/webm': (head) =>
    startsWith('\x1a\x45\xdf\xa3')(head) && head.subarray(0, 64).includes('webm'),
  'audio/mpeg': (head) =>
    startsWith('ID3')(head) || (head[0] === 0xff && ((head[1] ?? 0) & 0xe6) === 0xe2),
  'audio/ogg': startsWith('OggS'),
  'audio/wav': (head) => startsWith('RIFF')(head) && startsWith('WAVE', 8)(head),
  'application/pdf': startsWith('%PDF-'),
  // Office documents are archives. Which one it is decides only which program opens it.
  'application/zip': zip,
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': zip,
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': zip,
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': zip,
  'text/plain': isText,
  'text/csv': isText,
};

/** Whether a file begins the way files of this type do. */
export function contentMatches(type: string, head: Buffer): boolean {
  return Object.hasOwn(SIGNATURES, type) && SIGNATURES[type as FileType](head);
}

/** A PNG of exactly the size that pictures have. Its first block always says how large it is. */
export function isPicture(head: Buffer): boolean {
  return (
    contentMatches(PICTURE.type, head) &&
    head.length >= 24 &&
    head.toString('latin1', 12, 16) === 'IHDR' &&
    head.readUInt32BE(16) === PICTURE.pixels &&
    head.readUInt32BE(20) === PICTURE.pixels
  );
}

function isText(head: Buffer): boolean {
  if (head.includes(0) || startsWith('MZ')(head) || startsWith('%PDF-')(head)) return false;
  try {
    // `stream` forgives a character that is cut off at the end of the sample.
    new TextDecoder('utf-8', { fatal: true }).decode(head, { stream: true });
    return true;
  } catch {
    return false;
  }
}

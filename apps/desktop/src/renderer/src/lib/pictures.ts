import { attachmentSchema, PICTURE, pictureUrlsSchema, uploadSchema } from '@eclipse/shared';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { api } from './api.js';

const COLLECT_MS = 20;
const MOST_AT_ONCE = 100;
/** The address is good for an hour. */
const FRESH_MS = 50 * 60_000;

/** Asks for many pictures at once, because a list shows many people at once. */
let waiting = new Map<string, ((url: Promise<string | null>) => void)[]>();
function collect(id: string): Promise<string | null> {
  return new Promise((resolve) => {
    if (waiting.size === 0) setTimeout(askForAll, COLLECT_MS);
    waiting.set(id, [...(waiting.get(id) ?? []), resolve]);
  });
}
function askForAll(): void {
  const all = [...waiting];
  waiting = new Map();
  for (let start = 0; start < all.length; start += MOST_AT_ONCE) {
    const some = all.slice(start, start + MOST_AT_ONCE);
    const answer = api({
      method: 'POST',
      path: '/files/pictures',
      body: { ids: some.map(([id]) => id) },
      schema: pictureUrlsSchema,
    });
    for (const [id, resolvers] of some) {
      const url = answer.then(({ urls }) => urls[id] ?? null);
      for (const resolve of resolvers) resolve(url);
    }
  }
}

const pictureQuery = (id: string) =>
  queryOptions({
    queryKey: ['picture', id],
    queryFn: () => collect(id),
    staleTime: FRESH_MS,
    gcTime: FRESH_MS,
  });

/** Where the picture is, or null while that is not known, or there is none. */
export function usePicture(id: string | null | undefined): string | null {
  const { data } = useQuery({ ...pictureQuery(id ?? ''), enabled: !!id });
  return data ?? null;
}

/** Cuts the middle out, makes it small and uploads it. Whatever else the file says stays here. */
export async function uploadPicture(
  file: File,
  purpose: 'AVATAR' | 'SERVER_ICON',
): Promise<string> {
  const { type, pixels, maxBytes } = PICTURE;
  const picture = await createImageBitmap(file).catch(() => null);
  if (!picture) throw new Error('This file is not a picture that Eclipse can read.');
  const side = Math.min(picture.width, picture.height);
  const canvas = new OffscreenCanvas(pixels, pixels);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('The picture could not be prepared.');
  context.imageSmoothingQuality = 'high';
  const [left, top] = [(picture.width - side) / 2, (picture.height - side) / 2];
  context.drawImage(picture, left, top, side, side, 0, 0, pixels, pixels);
  picture.close();
  const small = await canvas.convertToBlob({ type });
  if (small.size > maxBytes) throw new Error('This picture has too much detail. Choose another.');

  const { id, url, headers } = await api({
    method: 'POST',
    path: '/files',
    body: { purpose, name: 'picture.png', size: small.size, width: pixels, height: pixels },
    schema: uploadSchema,
  });
  const stored = await fetch(url, { method: 'PUT', body: small, headers });
  if (!stored.ok) throw new Error('The picture could not be uploaded. Try again.');
  await api({ method: 'POST', path: `/files/${id}/complete`, schema: attachmentSchema });
  return id;
}

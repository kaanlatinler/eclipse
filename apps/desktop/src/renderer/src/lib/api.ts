import { type Meta, metaSchema } from '@eclipse/shared';

const REQUEST_TIMEOUT_MS = 10_000;

export async function fetchMeta(apiUrl: string, signal: AbortSignal): Promise<Meta> {
  const response = await fetch(new URL('/v1/meta', apiUrl), {
    signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
    credentials: 'omit',
  });
  if (!response.ok) throw new Error(`The server answered with status ${response.status}`);
  return metaSchema.parse(await response.json());
}

import { hashKey, type QueryKey } from '@tanstack/react-query';
import { queryClient } from './query-client.js';

type Change<Data> = (current: Data) => Data;

/** For every request that is running, the changes that came while its answer was on its way. */
const running = new Map<string, Set<unknown[]>>();
const ATTEMPTS = 3;

/**
 * Reads something that live events change as well. The server may have written its answer before a
 * change that arrives here first, so the answer alone could take that change back. Then it is
 * asked again. If changes never pause, the last ones are applied to the answer.
 */
export async function readLive<Data>(queryKey: QueryKey, read: () => Promise<Data>): Promise<Data> {
  const key = hashKey(queryKey);
  const missed: Change<Data>[] = [];
  const all = running.get(key) ?? new Set();
  running.set(key, all.add(missed));
  try {
    for (let attempt = 1; ; attempt++) {
      missed.length = 0;
      const data = await read();
      if (missed.length === 0) return data;
      if (attempt === ATTEMPTS) {
        return missed.reduce<Data>((current, change) => change(current), data);
      }
    }
  } finally {
    all.delete(missed);
    if (all.size === 0) running.delete(key);
  }
}

/**
 * Changes what is loaded, and what is being loaded. `again` is for an answer that may include the
 * change already. Without it, `change` has to give the same result when it is applied twice.
 */
export function changeLive<Data>(
  queryKey: QueryKey,
  change: Change<Data>,
  again: Change<Data> = change,
): void {
  for (const missed of running.get(hashKey(queryKey)) ?? []) missed.push(again);
  queryClient.setQueryData<Data>(queryKey, (current) => current && change(current));
}

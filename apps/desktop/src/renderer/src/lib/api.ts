import { ErrorCode, metaSchema, type SelfUser, selfUserSchema } from '@eclipse/shared';
import type { z } from 'zod';
import {
  type ApiCall,
  type ApiFailure,
  type ApiResult,
  callApi,
} from '../../../shared/call-api.js';
import { queryClient } from './query-client.js';

/** A failed request, with a message that can be shown as it is. */
export class ApiError extends Error {
  readonly code: string;
  readonly fields: Record<string, string[]>;

  constructor({ code, message, fields }: ApiFailure) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.fields = fields ?? {};
  }
}

export function unwrap<T>(result: ApiResult<T>): T {
  if (result.ok) return result.data;
  throw new ApiError(result.error);
}

export const { apiUrl } = await window.eclipse.getAppInfo();
const send = <Schema extends z.ZodType>(call: ApiCall<Schema>) =>
  callApi(window.fetch.bind(window), apiUrl, call);

type Call<Schema extends z.ZodType> = Omit<ApiCall<Schema>, 'token'>;

/** A request that works without an account. */
export async function publicApi<Schema extends z.ZodType>(
  call: Call<Schema>,
): Promise<z.output<Schema>> {
  return unwrap(await send(call));
}

/** Counts sign-outs. Work that one person began must not go on as the next one. */
let visit = 0;
export const currentVisit = (): number => visit;

/** A request as the signed-in person. If the session has ended, the app returns to sign-in. */
export async function api<Schema extends z.ZodType>(call: Call<Schema>): Promise<z.output<Schema>> {
  const started = visit;
  const ended = () =>
    new ApiError({ code: ErrorCode.UNAUTHENTICATED, message: 'Your session has ended.' });
  for (const renew of [false, true]) {
    const token = unwrap(await window.eclipse.getAccessToken({ renew }));
    if (visit !== started) throw ended();
    if (token === null) break;
    const result = await send({ ...call, token });
    if (visit !== started) throw ended();
    if (result.ok || result.error.code !== ErrorCode.UNAUTHENTICATED) return unwrap(result);
  }
  setSelf(null);
  throw ended();
}

const SELF_KEY = ['self'];

/** Who is signed in, or null. Also proves that the server is there and is Eclipse. */
export const selfQuery = {
  queryKey: SELF_KEY,
  queryFn: async ({ signal }: { signal: AbortSignal }): Promise<SelfUser | null> => {
    await publicApi({ method: 'GET', path: '/meta', schema: metaSchema, signal });
    if (unwrap(await window.eclipse.getAccessToken()) === null) return null;
    try {
      return await api({ method: 'GET', path: '/users/me', schema: selfUserSchema, signal });
    } catch (error) {
      if (error instanceof ApiError && error.code === ErrorCode.UNAUTHENTICATED) return null;
      throw error;
    }
  },
  staleTime: Infinity,
};

/** New details of the same person. */
export function updateSelf(self: SelfUser): void {
  queryClient.setQueryData(SELF_KEY, self);
}

/** Changes who is signed in, and drops everything the previous person could see. */
export function setSelf(self: SelfUser | null): void {
  visit++;
  queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== SELF_KEY[0] });
  queryClient.setQueryData(SELF_KEY, self);
}

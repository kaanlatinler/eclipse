import { apiErrorSchema } from '@eclipse/shared';
import type { z } from 'zod';

const TIMEOUT_MS = 15_000;

export interface ApiFailure {
  /** An `ErrorCode`, or UNREACHABLE when there was no usable answer. */
  code: string;
  message: string;
  fields?: Record<string, string[]> | undefined;
}
export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiFailure };

export interface ApiCall<Schema extends z.ZodType> {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  /** Shape of the answer. Leave out for calls that return nothing. */
  schema?: Schema;
  body?: unknown;
  token?: string;
  signal?: AbortSignal;
}

const UNREACHABLE: ApiFailure = {
  code: 'UNREACHABLE',
  message: 'Eclipse isn’t answering. Check your connection and try again.',
};

/** One request to the API. Failures are values, because they also have to cross IPC. */
export async function callApi<Schema extends z.ZodType = z.ZodUndefined>(
  fetcher: typeof fetch,
  apiUrl: string,
  { method, path, schema, body, token, signal }: ApiCall<Schema>,
): Promise<ApiResult<z.output<Schema>>> {
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  let response: Response;
  let answer: unknown;
  try {
    response = await fetcher(new URL(`/v1${path}`, apiUrl).href, {
      method,
      headers: {
        ...(token !== undefined && { Authorization: `Bearer ${token}` }),
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
      credentials: 'omit',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    const text = await response.text();
    answer = text ? JSON.parse(text) : undefined;
  } catch (error) {
    if (signal?.aborted) throw error;
    console.warn(`${method} ${path} got no usable answer:`, error);
    return { ok: false, error: UNREACHABLE };
  }
  if (!response.ok) {
    const parsed = apiErrorSchema.safeParse(answer);
    if (!parsed.success) return { ok: false, error: UNREACHABLE };
    const { error } = parsed.data;
    // The server says nothing useful about its own faults.
    const message =
      response.status >= 500 ? 'Something went wrong on the server. Try again.' : error.message;
    return { ok: false, error: { ...error, message } };
  }
  return { ok: true, data: (schema ? schema.parse(answer) : undefined) as z.output<Schema> };
}

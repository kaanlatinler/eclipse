import {
  type AccountStatus,
  adminReportPageSchema,
  adminServerPageSchema,
  adminUserDetailSchema,
  adminUserPageSchema,
  auditLogSchema,
  type ReportTarget,
} from '@eclipse/shared';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import type { z } from 'zod';
import { api } from '../lib/api.js';
import { queryClient } from '../lib/query-client.js';
import { nextCursor } from '../moderation/queries.js';

type Filters = Record<string, string | undefined>;

/** Everything here may change while somebody looks elsewhere, so it is read again each time. */
function pages<Schema extends z.ZodType<{ nextCursor: string | null }>>(
  name: string,
  schema: Schema,
  filters: Filters,
) {
  const used = Object.entries(filters).filter((entry): entry is [string, string] => !!entry[1]);
  return infiniteQueryOptions({
    queryKey: ['admin', name, Object.fromEntries(used)],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => {
      const query = new URLSearchParams([
        ...used,
        ...(pageParam ? [['before', pageParam] as [string, string]] : []),
      ]);
      return api({ method: 'GET', path: `/admin/${name}?${query.toString()}`, schema, signal });
    },
    getNextPageParam: nextCursor,
    staleTime: 0,
  });
}

export const reportsQuery = (filters: { open: boolean; type?: ReportTarget; userId?: string }) =>
  pages('reports', adminReportPageSchema, { ...filters, open: String(filters.open) });
export const usersQuery = (q: string, status?: AccountStatus) =>
  pages('users', adminUserPageSchema, { q, status });
export const adminServersQuery = (q: string) => pages('servers', adminServerPageSchema, { q });
export const auditLogQuery = (filters: { admin: boolean; userId?: string }) =>
  pages('audit-log', auditLogSchema, { ...filters, admin: String(filters.admin) });

export const adminUserQuery = (id: string) =>
  queryOptions({
    queryKey: ['admin', 'users', id],
    queryFn: ({ signal }) =>
      api({ method: 'GET', path: `/admin/users/${id}`, schema: adminUserDetailSchema, signal }),
    staleTime: 0,
  });

/** Does something as an administrator, then reads again what may look different now. */
export async function administer(path: string, body?: object): Promise<void> {
  try {
    await api({ method: 'POST', path: `/admin/${path}`, body });
  } finally {
    await queryClient.invalidateQueries({ queryKey: ['admin'] });
  }
}

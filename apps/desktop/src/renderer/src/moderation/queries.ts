import { moderationLogSchema, serverReportPageSchema } from '@eclipse/shared';
import { infiniteQueryOptions } from '@tanstack/react-query';
import { api } from '../lib/api.js';

export const nextCursor = (page: { nextCursor: string | null }): string | null => page.nextCursor;

export const serverReportsQuery = (serverId: string, open: boolean) =>
  infiniteQueryOptions({
    queryKey: ['server', serverId, 'reports', open],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => {
      const query = new URLSearchParams({
        open: String(open),
        ...(pageParam && { before: pageParam }),
      });
      const path = `/servers/${serverId}/reports?${query.toString()}`;
      return api({ method: 'GET', path, schema: serverReportPageSchema, signal });
    },
    getNextPageParam: nextCursor,
  });

export const moderationLogQuery = (serverId: string) =>
  infiniteQueryOptions({
    queryKey: ['server', serverId, 'moderation-log'],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => {
      const path = `/servers/${serverId}/moderation-log${pageParam ? `?before=${pageParam}` : ''}`;
      return api({ method: 'GET', path, schema: moderationLogSchema, signal });
    },
    getNextPageParam: nextCursor,
    // It grows with everything that anybody does.
    staleTime: 0,
  });

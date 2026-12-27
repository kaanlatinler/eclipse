import {
  banListSchema,
  channelListSchema,
  invitationListSchema,
  memberPageSchema,
  overridesSchema,
  serverListSchema,
  serverSchema,
} from '@eclipse/shared';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { api } from '../lib/api.js';
import { queryClient } from '../lib/query-client.js';

export const serverPath = (id: string) => `/servers/${id}`;

export const serversQuery = queryOptions({
  queryKey: ['servers'],
  queryFn: async ({ signal }) =>
    (await api({ method: 'GET', path: '/servers', schema: serverListSchema, signal })).servers,
});

/** The channels of all servers, to find one by name. */
export const channelsQuery = queryOptions({
  queryKey: ['channels'],
  queryFn: async ({ signal }) =>
    (await api({ method: 'GET', path: '/channels', schema: channelListSchema, signal })).channels,
  // Read again each time somebody looks for one, while showing what is known.
  staleTime: 0,
});

export const serverQuery = (id: string) =>
  queryOptions({
    queryKey: ['server', id],
    queryFn: ({ signal }) =>
      api({ method: 'GET', path: serverPath(id), schema: serverSchema, signal }),
  });

export const membersQuery = (id: string, search: string) =>
  infiniteQueryOptions({
    queryKey: ['server', id, 'members', search],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => {
      const query = new URLSearchParams({
        ...(search && { q: search }),
        ...(pageParam && { after: pageParam }),
      });
      const path = `${serverPath(id)}/members?${query.toString()}`;
      return api({ method: 'GET', path, schema: memberPageSchema, signal });
    },
    getNextPageParam: ({ nextCursor }) => nextCursor,
  });

export const bansQuery = (id: string) =>
  queryOptions({
    queryKey: ['server', id, 'bans'],
    queryFn: async ({ signal }) =>
      (await api({ method: 'GET', path: `${serverPath(id)}/bans`, schema: banListSchema, signal }))
        .bans,
  });

export const invitationsQuery = (id: string) =>
  queryOptions({
    queryKey: ['server', id, 'invitations'],
    queryFn: async ({ signal }) => {
      const path = `${serverPath(id)}/invitations`;
      return (await api({ method: 'GET', path, schema: invitationListSchema, signal })).invitations;
    },
  });

export const overridesQuery = (serverId: string, channelId: string) =>
  queryOptions({
    queryKey: ['server', serverId, 'overrides', channelId],
    queryFn: async ({ signal }) => {
      const path = `/channels/${channelId}/permissions`;
      return (await api({ method: 'GET', path, schema: overridesSchema, signal })).overrides;
    },
  });

/** Sends a change, then reads the server again. Also after a failure: it may be out of date. */
export async function change(
  serverId: string,
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body?: object,
): Promise<void> {
  try {
    await api({ method, path, body });
  } finally {
    await reload(serverId);
  }
}

export async function reload(serverId: string): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['server', serverId] }),
    queryClient.invalidateQueries({ queryKey: serversQuery.queryKey }),
  ]);
}

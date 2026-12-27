import { callListSchema, type VoiceChannel, voiceChannelListSchema } from '@eclipse/shared';
import { queryOptions } from '@tanstack/react-query';
import { api } from '../lib/api.js';
import { queryClient } from '../lib/query-client.js';

/** Who is in the voice channels of a server. Read again whenever the server changes. */
export const voiceQuery = (serverId: string) =>
  queryOptions({
    queryKey: ['server', serverId, 'voice'],
    queryFn: async ({ signal }) => {
      const path = `/servers/${serverId}/voice`;
      return (await api({ method: 'GET', path, schema: voiceChannelListSchema, signal })).channels;
    },
  });

export const callsQuery = queryOptions({
  queryKey: ['calls'],
  queryFn: async ({ signal }) =>
    (await api({ method: 'GET', path: '/calls', schema: callListSchema, signal })).calls,
  staleTime: Infinity,
});

export function setVoiceChannel(serverId: string, channel: VoiceChannel): void {
  const { queryKey } = voiceQuery(serverId);
  queryClient.setQueryData(queryKey, (current) =>
    current?.filter(({ channelId }) => channelId !== channel.channelId).concat(channel),
  );
  // An answer that is on its way may be older than this.
  if (queryClient.isFetching({ queryKey })) void queryClient.invalidateQueries({ queryKey });
}

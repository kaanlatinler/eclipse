import { callListSchema, type VoiceChannel, voiceChannelListSchema } from '@eclipse/shared';
import { queryOptions } from '@tanstack/react-query';
import { api } from '../lib/api.js';
import { changeLive, readLive } from '../lib/live-data.js';

/** Who is in the voice channels of a server. Read again whenever the server changes. */
export const voiceQuery = (serverId: string) =>
  queryOptions({
    queryKey: ['server', serverId, 'voice'],
    queryFn: ({ signal, queryKey }) => {
      const path = `/servers/${serverId}/voice`;
      return readLive(
        queryKey,
        async () =>
          (await api({ method: 'GET', path, schema: voiceChannelListSchema, signal })).channels,
      );
    },
  });

export const callsQuery = queryOptions({
  queryKey: ['calls'],
  queryFn: async ({ signal }) =>
    (await api({ method: 'GET', path: '/calls', schema: callListSchema, signal })).calls,
  staleTime: Infinity,
});

export function setVoiceChannel(serverId: string, channel: VoiceChannel): void {
  changeLive<VoiceChannel[]>(voiceQuery(serverId).queryKey, (current) =>
    current.filter(({ channelId }) => channelId !== channel.channelId).concat(channel),
  );
}

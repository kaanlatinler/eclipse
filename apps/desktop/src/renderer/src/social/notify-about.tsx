import {
  type changeNotificationSettingSchema,
  notificationLevelSchema,
  type NotificationSetting,
} from '@eclipse/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { z } from 'zod';
import { Select } from '../components/select.js';
import { api } from '../lib/api.js';
import { queryClient } from '../lib/query-client.js';
import { levelsQuery } from './queries.js';

const DEFAULTS: Record<NotificationSetting['kind'], string> = {
  SERVER: 'Mentions and answers',
  CHANNEL: 'Same as the server',
  CONVERSATION: 'Every message',
};

/** What one server, channel or conversation may interrupt the person for. */
export function NotifyAbout({ kind, targetId }: Pick<NotificationSetting, 'kind' | 'targetId'>) {
  const { data: levels } = useQuery(levelsQuery);
  const save = useMutation({
    mutationFn: (body: z.input<typeof changeNotificationSettingSchema>) =>
      api({ method: 'PUT', path: '/notification-settings', body }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: levelsQuery.queryKey }),
  });
  const saved = levels?.find((entry) => entry.targetId === targetId)?.level;
  return (
    <div>
      <Select
        label="Notify me about"
        value={(save.isPending ? save.variables.level : saved) ?? ''}
        disabled={!levels || save.isPending}
        onChange={({ target }) => {
          const level = target.value ? notificationLevelSchema.parse(target.value) : null;
          save.mutate({ kind, targetId, level });
        }}
      >
        <option value="">{DEFAULTS[kind]}</option>
        {kind !== 'CONVERSATION' && <option value="ALL">Every message</option>}
        {kind === 'CHANNEL' && <option value="MENTIONS">Mentions and answers</option>}
        <option value="NONE">Nothing</option>
      </Select>
      {save.error && (
        <p role="alert" className="text-flare mt-1.5 text-xs">
          {save.error.message}
        </p>
      )}
    </div>
  );
}

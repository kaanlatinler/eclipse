import type { Server, VoiceMember } from '@eclipse/shared';
import { useMutation } from '@tanstack/react-query';
import { HeadphoneOff, MicOff, MonitorUp, PhoneOff, Video } from 'lucide-react';
import { Avatar } from '../components/avatar.js';
import { IconButton } from '../components/icon-button.js';
import { api } from '../lib/api.js';
import { cn } from '../lib/cn.js';
import { openProfile } from '../social/profile.js';
import { useVoice } from '../voice/voice.js';

interface OccupantsProps {
  channelId: string;
  members: VoiceMember[];
  server: Server;
  selfId: string;
}

/** Who is in a voice channel, listed below its name. */
export function Occupants({ channelId, members, server, selfId }: OccupantsProps) {
  const speaking = useVoice(({ place, view }) => (place?.id === channelId ? view.speaking : null));
  const disconnect = useMutation({
    mutationFn: (userId: string) =>
      api({ method: 'DELETE', path: `/channels/${channelId}/voice/${userId}` }),
  });
  if (members.length === 0) return null;
  const manages = server.permissions.includes('MANAGE_MEMBERS');
  return (
    <>
      <ul className="mb-1.5 pl-6">
        {members.map(({ id, name, accentColor, avatar, muted, deafened, camera, screen }) => (
          <li key={id} className="group flex items-center gap-1 pr-2">
            <button
              type="button"
              className="hover:text-moonlight text-muted flex min-w-0 grow items-center gap-2 rounded-lg px-2 py-1 text-left"
              onClick={() => {
                openProfile(id);
              }}
            >
              <span
                className={cn(
                  'rounded-full',
                  speaking?.has(id) && 'shadow-[0_0_0_2px_var(--color-corona)]',
                )}
              >
                <Avatar
                  name={name}
                  color={accentColor}
                  picture={avatar}
                  className="size-6 text-[0.625rem]"
                />
              </span>
              <span className="grow truncate">{name}</span>
              {screen && (
                <MonitorUp size={14} className="text-corona" aria-label="Shares a screen" />
              )}
              {camera && <Video size={14} className="text-corona" aria-label="Camera on" />}
              {deafened ? (
                <HeadphoneOff size={14} aria-label="Not listening" />
              ) : (
                muted && <MicOff size={14} aria-label="Muted" />
              )}
            </button>
            {manages && id !== selfId && id !== server.ownerId && (
              <IconButton
                label={`Disconnect ${name}`}
                Icon={PhoneOff}
                disabled={disconnect.isPending}
                className="size-6 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                onClick={() => {
                  disconnect.mutate(id);
                }}
              />
            )}
          </li>
        ))}
      </ul>
      {disconnect.error && (
        <p role="alert" className="text-flare px-3 pb-1.5 text-xs">
          {disconnect.error.message}
        </p>
      )}
    </>
  );
}

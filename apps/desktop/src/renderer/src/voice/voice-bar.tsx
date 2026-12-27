import type { ComponentProps } from 'react';
import {
  Headphones,
  HeadphoneOff,
  type LucideIcon,
  Mic,
  MicOff,
  MonitorUp,
  MonitorX,
  PhoneOff,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import { IconButton } from '../components/icon-button.js';
import { cn } from '../lib/cn.js';
import { go } from '../lib/navigation.js';
import { useDevices } from './devices.js';
import { ScreenPicker } from './screen-picker.js';
import {
  dismissProblem,
  leave,
  setCamera,
  stopScreen,
  toggleDeafened,
  toggleMuted,
  useVoice,
} from './voice.js';

/** Along the bottom edge for as long as the person is in a voice channel or call. */
export function VoiceBar() {
  const { place, status, muted, deafened, view, problem } = useVoice();
  const { pushToTalk, talkKey } = useDevices();
  if (!place && !problem) return null;
  const { rights } = view;
  const silent = muted || deafened;
  const connected = status === 'CONNECTED';
  return (
    <section
      aria-label="Voice"
      className="bg-penumbra border-line z-10 col-span-2 flex min-h-14 items-center gap-4 border-t px-5 py-2"
    >
      {place && (
        <button
          type="button"
          title={`Go to ${place.name}`}
          className="min-w-0 shrink text-left"
          onClick={() => {
            go(
              place.serverId
                ? { to: 'server', id: place.serverId, channelId: place.id }
                : { to: 'conversation', id: place.id },
            );
          }}
        >
          <span className="block truncate font-semibold hover:underline">{place.name}</span>
          <span role="status" className="flex items-center gap-1.5 text-xs">
            <Strength quality={connected ? view.quality : 'LOST'} />
            <span className={connected && view.quality === 'GOOD' ? 'text-muted' : 'text-flare'}>
              {describe(status, view.quality)}
            </span>
          </span>
        </button>
      )}
      <div className="flex min-w-0 grow items-center justify-end gap-1">
        {problem && (
          <p role="alert" className="text-flare truncate" title={problem}>
            {problem}
          </p>
        )}
        {problem && <IconButton label="Dismiss" Icon={X} onClick={dismissProblem} />}
        {connected && !problem && !rights.microphone && (
          <p className="text-muted truncate">You can only listen here.</p>
        )}
        {connected && !problem && rights.microphone && pushToTalk && !silent && (
          <p className="text-muted truncate">Hold {talkKey.name} to talk.</p>
        )}
      </div>
      {place && (
        <div className="flex shrink-0 items-center gap-1.5">
          <Control
            label={silent ? 'Unmute' : 'Mute'}
            Icon={silent ? MicOff : Mic}
            off={silent}
            disabled={connected && !rights.microphone}
            onClick={toggleMuted}
          />
          <Control
            label={deafened ? 'Hear others again' : 'Stop hearing others'}
            Icon={deafened ? HeadphoneOff : Headphones}
            off={deafened}
            onClick={toggleDeafened}
          />
          <Control
            label={view.camera ? 'Turn camera off' : 'Turn camera on'}
            Icon={view.camera ? Video : VideoOff}
            on={view.camera}
            disabled={!connected || !rights.camera}
            onClick={() => void setCamera(!view.camera)}
          />
          {view.screen ? (
            <Control
              label="Stop sharing"
              Icon={MonitorX}
              on
              disabled={!connected}
              onClick={() => void stopScreen()}
            />
          ) : (
            <ScreenPicker
              trigger={
                <Control
                  label="Share a screen or window"
                  Icon={MonitorUp}
                  disabled={!connected || !rights.screen}
                />
              }
            />
          )}
          <button
            type="button"
            onClick={leave}
            className="bg-flare/15 text-flare hover:bg-flare hover:text-umbra ml-2 inline-flex h-9 items-center gap-2 rounded-lg px-4 font-semibold transition-colors"
          >
            <PhoneOff size={16} aria-hidden />
            Leave
          </button>
        </div>
      )}
    </section>
  );
}

function describe(
  status: 'CONNECTING' | 'CONNECTED' | 'RECONNECTING',
  quality: 'GOOD' | 'WEAK' | 'LOST',
): string {
  if (status === 'CONNECTING') return 'Connecting';
  if (status === 'RECONNECTING') return 'Reconnecting';
  return { GOOD: 'Connected', WEAK: 'Weak connection', LOST: 'Connection lost' }[quality];
}

/** Three bars, as many of them lit as the connection is good. */
function Strength({ quality }: { quality: 'GOOD' | 'WEAK' | 'LOST' }) {
  const lit = { GOOD: 3, WEAK: 1, LOST: 0 }[quality];
  return (
    <span aria-hidden className="flex items-end gap-0.5">
      {['h-1.5', 'h-2', 'h-2.5'].map((height, index) => (
        <span
          key={height}
          className={cn('w-0.5 rounded-full', height, index < lit ? 'bg-corona' : 'bg-line')}
        />
      ))}
    </span>
  );
}

function Control({
  on = false,
  off = false,
  ...props
}: Omit<ComponentProps<typeof IconButton>, 'Icon'> & {
  Icon: LucideIcon;
  /** Sends something at the moment. */
  on?: boolean;
  /** Holds something back at the moment. */
  off?: boolean;
}) {
  return (
    <IconButton
      className={cn(
        'bg-raised text-moonlight size-9',
        on && 'bg-corona text-umbra hover:bg-corona hover:text-umbra',
        off && 'text-flare hover:text-flare',
      )}
      {...props}
    />
  );
}

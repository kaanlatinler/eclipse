import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ChangeDesktopSettings, DesktopSettings } from '../../../shared/desktop.js';
import type { AppInfo, UpdateState } from '../../../shared/ipc.js';
import { ShortcutList } from './shortcut-list.js';
import { Button } from '../components/button.js';
import { Loadable } from '../components/loadable.js';
import { Section } from '../components/section.js';
import { Checkbox } from '../components/select.js';
import { updateQuery } from '../lib/update.js';

const settingsQuery = {
  queryKey: ['desktop-settings'],
  queryFn: () => window.eclipse.getDesktopSettings(),
};

/** How Eclipse behaves on this computer. */
export function DesktopSection({ info }: { info: AppInfo }) {
  const queryClient = useQueryClient();
  const [showsKeys, setShowsKeys] = useState(false);
  const settings = useQuery(settingsQuery);
  const change = useMutation({
    mutationFn: (body: ChangeDesktopSettings) => window.eclipse.changeDesktopSettings(body),
    // Shown at once. The answer says what is true.
    onMutate: (body) => {
      queryClient.setQueryData(settingsQuery.queryKey, (now: DesktopSettings | undefined) => {
        if (!now) return now;
        const { keepRunning = now.keepRunning, startAtLogin = now.startAtLogin } = body;
        return { ...now, keepRunning, startAtLogin };
      });
    },
    onSuccess: (now) => {
      queryClient.setQueryData(settingsQuery.queryKey, now);
    },
    onError: () => queryClient.invalidateQueries({ queryKey: settingsQuery.queryKey }),
  });
  const wanted = change.variables?.muteShortcut;
  const isTaken = change.isSuccess && !!wanted && change.data.muteShortcut !== wanted;
  return (
    <Section title="This computer">
      <Loadable query={settings} what="the settings of this computer">
        {({ keepRunning, startAtLogin, muteShortcut }) => (
          <div className="space-y-4">
            <div>
              <Checkbox
                label={
                  info.platform === 'darwin'
                    ? 'Keep running when the window is closed'
                    : 'Keep running in the tray when the window is closed'
                }
                checked={keepRunning}
                onChange={({ target }) => {
                  change.mutate({ keepRunning: target.checked });
                }}
              />
              {startAtLogin !== null && (
                <Checkbox
                  label="Start with the computer, without opening the window"
                  checked={startAtLogin}
                  onChange={({ target }) => {
                    change.mutate({ startAtLogin: target.checked });
                  }}
                />
              )}
            </div>
            <div>
              <p className="mb-1.5 font-medium">Mute from any program</p>
              <ShortcutField
                value={muteShortcut}
                isMac={info.platform === 'darwin'}
                onChange={(shortcut) => {
                  change.mutate({ muteShortcut: shortcut });
                }}
              />
              {isTaken && (
                <p role="alert" className="text-flare mt-1.5">
                  Another program uses these keys. Choose others.
                </p>
              )}
            </div>
            <Button
              variant="link"
              onClick={() => {
                setShowsKeys(true);
              }}
            >
              All keyboard shortcuts
            </Button>
            {change.isError && (
              <p role="alert" className="text-flare">
                Your choice was not saved.
              </p>
            )}
            <Version version={info.version} />
          </div>
        )}
      </Loadable>
      {showsKeys && (
        <ShortcutList
          onClose={() => {
            setShowsKeys(false);
          }}
        />
      )}
    </Section>
  );
}

const UPDATE_TEXT: Record<UpdateState['status'], (version: string) => string> = {
  UNAVAILABLE: () => 'This copy does not update itself.',
  CURRENT: () => 'This is the newest version.',
  CHECKING: () => 'Looking for a new version.',
  LOADING: (version) => `Version ${version} is being loaded.`,
  READY: (version) => `Version ${version} is ready. It is installed when you quit.`,
  FAILED: () => 'Looking for a new version did not work.',
};

function Version({ version }: { version: string }) {
  const { data: update } = useQuery(updateQuery);
  const canCheck = update?.status === 'CURRENT' || update?.status === 'FAILED';
  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <p className="font-medium select-text">Eclipse {version}</p>
        {update && (
          <p role="status" className="text-muted">
            {UPDATE_TEXT[update.status](update.version ?? '')}
          </p>
        )}
      </div>
      {canCheck && (
        <Button variant="quiet" onClick={() => void window.eclipse.checkForUpdates()}>
          Check now
        </Button>
      )}
      {update?.status === 'READY' && (
        <Button onClick={() => void window.eclipse.installUpdate()}>Restart now</Button>
      )}
    </div>
  );
}

function ShortcutField({
  value,
  isMac,
  onChange,
}: {
  value: string | null;
  isMac: boolean;
  onChange: (shortcut: string | null) => void;
}) {
  const [listening, setListening] = useState(false);
  const shown = value?.replaceAll('+', ' + ').replace('Super', isMac ? 'Command' : 'Super');
  return (
    <div className="flex gap-3">
      <Button
        variant="quiet"
        aria-label={listening ? 'Press the keys' : `Keys to mute: ${shown ?? 'none'}`}
        onClick={() => {
          setListening(true);
        }}
        onBlur={() => {
          setListening(false);
        }}
        onKeyDown={(event) => {
          if (!listening) return;
          event.preventDefault();
          if (event.key === 'Escape') setListening(false);
          const keys = shortcutOf(event);
          if (!keys) return;
          setListening(false);
          onChange(keys);
        }}
      >
        {listening ? 'Press the keys' : (shown ?? 'Choose keys')}
      </Button>
      {value !== null && (
        <Button
          variant="quiet"
          onClick={() => {
            onChange(null);
          }}
        >
          Remove
        </Button>
      )}
    </div>
  );
}

/** Null while it is not complete. A letter alone would be lost to every other program. */
function shortcutOf(event: React.KeyboardEvent): string | null {
  const { code } = event;
  const key = /^(?:Key([A-Z])|Digit([0-9])|(F[0-9]{1,2}))$/.exec(code);
  if (!key) return null;
  const name = key[1] ?? key[2] ?? key[3] ?? '';
  const modifiers = [
    event.ctrlKey && 'Control',
    event.altKey && 'Alt',
    event.shiftKey && 'Shift',
    event.metaKey && 'Super',
  ].filter((modifier) => modifier !== false);
  const isAlone = !event.ctrlKey && !event.altKey && !event.metaKey;
  return isAlone && !key[3] ? null : [...modifiers, name].join('+');
}

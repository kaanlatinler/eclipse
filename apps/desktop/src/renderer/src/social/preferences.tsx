import { type Settings, settingsSchema } from '@eclipse/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Loadable } from '../components/loadable.js';
import { Section } from '../components/section.js';
import { Checkbox, Select } from '../components/select.js';
import { api } from '../lib/api.js';
import { queryClient } from '../lib/query-client.js';
import { VoiceSettings } from '../voice/voice-settings.js';
import { settingsQuery } from './queries.js';

const PRESENCES: Record<Settings['chosenPresence'], string> = {
  ONLINE: 'Online, or away when you’re not at the computer',
  IDLE: 'Away',
  DND: 'Do not disturb, without notifications',
  INVISIBLE: 'Invisible, you look offline',
};
const AUDIENCES: Record<Settings['directMessagesFrom'], string> = {
  EVERYONE: 'Everyone',
  SHARED_SERVERS: 'Friends and people in your servers',
  FRIENDS: 'Friends',
  NOBODY: 'Nobody',
};
const PRIVACY = {
  friendRequestsFrom: 'Who can ask to be your friend',
  directMessagesFrom: 'Who can start a conversation with you',
  presenceVisibleTo: 'Who sees whether you’re online',
  profileVisibleTo: 'Who sees your status and what you wrote about yourself',
} as const;

const DENSITIES: Record<Settings['density'], string> = {
  COMFORTABLE: 'Comfortable',
  COMPACT: 'Compact, with more on the screen',
};

/** Each choice is saved the moment it is made. */
export function useSaveSettings() {
  return useMutation({
    mutationFn: (body: Partial<Settings>) =>
      api({ method: 'PATCH', path: '/users/me/settings', body, schema: settingsSchema }),
    // Shown at once, and taken back if the server says no. The first steps end only when saved:
    // otherwise they would begin again, without saying why.
    onMutate: (body) => {
      queryClient.setQueryData(
        settingsQuery.queryKey,
        (current) => current && { ...current, ...body, onboarded: current.onboarded },
      );
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: settingsQuery.queryKey }),
  });
}

export function Preferences() {
  const settings = useQuery(settingsQuery);
  const save = useSaveSettings();
  return (
    <>
      {save.error && (
        <p role="alert" className="text-flare mt-6">
          Your choice was not saved. {save.error.message}
        </p>
      )}
      <Section title="Presence">
        <Loadable query={settings} what="your settings">
          {({ chosenPresence }) => (
            <Choice
              label="How others see you"
              options={PRESENCES}
              value={chosenPresence}
              onChange={(value) => {
                save.mutate({ chosenPresence: value });
              }}
            />
          )}
        </Loadable>
      </Section>
      <Section title="Appearance">
        <Loadable query={settings} what="your settings">
          {({ density }) => (
            <Choice
              label="Space between things"
              options={DENSITIES}
              value={density}
              onChange={(value) => {
                save.mutate({ density: value });
              }}
            />
          )}
        </Loadable>
      </Section>
      <VoiceSettings />
      <Section title="Privacy">
        <Loadable query={settings} what="your settings">
          {(current) => <PrivacyChoices settings={current} onChange={save.mutate} />}
        </Loadable>
      </Section>
      <Section title="Notifications">
        <Loadable query={settings} what="your settings">
          {(current) => (
            <>
              <Checkbox
                label="Show notifications on this desktop"
                checked={current.desktopNotifications}
                onChange={({ target }) => {
                  save.mutate({ desktopNotifications: target.checked });
                }}
              />
              <Checkbox
                label="Show what the message says"
                checked={current.notificationPreviews}
                disabled={!current.desktopNotifications}
                onChange={({ target }) => {
                  save.mutate({ notificationPreviews: target.checked });
                }}
              />
              <Checkbox
                label="Play a sound"
                checked={current.notificationSounds}
                disabled={!current.desktopNotifications}
                onChange={({ target }) => {
                  save.mutate({ notificationSounds: target.checked });
                }}
              />
            </>
          )}
        </Loadable>
      </Section>
    </>
  );
}

export function PrivacyChoices({
  settings,
  onChange,
}: {
  settings: Settings;
  onChange: (change: Partial<Settings>) => void;
}) {
  return (
    <div className="space-y-4">
      {(Object.keys(PRIVACY) as (keyof typeof PRIVACY)[]).map((name) => (
        <Choice
          key={name}
          label={PRIVACY[name]}
          options={AUDIENCES}
          value={settings[name]}
          onChange={(value) => {
            onChange({ [name]: value });
          }}
        />
      ))}
    </div>
  );
}

function Choice<Value extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Record<Value, string>;
  value: Value;
  onChange: (value: Value) => void;
}) {
  return (
    <Select
      label={label}
      value={value}
      onChange={({ target }) => {
        onChange(target.value as Value);
      }}
    >
      {(Object.entries(options) as [Value, string][]).map(([name, text]) => (
        <option key={name} value={name}>
          {text}
        </option>
      ))}
    </Select>
  );
}

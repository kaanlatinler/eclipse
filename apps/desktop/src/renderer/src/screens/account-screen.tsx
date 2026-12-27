import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  changeEmailSchema,
  changePasswordSchema,
  colorSchema,
  confirmEmailChangeSchema,
  confirmPasswordSchema,
  type SelfUser,
  selfUserSchema,
  type SessionInfo,
  sessionListSchema,
  updateProfileSchema,
} from '@eclipse/shared';
import type { AppInfo } from '../../../shared/ipc.js';
import { Laptop, LogOut } from 'lucide-react';
import { z } from 'zod';
import { Button } from '../components/button.js';
import { Dialog, DialogClose } from '../components/dialog.js';
import { Field } from '../components/field.js';
import { Form } from '../components/form.js';
import { PictureField } from '../components/picture-field.js';
import { Section } from '../components/section.js';
import { api, setSelf, updateSelf } from '../lib/api.js';
import { useForm } from '../lib/use-form.js';
import { DesktopSection } from './desktop-section.js';
import { Preferences } from '../social/preferences.js';
import { CodeField } from './auth-screen.js';

const post = (path: string, body: object) => api({ method: 'POST', path, body });

interface AccountScreenProps {
  self: SelfUser;
  info: AppInfo;
}

export function AccountScreen({ self, info }: AccountScreenProps) {
  const signOut = useMutation({
    mutationFn: () => window.eclipse.signOut(),
    onSettled: () => {
      setSelf(null);
    },
  });
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-170 px-8 py-12">
        <header className="flex items-end justify-between gap-6">
          <div className="min-w-0">
            <h1 className="truncate text-3xl font-semibold tracking-tight">{self.displayName}</h1>
            <p className="text-muted mt-1 truncate text-base select-text">{self.email}</p>
          </div>
          <Button
            variant="quiet"
            disabled={signOut.isPending}
            onClick={() => {
              signOut.mutate();
            }}
          >
            <LogOut size={16} aria-hidden />
            Sign out
          </Button>
        </header>
        {!info.staysSignedIn && (
          <p className="bg-raised mt-6 rounded-lg px-4 py-3">
            This computer has no keyring, so Eclipse can’t save your session safely. You’ll sign in
            again each time you start it.
          </p>
        )}
        <Section title="Profile">
          <PictureField
            name={self.displayName}
            color={self.accentColor}
            picture={self.avatar}
            purpose="AVATAR"
            onChange={async (fileId) => {
              const body = { fileId };
              updateSelf(
                await api({
                  method: 'PUT',
                  path: '/users/me/avatar',
                  body,
                  schema: selfUserSchema,
                }),
              );
            }}
          />
          <Profile self={self} />
        </Section>
        <Preferences />
        <DesktopSection info={info} />
        <Section title="Email">
          <ChangeEmail />
        </Section>
        <Section title="Password">
          <ChangePassword />
        </Section>
        <Section title="Devices">
          <Devices />
        </Section>
        <Section title="Leaving">
          <CloseAccount
            action="Deactivate account"
            path="/auth/deactivate"
            description="You’re signed out everywhere and nobody can reach you. Signing in again brings everything back."
          />
          <CloseAccount
            action="Delete account"
            path="/auth/delete-account"
            description="Your profile, friends and devices are erased for good. Messages you sent stay, under the name “Deleted user”. This can’t be undone."
          />
        </Section>
      </div>
    </div>
  );
}

const profileForm = updateProfileSchema.extend({
  accentColor: colorSchema.or(z.literal('').transform(() => null)),
});

function Profile({ self }: { self: SelfUser }) {
  const [saved, setSaved] = useState(false);
  const form = useForm(profileForm, async (body) => {
    setSaved(false);
    updateSelf(
      await api({ method: 'PATCH', path: '/users/me/profile', body, schema: selfUserSchema }),
    );
    setSaved(true);
  });
  return (
    <Form form={form} submit="Save profile">
      <Field
        label="Display name"
        name="displayName"
        autoComplete="off"
        defaultValue={self.displayName}
        error={form.errors['displayName']}
      />
      <Field
        label="Status"
        name="customStatus"
        autoComplete="off"
        defaultValue={self.customStatus ?? ''}
        error={form.errors['customStatus']}
      />
      <Field
        label="About you"
        name="bio"
        autoComplete="off"
        defaultValue={self.bio ?? ''}
        error={form.errors['bio']}
      />
      <Field
        label="Color"
        name="accentColor"
        autoComplete="off"
        placeholder="#9583f5"
        hint="The ring around your picture. Empty for none."
        defaultValue={self.accentColor ?? ''}
        error={form.errors['accentColor']}
      />
      {saved && <p role="status">Profile saved.</p>}
    </Form>
  );
}

function CurrentPassword({ error }: { error: string | undefined }) {
  return (
    <Field
      label="Current password"
      name="currentPassword"
      type="password"
      autoComplete="current-password"
      error={error}
    />
  );
}

function ChangePassword() {
  const [version, setVersion] = useState(0);
  const queryClient = useQueryClient();
  const form = useForm(changePasswordSchema, async (values) => {
    await post('/auth/password/change', values);
    // A new key empties the fields.
    setVersion((current) => current + 1);
    await queryClient.invalidateQueries({ queryKey: ['sessions'] });
  });
  return (
    <Form key={version} form={form} submit="Change password">
      <CurrentPassword error={form.errors['currentPassword']} />
      <Field
        label="New password"
        name="newPassword"
        type="password"
        autoComplete="new-password"
        hint="At least 10 characters. Your other devices are signed out."
        error={form.errors['newPassword']}
      />
      {version > 0 && <p role="status">Password changed.</p>}
    </Form>
  );
}

function ChangeEmail() {
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  return pendingEmail === null ? (
    <RequestEmail onSent={setPendingEmail} />
  ) : (
    <ConfirmEmail
      email={pendingEmail}
      onDone={() => {
        setPendingEmail(null);
      }}
    />
  );
}

function RequestEmail({ onSent }: { onSent: (email: string) => void }) {
  const form = useForm(changeEmailSchema, async (values) => {
    await post('/auth/email/change', values);
    onSent(values.newEmail);
  });
  return (
    <Form form={form} submit="Change email">
      <Field
        label="New email"
        name="newEmail"
        type="email"
        autoComplete="off"
        error={form.errors['newEmail']}
      />
      <CurrentPassword error={form.errors['currentPassword']} />
    </Form>
  );
}

function ConfirmEmail({ email, onDone }: { email: string; onDone: () => void }) {
  const form = useForm(confirmEmailChangeSchema, async (values) => {
    await post('/auth/email/change/confirm', values);
    updateSelf(await api({ method: 'GET', path: '/users/me', schema: selfUserSchema }));
    onDone();
  });
  return (
    <Form
      form={form}
      submit="Confirm email"
      actions={
        <Button variant="link" onClick={onDone}>
          Cancel
        </Button>
      }
    >
      <p className="text-muted">
        If no other account uses {email}, a code is on its way there. Your email stays the same
        until you enter it.
      </p>
      <CodeField error={form.errors['code']} />
    </Form>
  );
}

const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

function ago(time: string): string {
  const minutes = Math.round((Date.parse(time) - Date.now()) / 60_000);
  if (minutes > -60) return relative.format(minutes, 'minute');
  if (minutes > -60 * 24) return relative.format(Math.round(minutes / 60), 'hour');
  return relative.format(Math.round(minutes / 60 / 24), 'day');
}

function Devices() {
  const queryClient = useQueryClient();
  const sessions = useQuery({
    queryKey: ['sessions'],
    queryFn: ({ signal }) =>
      api({ method: 'GET', path: '/auth/sessions', schema: sessionListSchema, signal }),
  });
  const revoke = useMutation({
    mutationFn: (id: string | null) =>
      api({ method: 'DELETE', path: id === null ? '/auth/sessions' : `/auth/sessions/${id}` }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['sessions'] }),
  });

  if (sessions.isPending) return <p className="text-muted">Loading your devices.</p>;
  if (sessions.isError) {
    return (
      <div className="space-y-3">
        <p role="alert">{sessions.error.message}</p>
        <Button variant="quiet" onClick={() => void sessions.refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  const list = sessions.data.sessions;
  return (
    <>
      <ul className="space-y-4">
        {list.map((session) => (
          <Device
            key={session.id}
            session={session}
            disabled={revoke.isPending}
            onSignOut={() => {
              revoke.mutate(session.id);
            }}
          />
        ))}
      </ul>
      {revoke.isError && (
        <p role="alert" className="text-flare mt-4">
          {revoke.error.message}
        </p>
      )}
      {list.length > 1 && (
        <Button
          variant="quiet"
          className="mt-6"
          disabled={revoke.isPending}
          onClick={() => {
            revoke.mutate(null);
          }}
        >
          Sign out all other devices
        </Button>
      )}
    </>
  );
}

interface DeviceProps {
  session: SessionInfo;
  disabled: boolean;
  onSignOut: () => void;
}

function Device({ session, disabled, onSignOut }: DeviceProps) {
  return (
    <li className="flex items-center gap-3">
      <Laptop size={20} className="text-muted shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{session.deviceName}</p>
        <p className="text-muted truncate">
          {session.current ? 'This device' : `Last active ${ago(session.lastActiveAt)}`}
          {session.ipAddress && `, from ${session.ipAddress}`}
        </p>
      </div>
      {!session.current && (
        <Button
          variant="quiet"
          disabled={disabled}
          onClick={onSignOut}
          aria-label={`Sign out ${session.deviceName}`}
        >
          Sign out
        </Button>
      )}
    </li>
  );
}

function CloseAccount({
  action,
  path,
  description,
}: {
  action: string;
  path: string;
  description: string;
}) {
  const form = useForm(confirmPasswordSchema, async (values) => {
    await post(path, values);
    await window.eclipse.signOut();
    setSelf(null);
  });
  return (
    <Dialog
      trigger={
        <Button variant="danger" className="mr-3">
          {action}
        </Button>
      }
      title={`${action}?`}
      description={description}
    >
      <Form
        form={form}
        submit={action}
        variant="danger"
        actions={
          <DialogClose asChild>
            <Button variant="quiet">Cancel</Button>
          </DialogClose>
        }
      >
        <CurrentPassword error={form.errors['currentPassword']} />
      </Form>
    </Dialog>
  );
}

import { useState } from 'react';
import { colorSchema, type SelfUser, selfUserSchema, updateProfileSchema } from '@eclipse/shared';
import { z } from 'zod';
import { Field } from '../components/field.js';
import { Form } from '../components/form.js';
import { PictureField } from '../components/picture-field.js';
import { api, updateSelf } from '../lib/api.js';
import { useForm } from '../lib/use-form.js';

export function OwnPicture({ self }: { self: SelfUser }) {
  return (
    <PictureField
      name={self.displayName}
      color={self.accentColor}
      picture={self.avatar}
      purpose="AVATAR"
      onChange={async (fileId) => {
        const body = { fileId };
        updateSelf(
          await api({ method: 'PUT', path: '/users/me/avatar', body, schema: selfUserSchema }),
        );
      }}
    />
  );
}

const profileForm = updateProfileSchema.extend({
  accentColor: colorSchema.or(z.literal('').transform(() => null)),
});

interface ProfileFormProps {
  self: SelfUser;
  submit: string;
  onSaved?: () => void;
}

export function ProfileForm({ self, submit, onSaved }: ProfileFormProps) {
  const [saved, setSaved] = useState(false);
  const form = useForm(profileForm, async (body) => {
    setSaved(false);
    updateSelf(
      await api({ method: 'PATCH', path: '/users/me/profile', body, schema: selfUserSchema }),
    );
    setSaved(true);
    onSaved?.();
  });
  return (
    <Form form={form} submit={submit}>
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

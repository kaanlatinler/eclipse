import { useState } from 'react';
import {
  createServerSchema,
  invitationCodeSchema,
  invitationPreviewSchema,
  joinedServerSchema,
  serverSchema,
} from '@eclipse/shared';
import { Plus } from 'lucide-react';
import { z } from 'zod';
import { Button } from '../components/button.js';
import { Dialog } from '../components/dialog.js';
import { Field } from '../components/field.js';
import { Form } from '../components/form.js';
import { api } from '../lib/api.js';
import { queryClient } from '../lib/query-client.js';
import { useForm } from '../lib/use-form.js';
import { serversQuery } from './queries.js';

type OnAdded = (serverId: string) => void;

export function AddServer({ onAdded }: { onAdded: OnAdded }) {
  return (
    <Dialog
      title="Add a server"
      trigger={
        <button
          type="button"
          aria-label="Add a server"
          className="bg-penumbra text-violet hover:bg-violet hover:text-umbra grid size-12 place-items-center rounded-full transition-colors"
        >
          <Plus size={22} aria-hidden />
        </button>
      }
    >
      {(close) => {
        const done = async (serverId: string) => {
          await queryClient.invalidateQueries({ queryKey: serversQuery.queryKey });
          close();
          onAdded(serverId);
        };
        return (
          <>
            <Create onDone={done} />
            <hr className="border-line my-6" />
            <Join onDone={done} />
          </>
        );
      }}
    </Dialog>
  );
}

function Create({ onDone }: { onDone: (serverId: string) => Promise<void> }) {
  const form = useForm(createServerSchema, async (body) => {
    const server = await api({ method: 'POST', path: '/servers', body, schema: serverSchema });
    await onDone(server.id);
  });
  return (
    <Form form={form} submit="Create server">
      <Field
        label="Name of a new server"
        name="name"
        autoComplete="off"
        error={form.errors['name']}
      />
    </Form>
  );
}

const codeForm = z.object({ code: z.string().trim().pipe(invitationCodeSchema) });
type Preview = z.output<typeof invitationPreviewSchema> & { code: string };

function Join({ onDone }: { onDone: (serverId: string) => Promise<void> }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const form = useForm(codeForm, async ({ code }) => {
    const path = `/invitations/${code}`;
    setPreview({
      code,
      ...(await api({ method: 'GET', path, schema: invitationPreviewSchema })),
    });
  });
  if (preview)
    return (
      <Accept
        preview={preview}
        onDone={onDone}
        onBack={() => {
          setPreview(null);
        }}
      />
    );
  return (
    <Form form={form} submit="Look at invitation">
      <Field label="Invitation code" name="code" autoComplete="off" error={form.errors['code']} />
    </Form>
  );
}

function Accept({
  preview,
  onDone,
  onBack,
}: {
  preview: Preview;
  onBack: () => void;
  onDone: (serverId: string) => Promise<void>;
}) {
  const form = useForm(z.object({}), async () => {
    const path = `/invitations/${preview.code}/accept`;
    const { serverId } = await api({ method: 'POST', path, schema: joinedServerSchema });
    await onDone(serverId);
  });
  const { serverName, memberCount, description, serverId } = preview;
  return (
    <Form
      form={form}
      submit={serverId ? 'Open server' : 'Join server'}
      actions={
        <Button variant="quiet" onClick={onBack}>
          Back
        </Button>
      }
    >
      <div>
        <p className="text-base font-semibold break-words">{serverName}</p>
        <p className="text-muted">{memberCount === 1 ? '1 member' : `${memberCount} members`}</p>
        {description && <p className="mt-2 break-words">{description}</p>}
      </div>
    </Form>
  );
}

export function NoServers({ onAdded }: { onAdded: OnAdded }) {
  const [adding, setAdding] = useState(false);
  const done = async (serverId: string) => {
    await queryClient.invalidateQueries({ queryKey: serversQuery.queryKey });
    onAdded(serverId);
  };
  return (
    <div className="grid h-full place-items-center p-10">
      <div className="w-90">
        <h1 className="text-3xl font-semibold tracking-tight">Find your people</h1>
        <p className="text-muted mt-2 mb-7 text-base leading-relaxed">
          Servers are where groups meet. Start your own, or join one with an invitation.
        </p>
        {adding ? <Create onDone={done} /> : <Join onDone={done} />}
        <Button
          variant="link"
          className="mt-8"
          onClick={() => {
            setAdding(!adding);
          }}
        >
          {adding ? 'I have an invitation' : 'Create a server instead'}
        </Button>
      </div>
    </div>
  );
}

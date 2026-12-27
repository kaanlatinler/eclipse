import { useState } from 'react';
import {
  type Channel,
  CHANNEL_PERMISSIONS,
  type ChannelOverride,
  channelTypeSchema,
  createChannelSchema,
  type OverrideChange,
  type Server,
  updateChannelSchema,
} from '@eclipse/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { z } from 'zod';
import { Button } from '../components/button.js';
import { Cancel, Confirm } from '../components/confirm.js';
import { Dialog } from '../components/dialog.js';
import { Field } from '../components/field.js';
import { Form } from '../components/form.js';
import { Loadable } from '../components/loadable.js';
import { Select } from '../components/select.js';
import { useForm } from '../lib/use-form.js';
import { CHANNEL_TYPES, inOrder } from './channel-list.js';
import { PERMISSION_LABELS } from './permission-labels.js';
import { change, overridesQuery, serverPath } from './queries.js';
import { swapped } from './roles-page.js';

export function ChannelsPage({ server }: { server: Server }) {
  const channels = inOrder(server.channels);
  const canArrange = server.permissions.includes('MANAGE_CHANNELS');
  const reorder = useMutation({
    mutationFn: (order: Channel[]) =>
      change(server.id, 'PUT', `${serverPath(server.id)}/channels/order`, {
        channels: order.map(({ id, parentId }) => ({ id, parentId })),
      }),
  });
  /** Its neighbours are the channels it can change places with. */
  const siblings = (channel: Channel) =>
    channels.filter(
      ({ parentId, type }) =>
        parentId === channel.parentId && (type === 'CATEGORY') === (channel.type === 'CATEGORY'),
    );
  const move = (channel: Channel, by: number) => {
    const group = siblings(channel);
    const index = group.indexOf(channel);
    const next = swapped(group, index, index + by);
    reorder.mutate(
      channels.map((entry) => {
        const place = group.indexOf(entry);
        return place === -1 ? entry : (next[place] ?? entry);
      }),
    );
  };
  return (
    <>
      <ul aria-label="All channels" className="space-y-1">
        {channels.map((channel) => {
          const { Icon, label } = CHANNEL_TYPES[channel.type];
          const group = siblings(channel);
          const index = group.indexOf(channel);
          return (
            <li
              key={channel.id}
              className={`flex min-h-11 items-center gap-2 ${channel.parentId ? 'pl-7' : ''}`}
            >
              <Icon size={16} className="text-muted shrink-0" aria-label={label} />
              <span className="min-w-0 flex-1 truncate">{channel.name}</span>
              {canArrange && (
                <>
                  <Button
                    variant="quiet"
                    className="px-2.5"
                    aria-label={`Move ${channel.name} up`}
                    disabled={reorder.isPending || index === 0}
                    onClick={() => {
                      move(channel, -1);
                    }}
                  >
                    <ArrowUp size={16} aria-hidden />
                  </Button>
                  <Button
                    variant="quiet"
                    className="px-2.5"
                    aria-label={`Move ${channel.name} down`}
                    disabled={reorder.isPending || index === group.length - 1}
                    onClick={() => {
                      move(channel, 1);
                    }}
                  >
                    <ArrowDown size={16} aria-hidden />
                  </Button>
                </>
              )}
              {server.permissions.includes('MANAGE_ROLES') && (
                <Dialog
                  title={`Who can use ${channel.name}`}
                  description={
                    channel.type === 'CATEGORY'
                      ? 'Applies to every channel in the category. A channel’s own settings come first.'
                      : 'These settings come before those of the role.'
                  }
                  trigger={
                    <Button variant="quiet" aria-label={`Permissions of ${channel.name}`}>
                      Permissions
                    </Button>
                  }
                >
                  {(close) => <Access server={server} channel={channel} onDone={close} />}
                </Dialog>
              )}
              {channel.permissions.includes('MANAGE_CHANNELS') && (
                <Dialog
                  title={channel.name}
                  trigger={
                    <Button variant="quiet" aria-label={`Edit ${channel.name}`}>
                      Edit
                    </Button>
                  }
                >
                  {(close) => <Edit server={server} channel={channel} onDone={close} />}
                </Dialog>
              )}
            </li>
          );
        })}
      </ul>
      {reorder.isError && (
        <p role="alert" className="text-flare mt-3">
          {reorder.error.message}
        </p>
      )}
      {canArrange && (
        <Dialog title="New channel" trigger={<Button className="mt-6">New channel</Button>}>
          {(close) => <Create server={server} onDone={close} />}
        </Dialog>
      )}
    </>
  );
}

const parentField = z.string().transform((value) => value || null);
/** An empty field means no limit. */
const limitField = z.string().transform((value) => (value.trim() ? Number(value) : null));

const createForm = z
  .object({
    type: channelTypeSchema,
    name: z.string(),
    parentId: parentField.default(null),
  })
  .transform((values): z.input<typeof createChannelSchema> => values)
  .pipe(createChannelSchema);

function Create({ server, onDone }: { server: Server; onDone: () => void }) {
  const [type, setType] = useState<Channel['type']>('TEXT');
  const form = useForm(createForm, async (body) => {
    await change(server.id, 'POST', `${serverPath(server.id)}/channels`, body);
    onDone();
  });
  return (
    <Form form={form} submit="Create channel" actions={<Cancel />}>
      <Select
        label="Kind"
        name="type"
        value={type}
        onChange={(event) => {
          setType(channelTypeSchema.parse(event.target.value));
        }}
      >
        {channelTypeSchema.options.map((option) => (
          <option key={option} value={option}>
            {CHANNEL_TYPES[option].label}
          </option>
        ))}
      </Select>
      <Field label="Name" name="name" autoComplete="off" error={form.errors['name']} />
      {type !== 'CATEGORY' && <CategorySelect server={server} value={null} />}
    </Form>
  );
}

function CategorySelect({ server, value }: { server: Server; value: string | null }) {
  const categories = server.channels.filter(({ type }) => type === 'CATEGORY');
  if (categories.length === 0) return null;
  return (
    <Select label="Category" name="parentId" defaultValue={value ?? ''}>
      <option value="">None</option>
      {categories.map(({ id, name }) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </Select>
  );
}

const editForm = z.object({
  name: z.string(),
  description: z.string().optional(),
  userLimit: limitField.optional(),
  parentId: parentField.optional(),
});

interface ChannelProps {
  server: Server;
  channel: Channel;
  onDone: () => void;
}

function Edit({ server, channel, onDone }: ChannelProps) {
  const form = useForm(
    editForm.transform(({ parentId, ...rest }, ctx) => {
      const changes = updateChannelSchema.safeParse(rest);
      if (changes.success) return { parentId, changes: changes.data };
      for (const { path, message } of changes.error.issues) {
        ctx.addIssue({ code: 'custom', path, message });
      }
      return z.NEVER;
    }),
    async ({ parentId, changes }) => {
      await change(server.id, 'PATCH', `/channels/${channel.id}`, changes);
      if (parentId !== undefined && parentId !== channel.parentId) {
        const order = inOrder(server.channels).map((entry) => ({
          id: entry.id,
          parentId: entry.id === channel.id ? parentId : entry.parentId,
        }));
        const path = `${serverPath(server.id)}/channels/order`;
        await change(server.id, 'PUT', path, { channels: order });
      }
      onDone();
    },
  );
  const isCategory = channel.type === 'CATEGORY';
  return (
    <Form
      form={form}
      submit="Save channel"
      actions={
        <>
          <Cancel />
          <Confirm
            trigger={
              <Button variant="danger" className="ml-auto">
                Delete
              </Button>
            }
            title={`Delete ${channel.name}?`}
            description={
              isCategory
                ? 'The channels in it stay, and stay as private as they are.'
                : 'Everything in it is deleted for everybody. This can’t be undone.'
            }
            action="Delete channel"
            onConfirm={async () => {
              await change(server.id, 'DELETE', `/channels/${channel.id}`);
              onDone();
            }}
          />
        </>
      }
    >
      <Field
        label="Name"
        name="name"
        autoComplete="off"
        defaultValue={channel.name}
        error={form.errors['name']}
      />
      {!isCategory && (
        <Field
          label="Description"
          name="description"
          autoComplete="off"
          defaultValue={channel.description ?? ''}
          error={form.errors['description']}
        />
      )}
      {channel.type === 'VOICE' && (
        <Field
          label="Most people at once"
          name="userLimit"
          type="number"
          min={1}
          max={99}
          hint="Empty means no limit."
          defaultValue={channel.userLimit ?? ''}
          error={form.errors['userLimit']}
        />
      )}
      {!isCategory && server.permissions.includes('MANAGE_CHANNELS') && (
        <CategorySelect server={server} value={channel.parentId} />
      )}
    </Form>
  );
}

function Access(props: ChannelProps) {
  const overrides = useQuery(overridesQuery(props.server.id, props.channel.id));
  return (
    <Loadable query={overrides} what="permissions">
      {(list) => <AccessForm {...props} saved={list} />}
    </Loadable>
  );
}

/** Permissions that mean nothing for a kind of channel are not offered there. */
const NOT_FOR: Partial<Record<Channel['type'], ChannelOverride['permission'][]>> = {
  TEXT: ['CONNECT', 'SPEAK', 'USE_VIDEO', 'SHARE_SCREEN'],
  ANNOUNCEMENT: ['CONNECT', 'SPEAK', 'USE_VIDEO', 'SHARE_SCREEN'],
  VOICE: ['SEND_MESSAGES', 'ATTACH_FILES', 'MANAGE_MESSAGES', 'MENTION_EVERYONE'],
};

function AccessForm({
  server,
  channel,
  onDone,
  saved,
}: ChannelProps & { saved: ChannelOverride[] }) {
  const roles = server.roles.filter(({ position }) => position < server.rank);
  const [roleId, setRoleId] = useState(roles.at(-1)?.id ?? '');
  const [changes, setChanges] = useState<OverrideChange[]>([]);
  const form = useForm(z.object({}), async () => {
    const path = `/channels/${channel.id}/permissions`;
    if (changes.length > 0) await change(server.id, 'PATCH', path, { changes });
    onDone();
  });
  const set = (permission: ChannelOverride['permission'], effect: string) => {
    setChanges([
      ...changes.filter((entry) => entry.roleId !== roleId || entry.permission !== permission),
      {
        roleId,
        userId: null,
        permission,
        effect: effect === 'ALLOW' || effect === 'DENY' ? effect : null,
      },
    ]);
  };
  if (roles.length === 0) return <p>There is no role below yours.</p>;
  return (
    <Form form={form} submit="Save permissions" actions={<Cancel />}>
      <Select
        label="Role"
        value={roleId}
        onChange={(event) => {
          setRoleId(event.target.value);
        }}
      >
        {roles.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </Select>
      <ul className="space-y-1.5">
        {CHANNEL_PERMISSIONS.filter((name) => !NOT_FOR[channel.type]?.includes(name)).map(
          (name) => {
            const current = [...changes, ...saved].find(
              (entry) => entry.roleId === roleId && entry.permission === name,
            );
            return (
              <li key={name} className="flex items-center justify-between gap-3">
                <span id={`p-${name}`}>{PERMISSION_LABELS[name]}</span>
                <select
                  aria-labelledby={`p-${name}`}
                  className="bg-raised h-8 rounded-md px-2 disabled:opacity-50"
                  value={current?.effect ?? ''}
                  disabled={!channel.permissions.includes(name)}
                  onChange={(event) => {
                    set(name, event.target.value);
                  }}
                >
                  <option value="">As the role</option>
                  <option value="ALLOW">Allow</option>
                  <option value="DENY">Deny</option>
                </select>
              </li>
            );
          },
        )}
      </ul>
    </Form>
  );
}

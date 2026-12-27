import { useState } from 'react';
import {
  type Permission,
  PERMISSIONS,
  type Role,
  type Server,
  updateRoleSchema,
} from '@eclipse/shared';
import { useMutation } from '@tanstack/react-query';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { z } from 'zod';
import { Button } from '../components/button.js';
import { Cancel, Confirm } from '../components/confirm.js';
import { Dialog } from '../components/dialog.js';
import { Field } from '../components/field.js';
import { Form } from '../components/form.js';
import { Checkbox } from '../components/select.js';
import { useForm } from '../lib/use-form.js';
import { canGrant, RoleName } from './members-page.js';
import { PERMISSION_LABELS } from './permission-labels.js';
import { change, serverPath } from './queries.js';

export function RolesPage({ server, isOwner }: { server: Server; isOwner: boolean }) {
  const movable = server.roles.filter(({ kind }) => kind !== 'MEMBER');
  const reorder = useMutation({
    mutationFn: (roleIds: string[]) =>
      change(server.id, 'PUT', `${serverPath(server.id)}/roles/order`, { roleIds }),
  });
  const move = (index: number, by: number) => {
    reorder.mutate(swapped(movable, index, index + by).map(({ id }) => id));
  };
  return (
    <>
      <p className="text-muted mb-5 leading-relaxed">
        Higher roles stand above lower ones. People can only manage roles and members below their
        own highest role.
      </p>
      <ul aria-label="Roles" className="space-y-1">
        {server.roles.map((role, index) => {
          const below = role.position < server.rank;
          const above = movable[index - 1];
          return (
            <li key={role.id} className="flex min-h-11 items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-sm">
                <RoleName role={role} />
              </span>
              {role.kind !== 'MEMBER' && below && (
                <>
                  <Button
                    variant="quiet"
                    className="px-2.5"
                    aria-label={`Move ${role.name} up`}
                    disabled={reorder.isPending || !above || above.position >= server.rank}
                    onClick={() => {
                      move(index, -1);
                    }}
                  >
                    <ArrowUp size={16} aria-hidden />
                  </Button>
                  <Button
                    variant="quiet"
                    className="px-2.5"
                    aria-label={`Move ${role.name} down`}
                    disabled={reorder.isPending || index === movable.length - 1}
                    onClick={() => {
                      move(index, 1);
                    }}
                  >
                    <ArrowDown size={16} aria-hidden />
                  </Button>
                </>
              )}
              {below && (
                <Dialog
                  title={role.name}
                  trigger={
                    <Button variant="quiet" aria-label={`Edit ${role.name}`}>
                      Edit
                    </Button>
                  }
                >
                  {(close) => (
                    <RoleForm server={server} isOwner={isOwner} role={role} onDone={close} />
                  )}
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
      <Dialog title="New role" trigger={<Button className="mt-6">New role</Button>}>
        {(close) => <RoleForm server={server} isOwner={isOwner} onDone={close} />}
      </Dialog>
    </>
  );
}

export function swapped<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  const [a, b] = [next[from], next[to]];
  if (a !== undefined && b !== undefined) [next[from], next[to]] = [b, a];
  return next;
}

interface RoleFormProps {
  server: Server;
  isOwner: boolean;
  role?: Role;
  onDone: () => void;
}

const roleForm = z
  .object({
    name: z.string().optional(),
    color: z.string(),
    useColor: z.literal('on').optional(),
  })
  .transform(({ useColor, color, ...rest }): z.input<typeof updateRoleSchema> => ({
    ...rest,
    color: useColor ? color : null,
  }))
  .pipe(updateRoleSchema);

function RoleForm({ server, isOwner, role, onDone }: RoleFormProps) {
  const [permissions, setPermissions] = useState<Permission[]>(role?.permissions ?? []);
  const [colored, setColored] = useState(Boolean(role?.color));
  const path = `${serverPath(server.id)}/roles`;
  const form = useForm(roleForm, async (values) => {
    const body = { ...values, permissions };
    if (role) await change(server.id, 'PATCH', `${path}/${role.id}`, body);
    else await change(server.id, 'POST', path, body);
    onDone();
  });
  const everyone = role?.kind === 'MEMBER';
  return (
    <Form
      form={form}
      submit={role ? 'Save role' : 'Create role'}
      actions={
        <>
          <Cancel />
          {role && !everyone && canGrant(server, isOwner, role) && (
            <Confirm
              trigger={
                <Button variant="danger" className="ml-auto">
                  Delete
                </Button>
              }
              title={`Delete ${role.name}?`}
              description="Everybody who has this role loses it and what it allows."
              action="Delete role"
              onConfirm={async () => {
                await change(server.id, 'DELETE', `${path}/${role.id}`);
                onDone();
              }}
            />
          )}
        </>
      }
    >
      {everyone ? (
        <p className="text-muted">Everybody in the server has this role.</p>
      ) : (
        <Field
          label="Name"
          name="name"
          autoComplete="off"
          defaultValue={role?.name}
          error={form.errors['name']}
        />
      )}
      <div className="flex items-center gap-4">
        <Checkbox
          label="Color"
          name="useColor"
          checked={colored}
          onChange={(event) => {
            setColored(event.target.checked);
          }}
        />
        <input
          type="color"
          name="color"
          aria-label="Color of the role"
          defaultValue={role?.color ?? '#9583f5'}
          className={colored ? 'h-8 w-12 bg-transparent' : 'hidden'}
        />
      </div>
      <fieldset>
        <legend className="mb-1 font-medium">Permissions</legend>
        {PERMISSIONS.filter((name) => !(everyone && name === 'ADMINISTRATOR')).map((name) => (
          <Checkbox
            key={name}
            label={PERMISSION_LABELS[name]}
            checked={permissions.includes(name)}
            disabled={name === 'ADMINISTRATOR' ? !isOwner : !server.permissions.includes(name)}
            onChange={(event) => {
              setPermissions(
                event.target.checked
                  ? [...permissions, name]
                  : permissions.filter((other) => other !== name),
              );
            }}
          />
        ))}
      </fieldset>
    </Form>
  );
}

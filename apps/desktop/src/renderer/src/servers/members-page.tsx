import { useDeferredValue, useState } from 'react';
import {
  confirmPasswordSchema,
  createBanSchema,
  type Member,
  type Role,
  type Server,
  updateMemberSchema,
} from '@eclipse/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { Avatar } from '../components/avatar.js';
import { Button } from '../components/button.js';
import { Cancel, Confirm } from '../components/confirm.js';
import { Dialog } from '../components/dialog.js';
import { Field } from '../components/field.js';
import { Form } from '../components/form.js';
import { Checkbox } from '../components/select.js';
import { useForm } from '../lib/use-form.js';
import { openProfile } from '../social/profile.js';
import { change, membersQuery, serverPath } from './queries.js';

export function MembersPage({ server, selfId }: { server: Server; selfId: string }) {
  const [search, setSearch] = useState('');
  const members = useInfiniteQuery(membersQuery(server.id, useDeferredValue(search.trim())));
  const list = members.data?.pages.flatMap(({ items }) => items) ?? [];
  return (
    <>
      <Field
        label="Find a member"
        type="search"
        autoComplete="off"
        maxLength={48}
        value={search}
        onChange={(event) => {
          setSearch(event.target.value);
        }}
      />
      {members.isError && (
        <p role="alert" className="text-flare mt-4">
          {members.error.message}
        </p>
      )}
      {members.isSuccess && list.length === 0 && (
        <p className="text-muted mt-6">Nobody here has a name that starts like that.</p>
      )}
      <ul aria-label="Members" className="mt-6 space-y-1">
        {list.map((member) => (
          <MemberRow key={member.userId} member={member} server={server} selfId={selfId} />
        ))}
      </ul>
      {members.hasNextPage && (
        <Button
          variant="quiet"
          className="mt-4"
          disabled={members.isFetching}
          onClick={() => void members.fetchNextPage()}
        >
          Show more
        </Button>
      )}
    </>
  );
}

interface RowProps {
  member: Member;
  server: Server;
  selfId: string;
}

const nameOf = ({ nickname, displayName }: Member) => nickname ?? displayName;

function MemberRow({ member, server, selfId }: RowProps) {
  const roles = server.roles.filter(({ id }) => member.roleIds.includes(id));
  const isOwner = member.userId === server.ownerId;
  const isSelf = member.userId === selfId;
  const outranked =
    !isOwner && !isSelf && server.rank > Math.max(0, ...roles.map((r) => r.position));
  const can = (permission: Server['permissions'][number]) =>
    server.permissions.includes(permission);
  const manageable =
    isSelf ||
    (outranked &&
      (can('MANAGE_MEMBERS') || can('MANAGE_ROLES') || can('KICK_MEMBERS') || can('BAN_MEMBERS')));
  return (
    <li className="hover:bg-penumbra -mx-3 flex min-h-14 items-center gap-3 rounded-lg px-3 py-2">
      <Avatar name={nameOf(member)} color={member.accentColor} picture={member.avatar} />
      <div className="min-w-0 flex-1">
        <p className="flex items-baseline gap-2">
          <button
            type="button"
            className="truncate font-medium hover:underline"
            onClick={() => {
              openProfile(member.userId);
            }}
          >
            {nameOf(member)}
          </button>
          <span className="text-muted truncate text-xs">{member.username}</span>
        </p>
        {member.customStatus && <p className="text-muted truncate">{member.customStatus}</p>}
        <p className="flex flex-wrap gap-x-3 text-xs">
          {isOwner && <span>Owner</span>}
          {roles.map((role) => (
            <RoleName key={role.id} role={role} />
          ))}
        </p>
      </div>
      {manageable && (
        <Dialog
          title={nameOf(member)}
          trigger={
            <Button variant="quiet" aria-label={`Manage ${nameOf(member)}`}>
              Manage
            </Button>
          }
        >
          {(close) => (
            <div className="space-y-6">
              {(isSelf || can('MANAGE_MEMBERS')) && (
                <Nickname member={member} server={server} onDone={close} />
              )}
              {can('MANAGE_ROLES') && <Roles member={member} server={server} onDone={close} />}
              {!isSelf && (can('KICK_MEMBERS') || can('BAN_MEMBERS')) && (
                <div className="border-line flex gap-3 border-t pt-5">
                  {can('KICK_MEMBERS') && <Kick member={member} server={server} onDone={close} />}
                  {can('BAN_MEMBERS') && <Ban member={member} server={server} onDone={close} />}
                </div>
              )}
              {server.ownerId === selfId && !isSelf && (
                <Transfer member={member} server={server} onDone={close} />
              )}
            </div>
          )}
        </Dialog>
      )}
    </li>
  );
}

export function RoleName({ role }: { role: Role }) {
  return (
    <span className="text-muted inline-flex items-center gap-1.5">
      <span
        aria-hidden
        className="bg-muted size-2 rounded-full"
        style={role.color ? { backgroundColor: role.color } : undefined}
      />
      {role.name}
    </span>
  );
}

interface ActionProps {
  member: Member;
  server: Server;
  onDone: () => void;
}

const nicknameForm = z
  .object({ nickname: z.string().transform((value) => value.trim() || null) })
  .pipe(updateMemberSchema);

function Nickname({ member, server, onDone }: ActionProps) {
  const form = useForm(nicknameForm, async (body) => {
    await change(server.id, 'PATCH', `${serverPath(server.id)}/members/${member.userId}`, body);
    onDone();
  });
  return (
    <Form form={form} submit="Save nickname">
      <Field
        label="Nickname in this server"
        name="nickname"
        autoComplete="off"
        placeholder={member.displayName}
        defaultValue={member.nickname ?? ''}
        error={form.errors['nickname']}
      />
    </Form>
  );
}

/** The API has the last word. This only avoids offering what it will refuse. */
export function canGrant(server: Server, selfOwns: boolean, role: Role): boolean {
  return (
    role.position < server.rank &&
    role.permissions.every((permission) =>
      permission === 'ADMINISTRATOR' ? selfOwns : server.permissions.includes(permission),
    )
  );
}

function Roles({ member, server, onDone }: ActionProps) {
  const [roleIds, setRoleIds] = useState(new Set(member.roleIds));
  // Only the owner stands above every role.
  const isOwner = server.rank === Number.MAX_SAFE_INTEGER;
  const form = useForm(z.object({}), async () => {
    const path = `${serverPath(server.id)}/members/${member.userId}/roles`;
    await change(server.id, 'PATCH', path, {
      add: [...roleIds].filter((id) => !member.roleIds.includes(id)),
      remove: member.roleIds.filter((id) => !roleIds.has(id)),
    });
    onDone();
  });
  return (
    <Form form={form} submit="Save roles">
      <fieldset>
        <legend className="mb-1 font-medium">Roles</legend>
        {server.roles
          .filter(({ kind }) => kind !== 'MEMBER')
          .map((role) => (
            <Checkbox
              key={role.id}
              label={role.name}
              checked={roleIds.has(role.id)}
              disabled={!canGrant(server, isOwner, role)}
              onChange={(event) => {
                const next = new Set(roleIds);
                if (event.target.checked) next.add(role.id);
                else next.delete(role.id);
                setRoleIds(next);
              }}
            />
          ))}
      </fieldset>
    </Form>
  );
}

function Kick({ member, server, onDone }: ActionProps) {
  return (
    <Confirm
      trigger={<Button variant="danger">Remove</Button>}
      title={`Remove ${nameOf(member)}?`}
      description="They leave the server now, and can come back with an invitation."
      action="Remove member"
      onConfirm={async () => {
        await change(server.id, 'DELETE', `${serverPath(server.id)}/members/${member.userId}`);
        onDone();
      }}
    />
  );
}

function Ban({ member, server, onDone }: ActionProps) {
  return (
    <Dialog
      trigger={<Button variant="danger">Ban</Button>}
      title={`Ban ${nameOf(member)}?`}
      description="They leave the server now. No invitation works for them until you lift the ban."
    >
      <BanForm member={member} server={server} onDone={onDone} />
    </Dialog>
  );
}

function BanForm({ member, server, onDone }: ActionProps) {
  const form = useForm(createBanSchema, async (body) => {
    await change(server.id, 'PUT', `${serverPath(server.id)}/bans/${member.userId}`, body);
    onDone();
  });
  return (
    <Form form={form} submit="Ban member" variant="danger" actions={<Cancel />}>
      <Field
        label="Reason, for the server’s staff"
        name="reason"
        autoComplete="off"
        error={form.errors['reason']}
      />
    </Form>
  );
}

function Transfer({ member, server, onDone }: ActionProps) {
  return (
    <Dialog
      trigger={<Button variant="link">Make owner of the server</Button>}
      title={`Hand ${server.name} to ${nameOf(member)}?`}
      description="They become the owner. You stay as a member with the roles you have, and only they can give it back."
    >
      <TransferForm member={member} server={server} onDone={onDone} />
    </Dialog>
  );
}

function TransferForm({ member, server, onDone }: ActionProps) {
  const form = useForm(confirmPasswordSchema, async ({ currentPassword }) => {
    const body = { userId: member.userId, currentPassword };
    await change(server.id, 'POST', `${serverPath(server.id)}/transfer`, body);
    onDone();
  });
  return (
    <Form form={form} submit="Hand over server" variant="danger" actions={<Cancel />}>
      <Field
        label="Current password"
        name="currentPassword"
        type="password"
        autoComplete="current-password"
        error={form.errors['currentPassword']}
      />
    </Form>
  );
}

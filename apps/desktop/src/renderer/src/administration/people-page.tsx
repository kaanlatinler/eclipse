import { useState } from 'react';
import type { AccountStatus, AdminUser } from '@eclipse/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Avatar } from '../components/avatar.js';
import { Field } from '../components/field.js';
import { Pages } from '../components/pages.js';
import { Select } from '../components/select.js';
import { useSettled } from '../lib/use-settled.js';
import type { AdminPageProps } from './administration-screen.js';
import { usersQuery } from './queries.js';

export const ACCOUNT_LABELS: Record<AccountStatus, string> = {
  ACTIVE: 'Active',
  DEACTIVATED: 'Deactivated by its owner',
  SUSPENDED: 'Suspended',
  DELETED: 'Deleted',
};
export const openReports = (count: number): string =>
  count === 1 ? '1 open report' : `${count} open reports`;

export function PeoplePage({ onGo }: AdminPageProps) {
  const [search, setSearch] = useState('');
  const [suspended, setSuspended] = useState(false);
  const users = useInfiniteQuery(
    usersQuery(useSettled(search.trim()), suspended ? 'SUSPENDED' : undefined),
  );
  return (
    <>
      <div className="mb-6 grid grid-cols-[1fr_12rem] gap-4">
        <Field
          label="Find somebody"
          type="search"
          autoComplete="off"
          maxLength={80}
          placeholder="The beginning of a name"
          value={search}
          onChange={({ target }) => {
            setSearch(target.value);
          }}
        />
        <Select
          label="Accounts"
          value={suspended ? 'SUSPENDED' : ''}
          onChange={({ target }) => {
            setSuspended(target.value === 'SUSPENDED');
          }}
        >
          <option value="">All of them</option>
          <option value="SUSPENDED">Suspended</option>
        </Select>
      </div>
      <Pages query={users} what="people" label="People" empty="Nobody fits." className="-mx-3">
        {(user) => <Row key={user.id} user={user} onGo={onGo} />}
      </Pages>
    </>
  );
}

function Row({ user, onGo }: { user: AdminUser } & AdminPageProps) {
  const { id, name, username, accentColor, avatar, status, admin } = user;
  const notes = [
    admin && 'Administrator',
    status !== 'ACTIVE' && ACCOUNT_LABELS[status],
    user.openReports > 0 && openReports(user.openReports),
  ].filter((note) => note !== false);
  return (
    <li>
      <button
        type="button"
        aria-label={`Look at the account of ${name}`}
        onClick={() => {
          onGo({ page: 'people', userId: id });
        }}
        className="hover:bg-penumbra flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left"
      >
        <Avatar name={name} color={accentColor} picture={avatar} />
        <span className="min-w-0 grow">
          <span className="block truncate font-medium">{name}</span>
          <span className="text-muted block truncate text-xs">@{username}</span>
        </span>
        <span className="text-muted shrink-0">{notes.join(', ')}</span>
      </button>
    </li>
  );
}

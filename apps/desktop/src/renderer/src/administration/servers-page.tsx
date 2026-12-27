import { useState } from 'react';
import type { AdminServer } from '@eclipse/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Avatar } from '../components/avatar.js';
import { Button } from '../components/button.js';
import { Dialog } from '../components/dialog.js';
import { Field } from '../components/field.js';
import { Pages } from '../components/pages.js';
import { useSettled } from '../lib/use-settled.js';
import type { AdminPageProps } from './administration-screen.js';
import { openReports } from './people-page.js';
import { adminServersQuery } from './queries.js';
import { ReasonForm } from './reason-form.js';

export function ServersPage({ name = '', onGo }: AdminPageProps & { name: string | undefined }) {
  const [search, setSearch] = useState(name);
  const servers = useInfiniteQuery(adminServersQuery(useSettled(search.trim())));
  return (
    <>
      <div className="mb-6">
        <Field
          label="Find a server"
          type="search"
          autoComplete="off"
          maxLength={80}
          placeholder="The beginning of its name"
          value={search}
          onChange={({ target }) => {
            setSearch(target.value);
          }}
        />
      </div>
      <Pages
        query={servers}
        what="servers"
        label="Servers"
        empty="No server fits."
        className="space-y-4"
      >
        {(server) => <Row key={server.id} server={server} onGo={onGo} />}
      </Pages>
    </>
  );
}

function Row({ server, onGo }: { server: AdminServer } & AdminPageProps) {
  const { id, name, description, icon, owner, members } = server;
  return (
    <li className="flex items-center gap-3">
      <Avatar name={name} picture={icon} />
      <div className="min-w-0 grow">
        <p className="truncate font-medium">{name}</p>
        {description && <p className="line-clamp-2 break-words">{description}</p>}
        <p className="text-muted text-xs">
          {members === 1 ? '1 member' : `${members} members`}, owned by{' '}
          <button
            type="button"
            className="text-moonlight hover:underline"
            onClick={() => {
              onGo({ page: 'people', userId: owner.id });
            }}
          >
            {owner.name}
          </button>
          {server.openReports > 0 && `, ${openReports(server.openReports)}`}
        </p>
      </div>
      <Dialog
        trigger={
          <Button variant="danger" aria-label={`Delete ${name}`}>
            Delete
          </Button>
        }
        title={`Delete ${name}?`}
        description="Its channels and everything in them are deleted for everybody. This can’t be undone."
      >
        {(close) => (
          <ReasonForm
            path={`servers/${id}/delete`}
            submit="Delete server"
            hint="The owner gets it by mail."
            onDone={close}
          />
        )}
      </Dialog>
    </li>
  );
}

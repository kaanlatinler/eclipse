import { useState } from 'react';
import type { SelfUser } from '@eclipse/shared';
import { useQuery } from '@tanstack/react-query';
import { Avatar } from '../components/avatar.js';
import { Loadable } from '../components/loadable.js';
import { cn } from '../lib/cn.js';
import { AddServer, NoServers } from '../servers/add-server.js';
import { serversQuery } from '../servers/queries.js';
import { ServerScreen } from '../servers/server-screen.js';
import { AccountScreen } from './account-screen.js';

interface ShellProps {
  self: SelfUser;
  staysSignedIn: boolean;
}

/** The frame around everything for somebody who is signed in. */
export function Shell({ self, staysSignedIn }: ShellProps) {
  const [place, setPlace] = useState<{ account: true } | { serverId: string } | null>(null);
  const servers = useQuery(serversQuery);
  const inAccount = place !== null && 'account' in place;
  const chosen = place !== null && 'serverId' in place ? place.serverId : null;
  // The chosen server may be gone: deleted, or left.
  const serverId = (servers.data?.find(({ id }) => id === chosen) ?? servers.data?.[0])?.id;
  const open = (id: string) => {
    setPlace({ serverId: id });
  };
  return (
    <div className="grid h-screen grid-cols-[4.5rem_minmax(0,1fr)]">
      <nav aria-label="Servers" className="flex min-h-0 flex-col items-center py-4">
        <ul className="flex min-h-0 flex-col gap-3 overflow-y-auto px-3">
          {servers.data?.map(({ id, name }) => {
            const current = !inAccount && id === serverId;
            return (
              <li key={id}>
                <button
                  type="button"
                  aria-label={name}
                  title={name}
                  aria-current={current ? 'page' : undefined}
                  onClick={() => {
                    open(id);
                  }}
                  className={cn(
                    'block rounded-full border-2 border-transparent transition-colors',
                    current ? 'border-violet' : 'hover:border-line',
                  )}
                >
                  <Avatar name={name} className="size-11" />
                </button>
              </li>
            );
          })}
        </ul>
        <div className="pt-3">
          <AddServer onAdded={open} />
        </div>
        <button
          type="button"
          aria-label="Your account"
          title="Your account"
          aria-current={inAccount ? 'page' : undefined}
          onClick={() => {
            setPlace({ account: true });
          }}
          className={cn(
            'mt-auto rounded-full border-2 border-transparent',
            inAccount ? 'border-violet' : 'hover:border-line',
          )}
        >
          <Avatar name={self.displayName} color={self.accentColor} className="size-11" />
        </button>
      </nav>
      <main className="min-h-0 overflow-hidden">
        {inAccount ? (
          <AccountScreen self={self} staysSignedIn={staysSignedIn} />
        ) : (
          <Loadable query={servers} what="your servers">
            {() =>
              serverId ? (
                <ServerScreen key={serverId} serverId={serverId} self={self} />
              ) : (
                <NoServers onAdded={open} />
              )
            }
          </Loadable>
        )}
      </main>
    </div>
  );
}

import type { Server } from '@eclipse/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from '../components/button.js';
import { Loadable } from '../components/loadable.js';
import { bansQuery, change, serverPath } from './queries.js';

export function BansPage({ server }: { server: Server }) {
  const bans = useQuery(bansQuery(server.id));
  const lift = useMutation({
    mutationFn: (userId: string) =>
      change(server.id, 'DELETE', `${serverPath(server.id)}/bans/${userId}`),
  });
  return (
    <Loadable query={bans} what="bans">
      {(list) =>
        list.length === 0 ? (
          <p className="text-muted">Nobody is banned.</p>
        ) : (
          <>
            {lift.isError && (
              <p role="alert" className="text-flare mb-3">
                {lift.error.message}
              </p>
            )}
            <ul aria-label="Banned people" className="space-y-3">
              {list.map((ban) => (
                <li key={ban.userId} className="flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{ban.username}</p>
                    <p className="text-muted break-words">{ban.reason ?? 'No reason given'}</p>
                  </div>
                  <Button
                    variant="quiet"
                    disabled={lift.isPending}
                    aria-label={`Lift the ban of ${ban.username}`}
                    onClick={() => {
                      lift.mutate(ban.userId);
                    }}
                  >
                    Lift ban
                  </Button>
                </li>
              ))}
            </ul>
          </>
        )
      }
    </Loadable>
  );
}

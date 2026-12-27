import { useState } from 'react';
import type { SelfUser } from '@eclipse/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Flag, type LucideIcon, ScrollText, Server, UsersRound } from 'lucide-react';
import { Badge } from '../components/badge.js';
import { cn } from '../lib/cn.js';
import { AccountPage } from './account-page.js';
import { AuditLogPage } from './audit-log-page.js';
import { PeoplePage } from './people-page.js';
import { reportsQuery } from './queries.js';
import { ReportsPage } from './reports-page.js';
import { ServersPage } from './servers-page.js';

/** Where in the administration somebody is. A person narrows it to what concerns them. */
export type AdminPlace =
  | { page: 'reports'; userId?: string }
  | { page: 'people'; userId?: string }
  | { page: 'servers'; name?: string }
  | { page: 'log'; userId?: string };
export interface AdminPageProps {
  onGo: (place: AdminPlace) => void;
}

const PAGES: { id: AdminPlace['page']; title: string; Icon: LucideIcon }[] = [
  { id: 'reports', title: 'Reports', Icon: Flag },
  { id: 'people', title: 'People', Icon: UsersRound },
  { id: 'servers', title: 'Servers', Icon: Server },
  { id: 'log', title: 'Audit log', Icon: ScrollText },
];

/**
 * For the people who run Eclipse. That others never see it is a courtesy: the API refuses them
 * every one of its requests.
 */
export function AdministrationScreen({ self }: { self: SelfUser }) {
  const [at, setAt] = useState<AdminPlace>({ page: 'reports' });
  const waiting = useInfiniteQuery(reportsQuery({ open: true }));
  const hasReports = (waiting.data?.pages[0]?.items.length ?? 0) > 0;
  const about = 'userId' in at ? at.userId : undefined;
  const title = PAGES.find(({ id }) => id === at.page)?.title;
  return (
    <div className="grid h-full grid-cols-[15rem_minmax(0,1fr)]">
      <aside className="bg-penumbra overflow-y-auto py-5">
        <h1 className="px-5 pb-4 text-base font-semibold">Administration</h1>
        <nav aria-label="Administration" className="space-y-0.5 px-2">
          {PAGES.map(({ id, title: name, Icon }) => (
            <button
              key={id}
              type="button"
              aria-label={id === 'reports' && hasReports ? `${name}, some are open` : name}
              aria-current={at.page === id ? 'page' : undefined}
              onClick={() => {
                setAt({ page: id });
              }}
              className={cn(
                'text-muted hover:text-moonlight flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left font-medium',
                at.page === id && 'bg-raised text-moonlight',
              )}
            >
              <Icon size={16} aria-hidden />
              <span className="grow">{name}</span>
              <Badge count={0} shown={id === 'reports' && hasReports} />
            </button>
          ))}
        </nav>
      </aside>
      <div className="overflow-y-auto">
        <div className="mx-auto max-w-190 px-8 py-10">
          {at.page === 'people' && about ? (
            <AccountPage key={about} userId={about} selfId={self.id} onGo={setAt} />
          ) : (
            <>
              <h2 className="mb-6 text-2xl font-semibold tracking-tight">{title}</h2>
              {at.page === 'reports' && <ReportsPage key={about} userId={about} onGo={setAt} />}
              {at.page === 'people' && <PeoplePage onGo={setAt} />}
              {at.page === 'servers' && <ServersPage key={at.name} name={at.name} onGo={setAt} />}
              {at.page === 'log' && <AuditLogPage key={about} userId={about} onGo={setAt} />}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

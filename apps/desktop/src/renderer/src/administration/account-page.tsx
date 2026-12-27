import type { ReactNode } from 'react';
import type { AdminUserDetail } from '@eclipse/shared';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { Avatar } from '../components/avatar.js';
import { Button } from '../components/button.js';
import { Confirm } from '../components/confirm.js';
import { Dialog } from '../components/dialog.js';
import { Loadable } from '../components/loadable.js';
import { when } from '../moderation/labels.js';
import { LogEntry } from '../moderation/log-page.js';
import type { AdminPageProps } from './administration-screen.js';
import { ACCOUNT_LABELS, openReports } from './people-page.js';
import { administer, adminUserQuery } from './queries.js';
import { ReasonForm } from './reason-form.js';

interface AccountPageProps extends AdminPageProps {
  userId: string;
  selfId: string;
}

export function AccountPage({ userId, selfId, onGo }: AccountPageProps) {
  const user = useQuery(adminUserQuery(userId));
  return (
    <>
      <Button
        variant="link"
        className="mb-6"
        onClick={() => {
          onGo({ page: 'people' });
        }}
      >
        <ArrowLeft size={16} aria-hidden />
        All people
      </Button>
      <Loadable query={user} what="the account">
        {(data) => <Account user={data} selfId={selfId} onGo={onGo} />}
      </Loadable>
    </>
  );
}

function Account({
  user,
  selfId,
  onGo,
}: { user: AdminUserDetail } & Omit<AccountPageProps, 'userId'>) {
  const { id, name, username, accentColor, avatar, bio, customStatus, status, admin } = user;
  return (
    <>
      <header className="flex items-center gap-4">
        <Avatar
          name={name}
          color={accentColor}
          picture={avatar}
          className="size-16 shrink-0 text-xl"
        />
        <div className="min-w-0">
          <h2 className="truncate text-2xl font-semibold tracking-tight">{name}</h2>
          <p className="text-muted truncate select-text">@{username}</p>
        </div>
      </header>
      {customStatus && <p className="mt-4 break-words select-text">{customStatus}</p>}
      {bio && <p className="text-muted mt-3 break-words whitespace-pre-wrap select-text">{bio}</p>}
      <dl className="mt-6 grid grid-cols-[10rem_1fr] gap-y-2">
        <Fact name="Account">
          {ACCOUNT_LABELS[status]}
          {admin && ', administrator'}
        </Fact>
        <Fact name="Since">{when(user.createdAt)}</Fact>
        <Fact name="Servers">
          In {user.serversJoined}, owns {user.serversOwned}
        </Fact>
        <Fact name="Reports">{openReports(user.openReports)}</Fact>
      </dl>
      <div className="mt-6 flex flex-wrap gap-2.5">
        <Button
          variant="quiet"
          onClick={() => {
            onGo({ page: 'reports', userId: id });
          }}
        >
          Reports about them
        </Button>
        <Button
          variant="quiet"
          onClick={() => {
            onGo({ page: 'log', userId: id });
          }}
        >
          What they did
        </Button>
        {status === 'SUSPENDED' ? (
          <Confirm
            trigger={<Button>End suspension</Button>}
            title={`Let ${name} back in?`}
            description="They can sign in again, and are told by mail."
            action="End suspension"
            onConfirm={() => administer(`users/${id}/reinstate`)}
          />
        ) : (
          status !== 'DELETED' &&
          !admin &&
          id !== selfId && (
            <Dialog
              trigger={<Button variant="danger">Suspend account</Button>}
              title={`Suspend ${name}?`}
              description="They’re signed out everywhere and can’t sign in until you end it. What they wrote stays."
            >
              {(close) => (
                <ReasonForm
                  path={`users/${id}/suspend`}
                  submit="Suspend account"
                  hint="They get it by mail. It also stays in their history."
                  onDone={close}
                />
              )}
            </Dialog>
          )
        )}
      </div>
      {user.history.length > 0 && (
        <section aria-label="History" className="mt-10">
          <h3 className="mb-2 text-base font-semibold">History</h3>
          <ul>
            {user.history.map((entry) => (
              <LogEntry
                key={entry.id}
                entry={entry}
                onPerson={(userId) => {
                  onGo({ page: 'people', userId });
                }}
              />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted">{name}</dt>
      <dd>{children}</dd>
    </>
  );
}

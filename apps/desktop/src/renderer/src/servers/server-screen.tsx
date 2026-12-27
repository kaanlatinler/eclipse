import { useState } from 'react';
import { ChannelView } from '../messages/channel-view.js';
import { ErrorCode, type Permission, type SelfUser, type Server } from '@eclipse/shared';
import { useQuery } from '@tanstack/react-query';
import { Loadable } from '../components/loadable.js';
import { ApiError } from '../lib/api.js';
import { cn } from '../lib/cn.js';
import { BansPage } from './bans-page.js';
import { ChannelList, inOrder, isWritten } from './channel-list.js';
import { ChannelsPage } from './channels-page.js';
import { InvitationsPage } from './invitations-page.js';
import { MembersPage } from './members-page.js';
import { serverQuery } from './queries.js';
import { RolesPage } from './roles-page.js';
import { SettingsPage } from './settings-page.js';

const PAGES = [
  { id: 'members', title: 'Members' },
  { id: 'channels', title: 'Channels', needs: ['MANAGE_CHANNELS', 'MANAGE_ROLES'] },
  { id: 'roles', title: 'Roles', needs: ['MANAGE_ROLES'] },
  { id: 'invitations', title: 'Invitations', needs: ['MANAGE_INVITATIONS'] },
  { id: 'bans', title: 'Bans', needs: ['BAN_MEMBERS'] },
  { id: 'settings', title: 'Server settings' },
] as const satisfies { id: string; title: string; needs?: Permission[] }[];
type PageId = (typeof PAGES)[number]['id'];

export function ServerScreen({ serverId, self }: { serverId: string; self: SelfUser }) {
  const server = useQuery(serverQuery(serverId));
  if (server.error instanceof ApiError && server.error.code === ErrorCode.NOT_FOUND) {
    return (
      <div className="p-12">
        <h1 className="text-3xl font-semibold tracking-tight">You’re not in this server</h1>
        <p className="text-muted mt-2 text-base">
          It was deleted, or you left or were removed. Pick another one on the left.
        </p>
      </div>
    );
  }
  return (
    <Loadable query={server} what="the server">
      {(data) => <Loaded server={data} self={self} />}
    </Loadable>
  );
}

function Loaded({ server, self }: { server: Server; self: SelfUser }) {
  const [chosen, setChosen] = useState<
    { page: PageId } | { channelId: string; messageId?: string } | null
  >(null);
  const isOwner = server.ownerId === self.id;
  const pages = PAGES.filter(
    (page) => !('needs' in page) || page.needs.some((name) => server.permissions.includes(name)),
  );
  // A right may be gone since the page was chosen.
  const written = inOrder(server.channels).filter(isWritten);
  const channelId = chosen && 'channelId' in chosen ? chosen.channelId : null;
  const wantsPage = chosen !== null && 'page' in chosen;
  // A channel may be gone as well. Then the first one takes its place.
  const channel = wantsPage
    ? undefined
    : (written.find(({ id }) => id === channelId) ?? written[0]);
  const page = channel
    ? null
    : (pages.find(({ id }) => wantsPage && id === chosen.page) ?? PAGES[0]);
  const openChannel = (id: string, messageId?: string) => {
    setChosen({ channelId: id, ...(messageId && { messageId }) });
  };
  const arriveAt = chosen && 'messageId' in chosen ? (chosen.messageId ?? null) : null;
  return (
    <div className="grid h-full grid-cols-[15rem_minmax(0,1fr)]">
      <aside className="bg-penumbra flex min-h-0 flex-col overflow-y-auto py-5">
        <h1 className="truncate px-5 pb-4 text-base font-semibold">{server.name}</h1>
        <div className="px-2">
          <ChannelList
            channels={server.channels}
            openId={channel?.id ?? null}
            onOpen={openChannel}
          />
        </div>
        <nav aria-label="Server" className="border-line mx-2 mt-5 border-t pt-4">
          {pages.map(({ id, title }) => (
            <button
              key={id}
              type="button"
              aria-current={id === page?.id ? 'page' : undefined}
              onClick={() => {
                setChosen({ page: id });
              }}
              className={cn(
                'text-muted hover:text-moonlight block w-full rounded-lg px-3 py-1.5 text-left',
                id === page?.id && 'bg-raised text-moonlight font-medium',
              )}
            >
              {title}
            </button>
          ))}
        </nav>
      </aside>
      {channel && (
        <ChannelView
          key={channel.id}
          server={server}
          channel={channel}
          self={self}
          arriveAt={arriveAt}
          onOpenChannel={openChannel}
        />
      )}
      {page && (
        <div className="overflow-y-auto">
          <div className="mx-auto max-w-170 px-8 py-10">
            <h2 className="mb-6 text-2xl font-semibold tracking-tight">{page.title}</h2>
            {page.id === 'members' && <MembersPage server={server} selfId={self.id} />}
            {page.id === 'channels' && <ChannelsPage server={server} />}
            {page.id === 'roles' && <RolesPage server={server} isOwner={isOwner} />}
            {page.id === 'invitations' && <InvitationsPage server={server} />}
            {page.id === 'bans' && <BansPage server={server} />}
            {page.id === 'settings' && <SettingsPage server={server} isOwner={isOwner} />}
          </div>
        </div>
      )}
    </div>
  );
}

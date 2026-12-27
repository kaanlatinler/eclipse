import { useState } from 'react';
import {
  canWrite,
  type Channel,
  ErrorCode,
  type Permission,
  type SelfUser,
  type Server,
} from '@eclipse/shared';
import { useQuery } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import { Dialog } from '../components/dialog.js';
import { IconButton } from '../components/icon-button.js';
import { Loadable } from '../components/loadable.js';
import { ApiError } from '../lib/api.js';
import { cn } from '../lib/cn.js';
import { type Place, PlaceView } from '../messages/place-view.js';
import { NotifyAbout } from '../social/notify-about.js';
import { BansPage } from './bans-page.js';
import { CHANNEL_TYPES, ChannelList, inOrder, isWritten } from './channel-list.js';
import { ChannelsPage } from './channels-page.js';
import { InvitationsPage } from './invitations-page.js';
import { MembersPage } from './members-page.js';
import { serverPath, serverQuery } from './queries.js';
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

interface ServerScreenProps {
  serverId: string;
  self: SelfUser;
  /** Where in the server the person wants to go. */
  arrival: Arrival | null;
}
interface Arrival {
  channelId: string;
  messageId?: string;
}

export function ServerScreen({ serverId, self, arrival }: ServerScreenProps) {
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
      {(data) => <Loaded server={data} self={self} arrival={arrival} />}
    </Loadable>
  );
}

function Loaded({
  server,
  self,
  arrival,
}: Omit<ServerScreenProps, 'serverId'> & { server: Server }) {
  const [chosen, setChosen] = useState<{ page: PageId } | Arrival | null>(arrival);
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
        <PlaceView
          key={channel.id}
          place={placeOf(server, channel)}
          self={self}
          arriveAt={arriveAt}
          onOpenPlace={openChannel}
        >
          <Dialog
            trigger={<IconButton label="Channel notifications" Icon={Bell} />}
            title={`Notifications in ${channel.name}`}
          >
            <NotifyAbout kind="CHANNEL" targetId={channel.id} />
          </Dialog>
        </PlaceView>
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

function placeOf(server: Server, channel: Channel): Place {
  const { id, name, description, type, permissions } = channel;
  const { Icon, label } = CHANNEL_TYPES[type];
  const write = canWrite(type, new Set(permissions));
  const manage = permissions.includes('MANAGE_MESSAGES');
  return {
    id,
    name,
    description,
    Icon,
    iconLabel: label,
    rights: { write, manage, pin: manage, attach: write && permissions.includes('ATTACH_FILES') },
    beginning: `This is where ${name} begins.`,
    readOnly: 'You can read this channel, but not write in it.',
    search: {
      name: server.name,
      path: `${serverPath(server.id)}/search`,
      channels: server.channels,
    },
    people: { serverId: server.id },
  };
}

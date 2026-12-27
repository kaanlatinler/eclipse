import { useState } from 'react';
import {
  canWrite,
  type Channel,
  ErrorCode,
  type Permission,
  type SelfUser,
  type Server,
} from '@eclipse/shared';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Bell, Volume2 } from 'lucide-react';
import { Badge } from '../components/badge.js';
import { Dialog } from '../components/dialog.js';
import { IconButton } from '../components/icon-button.js';
import { Loadable } from '../components/loadable.js';
import { ApiError } from '../lib/api.js';
import { cn } from '../lib/cn.js';
import { neighbour, useShortcut } from '../lib/shortcuts.js';
import { type Place, PlaceView } from '../messages/place-view.js';
import { LogPage } from '../moderation/log-page.js';
import { serverReportsQuery } from '../moderation/queries.js';
import { ReportsPage } from '../moderation/reports-page.js';
import { NotifyAbout } from '../social/notify-about.js';
import { voiceQuery } from '../voice/queries.js';
import { Stage } from '../voice/stage.js';
import { join } from '../voice/voice.js';
import { BansPage } from './bans-page.js';
import { CHANNEL_TYPES, ChannelList, inOrder, isWritten } from './channel-list.js';
import { ChannelsPage } from './channels-page.js';
import { InvitationsPage } from './invitations-page.js';
import { MembersPanel } from './members-panel.js';
import { MembersPage } from './members-page.js';
import { serverPath, serverQuery } from './queries.js';
import { Occupants } from './occupants.js';
import { RolesPage } from './roles-page.js';
import { SettingsPage } from './settings-page.js';

const PAGES = [
  { id: 'members', title: 'Members' },
  { id: 'channels', title: 'Channels', needs: ['MANAGE_CHANNELS', 'MANAGE_ROLES'] },
  { id: 'roles', title: 'Roles', needs: ['MANAGE_ROLES'] },
  { id: 'invitations', title: 'Invitations', needs: ['MANAGE_INVITATIONS'] },
  { id: 'reports', title: 'Reports', inChannels: 'MANAGE_MESSAGES' },
  { id: 'bans', title: 'Bans', needs: ['BAN_MEMBERS'] },
  { id: 'log', title: 'Moderation log', needs: ['BAN_MEMBERS', 'MANAGE_SERVER'] },
  { id: 'settings', title: 'Server settings' },
] as const satisfies {
  id: string;
  title: string;
  /** Any of these. */
  needs?: Permission[];
  /** In any channel. */
  inChannels?: Permission;
}[];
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
  const pages = PAGES.filter((page) => {
    if ('needs' in page) return page.needs.some((name) => server.permissions.includes(name));
    if (!('inChannels' in page)) return true;
    return server.channels.some(({ permissions }) => permissions.includes(page.inChannels));
  });
  const { data: waiting } = useInfiniteQuery({
    ...serverReportsQuery(server.id, true),
    enabled: pages.some(({ id }) => id === 'reports'),
  });
  const hasReports = (waiting?.pages[0]?.items.length ?? 0) > 0;
  const { data: voice } = useQuery(voiceQuery(server.id));
  const membersIn = (id: string) => voice?.find(({ channelId }) => channelId === id)?.members ?? [];
  // A right may be gone since the page was chosen.
  const ordered = inOrder(server.channels).filter(({ type }) => type !== 'CATEGORY');
  const written = ordered.filter(isWritten);
  const channelId = chosen && 'channelId' in chosen ? chosen.channelId : null;
  const wantsPage = chosen !== null && 'page' in chosen;
  // A channel may be gone as well. Then the first one takes its place.
  const channel = wantsPage
    ? undefined
    : (ordered.find(({ id }) => id === channelId) ?? written[0]);
  const page = channel
    ? null
    : (pages.find(({ id }) => wantsPage && id === chosen.page) ?? PAGES[0]);
  const openChannel = (id: string, messageId?: string) => {
    setChosen({ channelId: id, ...(messageId && { messageId }) });
  };
  const step = (by: 1 | -1) => () => {
    const next = neighbour(written, ({ id }) => id === channel?.id, by);
    if (next) openChannel(next.id);
  };
  useShortcut('previousPlace', step(-1));
  useShortcut('nextPlace', step(1));
  const arriveAt = chosen && 'messageId' in chosen ? (chosen.messageId ?? null) : null;
  return (
    <div className="grid h-full grid-cols-[15rem_minmax(0,1fr)]">
      <aside className="bg-penumbra flex min-h-0 flex-col overflow-y-auto py-5">
        <h1 className="truncate px-5 pb-4 text-base font-semibold">{server.name}</h1>
        <div className="px-2">
          <ChannelList
            channels={server.channels}
            openId={channel?.id ?? null}
            onOpen={(opened) => {
              openChannel(opened.id);
              if (opened.type === 'VOICE' && opened.permissions.includes('CONNECT')) {
                join({ id: opened.id, serverId: server.id, name: opened.name });
              }
            }}
          >
            {({ id }) => (
              <Occupants channelId={id} members={membersIn(id)} server={server} selfId={self.id} />
            )}
          </ChannelList>
        </div>
        <nav aria-label="Server" className="border-line mx-2 mt-5 border-t pt-4">
          {pages.map(({ id, title }) => (
            <button
              key={id}
              type="button"
              aria-label={id === 'reports' && hasReports ? `${title}, some are open` : title}
              aria-current={id === page?.id ? 'page' : undefined}
              onClick={() => {
                setChosen({ page: id });
              }}
              className={cn(
                'text-muted hover:text-moonlight flex w-full items-center justify-between rounded-lg px-3 py-1.5 text-left',
                id === page?.id && 'bg-raised text-moonlight font-medium',
              )}
            >
              {title}
              <Badge count={0} shown={id === 'reports' && hasReports} />
            </button>
          ))}
        </nav>
      </aside>
      {channel?.type === 'VOICE' && (
        <section aria-label={channel.name} className="flex min-h-0 min-w-0 flex-col">
          <header className="border-line flex h-14 shrink-0 items-center gap-2.5 border-b px-5">
            <Volume2 size={18} className="text-muted shrink-0" aria-label="Voice" />
            <h2 className="min-w-0 truncate text-base font-semibold" title={channel.name}>
              {channel.name}
            </h2>
            <p className="text-muted min-w-0 truncate">{channel.description}</p>
          </header>
          <Stage
            key={channel.id}
            place={{ id: channel.id, serverId: server.id, name: channel.name }}
            members={membersIn(channel.id)}
            self={self}
            closedBecause={
              channel.permissions.includes('CONNECT')
                ? null
                : 'You can see this channel, but not join it.'
            }
          />
        </section>
      )}
      {channel && isWritten(channel) && (
        <PlaceView
          key={channel.id}
          place={placeOf(server, channel)}
          self={self}
          arriveAt={arriveAt}
          onOpenPlace={openChannel}
          members={(close) => <MembersPanel server={server} onClose={close} />}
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
            {page.id === 'reports' && <ReportsPage server={server} onOpen={openChannel} />}
            {page.id === 'log' && <LogPage server={server} />}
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

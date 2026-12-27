import { useEffect, useState } from 'react';
import type { SelfUser, UnreadPlace } from '@eclipse/shared';
import type { AppInfo } from '../../../shared/ipc.js';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Search, Shield } from 'lucide-react';
import { AdministrationScreen } from '../administration/administration-screen.js';
import { Avatar } from '../components/avatar.js';
import { Badge } from '../components/badge.js';
import { ErrorBoundary } from '../components/error-boundary.js';
import { EclipseMark } from '../components/eclipse-mark.js';
import { IconButton } from '../components/icon-button.js';
import { Loadable } from '../components/loadable.js';
import { Tooltip } from '../components/tooltip.js';
import { cn } from '../lib/cn.js';
import { startLive, useLive } from '../lib/live.js';
import { go, useNavigation } from '../lib/navigation.js';
import { keysOf, neighbour, SHORTCUTS, useShortcut, watchShortcuts } from '../lib/shortcuts.js';
import { unreadQuery } from '../messages/queries.js';
import { AddServer, LinkedInvitation, NoServers } from '../servers/add-server.js';
import { serversQuery } from '../servers/queries.js';
import { ServerScreen } from '../servers/server-screen.js';
import { HomeScreen } from '../social/home-screen.js';
import { ProfileDialog } from '../social/profile.js';
import {
  friendsQuery,
  levelsQuery,
  notificationsQuery,
  settingsQuery,
  useMuted,
} from '../social/queries.js';
import { Ringing } from '../voice/ringing.js';
import { VoiceBar } from '../voice/voice-bar.js';
import { toggleDeafened, toggleMuted } from '../voice/voice.js';
import { AccountScreen } from './account-screen.js';
import { PartFailure } from './failure.js';
import { Onboarding } from './onboarding.js';
import { ShortcutList } from './shortcut-list.js';
import { Switcher } from './switcher.js';

interface ShellProps {
  self: SelfUser;
  info: AppInfo;
}

/** The frame around everything for somebody who is signed in. */
export function Shell({ self, info }: ShellProps) {
  const { at, visit } = useNavigation();
  const servers = useQuery(serversQuery);
  // Needed from the start: they decide what may interrupt the person.
  const settings = useQuery(settingsQuery);
  useQuery(levelsQuery);
  const { data: people } = useQuery(friendsQuery);
  const offline = useLive(({ connected }) => connected === false);
  const { id: selfId } = self;
  useEffect(() => startLive(selfId), [selfId]);
  const { data: unread = [] } = useQuery(unreadQuery);
  const notifications = useInfiniteQuery(notificationsQuery).data?.pages[0]?.unread ?? 0;
  const isMuted = useMuted();
  const loud = unread.filter((entry) => !isMuted(entry));
  const count = (entries: UnreadPlace[]) => entries.reduce((sum, entry) => sum + entry.mentions, 0);
  const between = count(loud.filter(({ serverId }) => serverId === null));
  const requests = people?.requests.filter(({ incoming }) => incoming).length ?? 0;
  const atHome = Math.min(100, between + Math.max(notifications, requests));
  // What the icon of the app shows: everything that is meant for this person.
  const forMe = atHome + count(loud.filter(({ serverId }) => serverId !== null));
  useEffect(() => {
    void window.eclipse.setUnread(forMe);
  }, [forMe]);
  useEffect(() => () => void window.eclipse.setUnread(0), []);
  // Somebody may stop being an administrator while they look at it.
  const inAdministration = at?.to === 'administration' && self.platformRole === 'ADMIN';
  const home =
    at !== null && at.to !== 'account' && at.to !== 'administration' && at.to !== 'server'
      ? at
      : null;
  const inAccount = at?.to === 'account';
  const chosen = at?.to === 'server' ? at : null;
  // The chosen server may be gone: deleted, or left.
  const serverId = (servers.data?.find(({ id }) => id === chosen?.id) ?? servers.data?.[0])?.id;
  const arrival =
    chosen?.channelId && chosen.id === serverId
      ? { channelId: chosen.channelId, ...(chosen.messageId && { messageId: chosen.messageId }) }
      : null;
  const open = (id: string) => {
    go({ to: 'server', id });
  };
  const density = settings.data?.density;
  useEffect(() => {
    document.documentElement.dataset['density'] = density?.toLowerCase();
  }, [density]);

  const [overlay, setOverlay] = useState<'switcher' | 'help' | null>(null);
  const closeOverlay = () => {
    setOverlay(null);
  };
  useEffect(watchShortcuts, []);
  useShortcut('switcher', () => {
    setOverlay('switcher');
  });
  useShortcut('help', () => {
    setOverlay('help');
  });
  useShortcut('settings', () => {
    go({ to: 'account' });
  });
  useShortcut('mute', toggleMuted);
  useShortcut('deafen', toggleDeafened);
  const toServer = (step: 1 | -1) => () => {
    const inServer = !home && !inAccount && !inAdministration;
    const next = neighbour(servers.data ?? [], ({ id }) => inServer && id === serverId, step);
    if (next) open(next.id);
  };
  useShortcut('previousServer', toServer(-1));
  useShortcut('nextServer', toServer(1));

  // Not yet known whether this is somebody new. Everything else is loading in the meantime.
  if (settings.isPending) return <div className="h-screen" />;
  if (settings.data?.onboarded === false) return <Onboarding self={self} />;
  return (
    <div className="grid h-screen grid-cols-[4.5rem_minmax(0,1fr)] grid-rows-[minmax(0,1fr)_auto]">
      <nav aria-label="Servers" className="flex min-h-0 flex-col items-center py-4">
        <div className="border-line relative mb-3 border-b pb-3">
          <Tooltip label="Home" side="right">
            <button
              type="button"
              aria-label={atHome > 0 ? `Home, ${atHome} new` : 'Home'}
              aria-current={home ? 'page' : undefined}
              onClick={() => {
                go({ to: 'friends' });
              }}
              className={cn(
                'bg-penumbra grid size-12 place-items-center rounded-full border-2 border-transparent transition-colors',
                home ? 'border-violet' : 'hover:border-line',
              )}
            >
              <EclipseMark phase="approaching" className="w-9" />
            </button>
          </Tooltip>
          <Badge
            count={atHome}
            shown={atHome > 0}
            className="outline-umbra absolute right-0 bottom-3 outline-3"
          />
        </div>
        <ul className="flex min-h-0 flex-col gap-3 overflow-y-auto px-3">
          {servers.data?.map(({ id, name, icon }) => {
            const current = !inAccount && !inAdministration && !home && id === serverId;
            const news = loud.filter((entry) => entry.serverId === id);
            return (
              <li key={id} className="relative">
                <Tooltip label={name} side="right">
                  <button
                    type="button"
                    aria-label={news.length > 0 ? `${name}, unread` : name}
                    aria-current={current ? 'page' : undefined}
                    onClick={() => {
                      open(id);
                    }}
                    className={cn(
                      'block rounded-full border-2 border-transparent transition-colors',
                      current ? 'border-violet' : 'hover:border-line',
                    )}
                  >
                    <Avatar name={name} picture={icon} className="size-11" />
                  </button>
                </Tooltip>
                <Badge
                  count={count(news)}
                  shown={news.length > 0}
                  className="outline-umbra absolute right-0 bottom-0 outline-3"
                />
              </li>
            );
          })}
        </ul>
        <div className="pt-3">
          <AddServer onAdded={open} />
        </div>
        <IconButton
          label={`Go to (${keysOf(SHORTCUTS.switcher.keys).join(' ')})`}
          aria-label="Go to"
          Icon={Search}
          className="mt-auto mb-3 size-11 shrink-0 rounded-full"
          onClick={() => {
            setOverlay('switcher');
          }}
        />
        {self.platformRole === 'ADMIN' && (
          <Tooltip label="Administration" side="right">
            <button
              type="button"
              aria-label="Administration"
              aria-current={inAdministration ? 'page' : undefined}
              onClick={() => {
                go({ to: 'administration' });
              }}
              className={cn(
                'text-muted hover:text-moonlight mb-3 grid size-11 shrink-0 place-items-center rounded-full border-2 border-transparent',
                inAdministration ? 'border-violet text-moonlight' : 'hover:bg-line',
              )}
            >
              <Shield size={18} aria-hidden />
            </button>
          </Tooltip>
        )}
        <Tooltip label="Your account" side="right">
          <button
            type="button"
            aria-label="Your account"
            aria-current={inAccount ? 'page' : undefined}
            onClick={() => {
              go({ to: 'account' });
            }}
            className={cn(
              'shrink-0 rounded-full border-2 border-transparent',
              inAccount ? 'border-violet' : 'hover:border-line',
            )}
          >
            <Avatar
              name={self.displayName}
              color={self.accentColor}
              picture={self.avatar}
              className="size-11"
            />
          </button>
        </Tooltip>
      </nav>
      <main className="relative min-h-0 overflow-hidden">
        {offline && (
          <p
            role="status"
            className="bg-raised border-line absolute top-3 left-1/2 z-20 -translate-x-1/2 rounded-full border px-4 py-1.5 shadow-lg"
          >
            Reconnecting. New messages appear as soon as you’re back.
          </p>
        )}
        <ErrorBoundary resetKey={visit} fallback={(retry) => <PartFailure onRetry={retry} />}>
          {inAccount ? (
            <AccountScreen self={self} info={info} />
          ) : inAdministration ? (
            <AdministrationScreen self={self} />
          ) : home ? (
            <HomeScreen at={home} self={self} />
          ) : (
            <Loadable query={servers} what="your servers">
              {() =>
                serverId ? (
                  <ServerScreen
                    key={arrival ? `${serverId} ${visit}` : serverId}
                    serverId={serverId}
                    self={self}
                    arrival={arrival}
                  />
                ) : (
                  <NoServers onAdded={open} />
                )
              }
            </Loadable>
          )}
        </ErrorBoundary>
      </main>
      <VoiceBar />
      <Ringing selfId={self.id} />
      <LinkedInvitation onAdded={open} />
      <ProfileDialog />
      {overlay === 'switcher' && <Switcher selfId={selfId} onClose={closeOverlay} />}
      {overlay === 'help' && <ShortcutList onClose={closeOverlay} />}
    </div>
  );
}

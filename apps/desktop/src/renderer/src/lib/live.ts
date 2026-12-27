import {
  ackSchema,
  type ClientEvent,
  type ServerEvent,
  type ServerEventData,
  serverEvents,
  SOCKET_UNAUTHENTICATED,
} from '@eclipse/shared';
import { io } from 'socket.io-client';
import { create } from 'zustand';
import { discard, forgetDrafts } from '../messages/drafts.js';
import { addUnread, changeTimeline, forgetReading, unreadIn } from '../messages/queries.js';
import { insert, react, remove, type Timeline, update } from '../messages/timeline.js';
import { forgetNotifications, notifyOf, notifyOfMessage } from '../social/desktop-notifications.js';
import { closeProfile } from '../social/profile.js';
import {
  moveUp,
  isBlocked,
  forgetRefresh,
  refreshPeopleSoon,
  setPresence,
} from '../social/queries.js';
import { callsQuery, setVoiceChannel } from '../voice/queries.js';
import { forgetVoice, watchTalkKey } from '../voice/voice.js';
import { apiUrl, setSelf } from './api.js';
import { watchIdle } from './idle.js';
import { go } from './navigation.js';
import { queryClient } from './query-client.js';

const TYPING_MS = 6_000;
const TOKEN_CHECK_MS = 20_000;

/** Counting a reaction twice would be worse than missing one until the next look. */
const counted = (timeline: Timeline): Timeline => timeline;

type Typists = Record<string, string>;

export const useLive = create<{
  /** Null until the first attempt has succeeded or failed. */
  connected: boolean | null;
  /** Names by person, by place. */
  typing: Record<string, Typists>;
}>(() => ({ connected: null, typing: {} }));

/** The one live connection of the signed-in person. Returns how to end it. */
export function startLive(selfId: string): () => void {
  let stopped = false;
  let sentToken: string | null = null;
  /** The server did not accept the last token, whatever its expiry says. */
  let renew = false;
  let idle = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const typists = new Map<string, ReturnType<typeof setTimeout>>();

  const socket = io(apiUrl, {
    transports: ['websocket'],
    autoConnect: false,
    reconnectionDelay: 500,
    reconnectionDelayMax: 10_000,
    randomizationFactor: 0.5,
    auth: (send) => {
      // Asked for every attempt, because the last token may have expired since.
      void window.eclipse.getAccessToken({ renew }).then((token) => {
        renew = false;
        if (stopped) return;
        if (token.ok && token.data === null) {
          setSelf(null);
          return;
        }
        if (token.ok) sentToken = token.data;
        send({ token: sentToken });
      });
    },
  });
  /** Refusals in a row. */
  let refused = 0;
  const connectLater = (): void => {
    clearTimeout(retry);
    const wait = Math.min(1_000 * 2 ** refused, 60_000);
    retry = setTimeout(() => socket.connect(), wait * (1 + 2 * Math.random()));
  };

  socket.on('connect_error', ({ message }) => {
    useLive.setState({ connected: false });
    // Otherwise Socket.IO tries again by itself.
    if (socket.active) return;
    renew = message === SOCKET_UNAUTHENTICATED;
    connectLater();
    refused++;
  });
  socket.on('disconnect', (reason) => {
    useLive.setState({ connected: false, typing: {} });
    // The session ended, or the server restarts. A new token tells which.
    if (reason !== 'io server disconnect') return;
    renew = true;
    connectLater();
  });
  const renewal = setInterval(() => {
    if (!socket.connected) return;
    void window.eclipse.getAccessToken().then((token) => {
      if (!token.ok || !token.data || token.data === sentToken) return;
      sentToken = token.data;
      socket.emit('session:refresh' satisfies ClientEvent, { token: sentToken }, (ack: unknown) => {
        if (!ackSchema.safeParse(ack).data?.ok) console.warn('The connection was not extended');
      });
    });
  }, TOKEN_CHECK_MS);

  const on = <Event extends ServerEvent>(
    event: Event,
    handle: (data: ServerEventData<Event>) => void,
  ): void => {
    socket.on(event as string, (data: unknown) => {
      const parsed = serverEvents[event].safeParse(data);
      if (parsed.success) handle(parsed.data as ServerEventData<Event>);
      else console.error(`Received an invalid ${event} event`);
    });
  };
  const setTyping = (placeId: string, userId: string, name: string | null): void => {
    const key = `${placeId} ${userId}`;
    clearTimeout(typists.get(key));
    typists.delete(key);
    if (name) {
      typists.set(
        key,
        setTimeout(() => {
          setTyping(placeId, userId, null);
        }, TYPING_MS),
      );
    }
    useLive.setState(({ typing }) => {
      const { [userId]: before, ...others } = typing[placeId] ?? {};
      if (!before && !name) return {};
      return { typing: { ...typing, [placeId]: { ...others, ...(name && { [userId]: name }) } } };
    });
  };
  const invalidate = (...queryKey: string[]) => {
    void queryClient.invalidateQueries({ queryKey });
  };

  on('ready', () => {
    refused = 0;
    useLive.setState({ connected: true });
    // Whatever happened without a connection is not repeated, so it is read again.
    for (const key of [
      'servers',
      'server',
      'messages',
      'pins',
      'unread',
      'friends',
      'conversations',
      'user',
      'settings',
      'notifications',
      'notification-settings',
      'calls',
      'admin',
    ]) {
      invalidate(key);
    }
    if (idle) socket.emit('presence:idle' satisfies ClientEvent, { idle });
  });
  on('server:changed', ({ serverId }) => {
    invalidate('servers');
    invalidate('channels');
    invalidate('server', serverId);
    invalidate('unread');
  });
  on('message:created', (message) => {
    setTyping(message.placeId, message.author.id, null);
    changeTimeline(message.placeId, (timeline) => insert(timeline, message));
    if (message.author.id === selfId) discard(message.placeId, message.clientNonce);
    else if (!isBlocked(message.author.id)) {
      addUnread(message, selfId);
      notifyOfMessage(message, selfId);
    }
    if (!message.serverId && !isBlocked(message.author.id)) {
      moveUp(message.placeId, message.createdAt);
    }
  });
  on('message:updated', (message) => {
    changeTimeline(message.placeId, (timeline) => update(timeline, message));
    invalidate('pins', message.placeId);
  });
  on('message:deleted', ({ placeId, messageId }) => {
    changeTimeline(placeId, (timeline) => remove(timeline, messageId));
    invalidate('pins', placeId);
  });
  on('reaction:added', (reaction) => {
    changeTimeline(
      reaction.placeId,
      (timeline) => react(timeline, reaction, 1, reaction.userId === selfId),
      counted,
    );
  });
  on('reaction:removed', (reaction) => {
    changeTimeline(
      reaction.placeId,
      (timeline) => react(timeline, reaction, -1, reaction.userId === selfId),
      counted,
    );
  });
  on('typing:started', ({ placeId, userId, name }) => {
    if (userId !== selfId && !isBlocked(userId)) setTyping(placeId, userId, name);
  });
  on('read:updated', ({ placeId }) => {
    // This device clears its own mark first. If there still is one, another device did it.
    if (unreadIn(placeId)) invalidate('unread');
  });

  on('voice:changed', ({ serverId, ...channel }) => {
    setVoiceChannel(serverId, channel);
  });
  on('call:changed', () => {
    void queryClient.invalidateQueries({ queryKey: callsQuery.queryKey });
  });

  on('friends:changed', () => {
    refreshPeopleSoon();
  });
  on('conversation:changed', () => {
    invalidate('conversations');
    invalidate('unread');
    // A call goes with its conversation.
    invalidate('calls');
  });
  on('presence:changed', ({ userId, presence }) => {
    setPresence(userId, presence);
  });
  on('notification:created', (notification) => {
    invalidate('notifications');
    notifyOf(notification);
  });
  on('notifications:changed', () => {
    invalidate('notifications');
  });
  on('settings:changed', () => {
    invalidate('settings');
    invalidate('notification-settings');
  });
  on('reports:changed', ({ serverId }) => {
    if (serverId) invalidate('server', serverId, 'reports');
    else invalidate('admin');
  });
  const stopWatching = watchIdle((now) => {
    idle = now;
    socket.emit('presence:idle' satisfies ClientEvent, { idle });
  });

  const stopTalkKey = watchTalkKey();

  socket.connect();
  return () => {
    stopWatching();
    stopTalkKey();
    forgetVoice();
    stopped = true;
    clearTimeout(retry);
    clearInterval(renewal);
    for (const timer of typists.values()) clearTimeout(timer);
    socket.disconnect();
    socket.removeAllListeners();
    useLive.setState({ connected: null, typing: {} });
    forgetDrafts();
    forgetReading();
    forgetNotifications();
    closeProfile();
    forgetRefresh();
    go(null);
  };
}

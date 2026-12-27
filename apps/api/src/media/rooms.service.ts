import {
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import {
  type Call,
  ErrorCode,
  MAX_VOICE_MEMBERS,
  parseVoiceIdentity,
  type Permission,
  type VoiceChannel,
  voiceIdentity,
  type VoiceMember,
  type VoiceState,
  type VoiceTicket,
} from '@eclipse/shared';
import { type ParticipantInfo, TrackSource } from 'livekit-server-sdk';
import type { Auth } from '../auth/auth.decorators.js';
import { SessionService } from '../auth/session.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { ApiError } from '../http/api-error.js';
import { ModerationLogService } from '../moderation/moderation-log.service.js';
import {
  forbidden,
  PermissionService,
  requireOutranks,
  requirePermission,
} from '../permissions/permission.service.js';
import { type AccessListener, RealtimePublisher } from '../realtime/realtime.publisher.js';
import { ThrottleService } from '../throttle/throttle.service.js';
import { PERSON, presentPerson } from '../users/present-person.js';
import { CallsService } from './calls.service.js';
import { LiveKitService, type VoiceRights } from './livekit.service.js';
import { type Claim, type Occupant, type RoomName, RoomStore } from './room-store.service.js';

const JOIN = { name: 'voice-join', burst: 10, everyMs: 3_000 };
const STATE = { name: 'voice-state', burst: 20, everyMs: 500 };
const LEAVE = { name: 'voice-leave', burst: 20, everyMs: 1_000 };
const DECLINE = { name: 'call-decline', burst: 10, everyMs: 1_000 };
const READ = { name: 'voice-read', burst: 40, everyMs: 500 };
const TICK_MS = 1_000;
/** When somebody with a new ticket should have arrived. LiveKit usually says so earlier. */
const ARRIVAL_MS = 2_000;
/** How often to make sure that no room was forgotten. */
const SURVEY_MS = 30_000;
const RETRY_MS = 2_000;
const EVERYTHING: VoiceRights = { microphone: true, camera: true, screen: true };

/** Who may be in a room, with what they may send there, and whom to tell about it. */
interface Rules {
  rights: Map<string, VoiceRights>;
  serverId: string | null;
  limit: number;
  tell: (occupants: Occupant[]) => Promise<void>;
}

/**
 * Voice channels and calls. Somebody gets in with a ticket for LiveKit. From then on `inspect`
 * does everything: it asks LiveKit who is really there, removes whoever may not be, and tells the
 * others. It runs when LiveKit reports something, when anybody's access changes, and from time to
 * time in any case, so a lost message of either kind cannot keep a door open for long.
 */
@Injectable()
export class RoomsService implements OnApplicationBootstrap, OnModuleDestroy, AccessListener {
  private readonly logger = new Logger(RoomsService.name);
  private timer?: NodeJS.Timeout;
  private surveyTimer?: NodeJS.Timeout;
  private closed = false;
  private readonly working = new Set<Promise<void>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly store: RoomStore,
    private readonly livekit: LiveKitService,
    private readonly permissions: PermissionService,
    private readonly sessions: SessionService,
    private readonly calls: CallsService,
    private readonly log: ModerationLogService,
    private readonly throttle: ThrottleService,
    private readonly realtime: RealtimePublisher,
  ) {}

  onApplicationBootstrap(): void {
    this.realtime.onAccessChange(this);
    this.timer = setInterval(() => {
      this.work();
    }, TICK_MS).unref();
    this.survey();
    this.surveyTimer = setInterval(() => {
      this.survey();
    }, SURVEY_MS).unref();
  }

  async onModuleDestroy(): Promise<void> {
    this.closed = true;
    clearInterval(this.timer);
    clearInterval(this.surveyTimer);
    // What a look has found is stored before it is told, and nobody else would tell it.
    await Promise.all(this.working);
  }

  async joinChannel(auth: Auth, channelId: string, state: VoiceState): Promise<VoiceTicket> {
    await this.throttle.pace(JOIN, auth.userId);
    const { channel, permissions } = await this.permissions.forChannel(auth.userId, channelId);
    if (channel.type !== 'VOICE') throw new NotFoundException();
    if (!permissions.has('CONNECT')) throw forbidden('You can’t join this voice channel');
    const room: RoomName = `channel:${channelId}`;
    await this.store.belongsTo(room, channel.serverId);
    const limit = channel.userLimit ?? MAX_VOICE_MEMBERS;
    return this.letIn(auth, room, rightsFrom(permissions), limit, state);
  }

  /** Joins the call that is going on in a conversation, or starts one. */
  async joinCall(auth: Auth, conversationId: string, state: VoiceState): Promise<VoiceTicket> {
    await this.throttle.pace(JOIN, auth.userId);
    const call = await this.calls.open(auth.userId, conversationId);
    const { id } = call;
    const room: RoomName = `call:${id}`;
    // Whatever goes wrong from here on, the call does not stay open with nobody in it.
    await this.store.lookAt(room, ARRIVAL_MS);
    const allowed = await this.calls.allowed(id);
    if (!allowed?.memberIds.includes(auth.userId)) {
      await this.lookAt(room);
      throw forbidden('You can’t call this person');
    }
    const ticket = await this.letIn(auth, room, EVERYTHING, MAX_VOICE_MEMBERS, state);
    await this.calls.announce(call, conversationId);
    this.realtime.toUsers(allowed.memberIds, 'call:changed', { conversationId });
    return ticket;
  }

  private async letIn(
    auth: Auth,
    room: RoomName,
    rights: VoiceRights,
    limit: number,
    state: VoiceState,
  ): Promise<VoiceTicket> {
    const { userId, sessionId } = auth;
    if (!(await this.store.expect(room, userId, limit))) {
      throw new ApiError(HttpStatus.CONFLICT, ErrorCode.LIMIT_REACHED, 'This channel is full');
    }
    const before = await this.store.whereIs(userId);
    await this.store.putAt(userId, { room, sessionId, ...state });
    // They can only be in one place. In the same room it may be another device of theirs.
    if (before && before.room !== room) await this.store.unexpect(before.room, [userId]);
    if (before) await this.lookAt(before.room);
    // One more, for the moment in which somebody comes back before LiveKit noticed that they went.
    await this.livekit.open(room, MAX_VOICE_MEMBERS + 1);
    const identity = voiceIdentity(userId, sessionId);
    await this.store.keepPass(room, userId, identity);
    const ticket = await this.livekit.ticket(room, identity, rights);
    await this.store.lookAt(room, ARRIVAL_MS);
    return ticket;
  }

  /** Whatever this session is in. */
  async leave({ userId, sessionId }: Auth): Promise<void> {
    await this.throttle.pace(LEAVE, userId);
    const place = await this.store.whereIs(userId);
    if (place?.sessionId !== sessionId) return;
    await this.store.isNowhere(userId);
    await this.store.unexpect(place.room, [userId]);
    await this.livekit.remove(place.room, voiceIdentity(userId, sessionId));
    await this.lookAt(place.room);
  }

  async setState({ userId, sessionId }: Auth, state: VoiceState): Promise<void> {
    await this.throttle.pace(STATE, userId);
    const place = await this.store.whereIs(userId);
    if (place?.sessionId !== sessionId) throw new NotFoundException();
    await this.store.putAt(userId, { ...place, ...state });
    await this.lookAt(place.room);
  }

  /** Takes somebody out of a voice channel. They can come back, unless their rights say no. */
  async disconnect(userId: string, channelId: string, targetId: string): Promise<void> {
    const room: RoomName = `channel:${channelId}`;
    await this.throttle.pace(STATE, userId);
    const { channel, access } = await this.permissions.forChannel(userId, channelId);
    requirePermission(access, 'MANAGE_MEMBERS');
    const target = await this.permissions.forServer(targetId, channel.serverId);
    requireOutranks(access, target.rank);
    const place = await this.store.whereIs(targetId);
    if (place?.room !== room) throw new NotFoundException();
    await this.store.isNowhere(targetId);
    await this.store.unexpect(room, [targetId]);
    await this.livekit.remove(room, voiceIdentity(targetId, place.sessionId), { forGood: true });
    await this.log.record(
      {
        serverId: channel.serverId,
        actorId: userId,
        action: 'MEMBER_DISCONNECTED',
        targetUserId: targetId,
        channelId,
      },
      this.prisma,
    );
    await this.lookAt(room);
  }

  async decline(userId: string, callId: string): Promise<void> {
    await this.throttle.pace(DECLINE, userId);
    const conversationId = await this.calls.decline(userId, callId);
    if (!conversationId) return;
    this.realtime.toUsers([userId], 'call:changed', { conversationId });
    await this.lookAt(`call:${callId}`);
  }

  /** The voice channels of a server that somebody is in, as far as the person can see them. */
  async inServer(userId: string, serverId: string): Promise<VoiceChannel[]> {
    await this.throttle.pace(READ, userId);
    const access = await this.permissions.forServer(userId, serverId);
    const rooms = (await this.permissions.visibleChannels(access))
      .filter(({ channel }) => channel.type === 'VOICE')
      .map(({ channel }): RoomName => `channel:${channel.id}`);
    const found = [...(await this.store.occupants(rooms))].filter(([, all]) => all.length > 0);
    const present = await this.present(
      found.flatMap(([, all]) => all),
      serverId,
    );
    return found.map(([room, all]) => ({ channelId: idOf(room), members: present(all) }));
  }

  async callsOf(userId: string): Promise<Call[]> {
    await this.throttle.pace(READ, userId);
    const calls = await this.calls.list(userId);
    const all = await this.store.occupants(calls.map(({ id }): RoomName => `call:${id}`));
    const present = await this.present([...all.values()].flat(), null);
    return calls.map((call) => ({
      ...call,
      members: present(all.get(`call:${call.id}`) ?? []),
    }));
  }

  /** LiveKit reports that something happened in one of its rooms. */
  async report(body: string, authorization: string | undefined): Promise<void> {
    const room = await this.livekit.roomOf(body, authorization);
    if (room && isRoom(room)) await this.lookAt(room);
  }

  // Changes of access. If Redis cannot be reached, the regular look at every room is what is left.
  serverChanged(serverId: string): Promise<void> {
    return this.attempt('A change of a server', async () => {
      for (const room of await this.store.roomsIn(serverId)) await this.lookAt(room);
    });
  }

  conversationChanged(conversationId: string): Promise<void> {
    return this.attempt('A change of a conversation', async () => {
      const callId = await this.calls.openIn(conversationId);
      if (callId) await this.lookAt(`call:${callId}`);
    });
  }

  sessionsChanged(userId: string): Promise<void> {
    return this.attempt('A change of sessions', async () => {
      for (const room of await this.store.roomsOf(userId)) await this.lookAt(room);
    });
  }

  /** Redis may have lost its list, and the API may have stopped between two steps. */
  survey(): void {
    void this.attempt('Looking for forgotten rooms', async () => {
      if (!(await this.store.maySurvey(SURVEY_MS / 2))) return;
      const calls = (await this.calls.openIds()).map((id): RoomName => `call:${id}`);
      await this.store.plan([...(await this.livekit.openRooms()).filter(isRoom), ...calls]);
    });
  }

  private async lookAt(room: RoomName): Promise<void> {
    await this.store.lookAt(room);
    this.work();
  }

  /** Looks at every room that is due. */
  private work(): void {
    if (this.closed) return;
    const work = this.attempt('Looking for rooms', async () => {
      const claims = await this.store.claim();
      await Promise.all(claims.map((claim) => this.handle(claim)));
    }).finally(() => this.working.delete(work));
    this.working.add(work);
  }

  private async handle(claim: Claim): Promise<void> {
    await this.attempt(`Looking at ${claim.room}`, async () => {
      try {
        await this.store.finish(claim, await this.inspect(claim.room));
      } catch (error) {
        await this.store.finish(claim, false);
        await this.store.lookAt(claim.room, RETRY_MS);
        throw error;
      }
    });
  }

  private async attempt(what: string, run: () => Promise<void>): Promise<void> {
    try {
      await run();
    } catch (error) {
      if (this.closed) return;
      this.logger.error(`${what} failed`, error instanceof Error ? error.stack : String(error));
    }
  }

  /** Returns whether the room is empty, and nobody is expected. */
  private async inspect(room: RoomName): Promise<boolean> {
    // In this order: whoever connects in between is found in one of the two.
    const passes = await this.store.passes(room);
    const participants = await this.livekit.participants(room);
    const present = new Map(participants.map((one) => [one.identity, one]));
    const holders = [...new Set([...present.keys(), ...passes])].flatMap((identity) => {
      const parsed = parseVoiceIdentity(identity);
      return parsed ? [{ ...parsed, identity }] : [];
    });
    const live = await this.sessions.liveAmong(holders);
    const awaited = await this.store.expected(room);
    const rules = await this.rulesOf(room, [
      ...new Set([...holders.map(({ userId }) => userId), ...awaited]),
    ]);
    const known = new Set([
      ...awaited,
      ...((await this.store.occupants([room])).get(room) ?? []).map(({ userId }) => userId),
    ]);

    const occupants: Occupant[] = [];
    const problems: unknown[] = [];
    /** One person who cannot be removed at the moment does not keep the others in. */
    const each = async (holder: (typeof holders)[number]): Promise<void> => {
      const { userId, sessionId, identity } = holder;
      const participant = present.get(identity);
      const rights = rules?.rights.get(userId);
      if (!rights || !live.has(sessionId)) {
        // Also if they are not there: their token would let them back in.
        await this.livekit.remove(room, identity, { forGood: true });
        await this.store.dropPass(room, identity);
        return;
      }
      if (!participant) return;
      const place = await this.store.whereIs(userId);
      // Redis may have lost it. Then being there is enough.
      const elsewhere = place && (place.room !== room || place.sessionId !== sessionId);
      // Whoever comes back with an old token does not get the place that somebody else has now.
      const tooMany = !known.has(userId) && known.size >= (rules?.limit ?? 0);
      if (elsewhere || tooMany) {
        await this.livekit.remove(room, identity);
        return;
      }
      const state = place ?? { room, sessionId, muted: false, deafened: false };
      await this.store.isAt(userId, state);
      await this.store.keepPass(room, userId, identity);
      await this.livekit.permit(room, participant, rights);
      known.add(userId);
      occupants.push({
        userId,
        muted: state.muted,
        deafened: state.deafened,
        ...sending(participant, rights),
      });
    };
    for (const holder of holders) {
      await each(holder).catch((error: unknown) => {
        problems.push(error);
      });
    }
    occupants.sort((a, b) => (a.userId < b.userId ? -1 : 1));

    const inside = new Set(occupants.map(({ userId }) => userId));
    const late = awaited.filter((userId) => !inside.has(userId) && rules?.rights.has(userId));
    // Nobody else may tell that they arrived, and this look has replaced the one planned for it.
    if (late.length > 0) await this.store.lookAt(room, ARRIVAL_MS);

    let changed = await this.store.setOccupants(room, occupants, rules?.serverId ?? null);
    // Only now, so that at every moment each of them is counted at least once.
    await this.store.unexpect(
      room,
      awaited.filter((userId) => !late.includes(userId)),
    );
    let over = rules === null;
    if (room.startsWith('call:')) {
      const outcome = await this.calls.settle(idOf(room), [...inside, ...late]);
      changed ||= outcome.changed;
      over ||= outcome.over;
      if (outcome.ringsUntil) {
        await this.store.lookAt(room, Math.max(0, outcome.ringsUntil.getTime() - Date.now()) + 50);
      }
    }
    if (changed) await rules?.tell(over ? [] : occupants);
    if (over) {
      if (participants.length > 0) await this.livekit.close(room);
      await this.store.setOccupants(room, [], rules?.serverId ?? null);
    }
    if (problems.length > 0) throw new AggregateError(problems, 'Not everybody could be checked');
    return over || (occupants.length === 0 && late.length === 0);
  }

  /** Null if the channel is gone or the call is over. */
  private async rulesOf(room: RoomName, userIds: string[]): Promise<Rules | null> {
    const id = idOf(room);
    if (room.startsWith('call:')) {
      const call = await this.calls.allowed(id);
      if (!call) return null;
      const { conversationId, memberIds } = call;
      return {
        rights: new Map(memberIds.map((userId) => [userId, EVERYTHING])),
        serverId: null,
        limit: MAX_VOICE_MEMBERS,
        tell: async () => {
          const members = await this.calls.toTell(id);
          this.realtime.toUsers(members, 'call:changed', { conversationId });
        },
      };
    }
    const channel = await this.prisma.channel.findUnique({
      where: { id, deletedAt: null },
      select: { id: true, serverId: true, type: true, userLimit: true },
    });
    if (channel?.type !== 'VOICE') return null;
    const allowed = await this.permissions.inChannel(channel, userIds);
    return {
      rights: new Map(
        [...allowed].flatMap(([userId, permissions]) =>
          permissions.has('CONNECT') ? [[userId, rightsFrom(permissions)]] : [],
        ),
      ),
      serverId: channel.serverId,
      limit: channel.userLimit ?? MAX_VOICE_MEMBERS,
      tell: async (occupants) => {
        const present = await this.present(occupants, channel.serverId);
        this.realtime.toChannel(id, 'voice:changed', {
          serverId: channel.serverId,
          channelId: id,
          members: present(occupants),
        });
      },
    };
  }

  /** Reads the names of all these people at once. Nicknames count in their server. */
  private async present(
    all: Occupant[],
    serverId: string | null,
  ): Promise<(some: Occupant[]) => VoiceMember[]> {
    const ids = { in: [...new Set(all.map(({ userId }) => userId))] };
    const [users, members] = await Promise.all([
      this.prisma.user.findMany({ where: { id: ids }, select: PERSON }),
      serverId
        ? this.prisma.serverMember.findMany({
            where: { serverId, userId: ids },
            select: { userId: true, nickname: true },
          })
        : [],
    ]);
    const nicknames = new Map(members.map(({ userId, nickname }) => [userId, nickname]));
    const people = new Map(
      users.map((user) => [user.id, presentPerson(user, nicknames.get(user.id) ?? undefined)]),
    );
    return (some) =>
      some.flatMap(({ userId, ...state }) => {
        const person = people.get(userId);
        return person ? [{ ...person, ...state }] : [];
      });
  }
}

function rightsFrom(permissions: ReadonlySet<Permission>): VoiceRights {
  return {
    microphone: permissions.has('SPEAK'),
    camera: permissions.has('USE_VIDEO'),
    screen: permissions.has('SHARE_SCREEN'),
  };
}

function sending({ tracks }: ParticipantInfo, rights: VoiceRights) {
  const sends = (source: TrackSource) =>
    tracks.some((track) => track.source === source && !track.muted);
  return {
    camera: rights.camera && sends(TrackSource.CAMERA),
    screen: rights.screen && sends(TrackSource.SCREEN_SHARE),
  };
}

const idOf = (room: RoomName): string => room.slice(room.indexOf(':') + 1);

function isRoom(name: string): name is RoomName {
  return /^(channel|call):[0-9a-f-]{36}$/.test(name);
}

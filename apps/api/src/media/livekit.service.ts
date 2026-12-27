import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import type { VoiceTicket } from '@eclipse/shared';
import {
  AccessToken,
  type ParticipantInfo,
  ParticipantInfo_State,
  RoomServiceClient,
  TrackSource,
  WebhookReceiver,
} from 'livekit-server-sdk';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';

/** Enough to connect. From then on LiveKit renews the token of whoever is connected. */
const TICKET_SECONDS = 60;
/** How long a room waits for somebody whose connection broke. */
const DEPARTURE_SECONDS = 30;

/** What somebody may send. Everybody in a room may listen and watch. */
export interface VoiceRights {
  microphone: boolean;
  camera: boolean;
  screen: boolean;
}

/** The only place that knows the secret of LiveKit. */
@Injectable()
export class LiveKitService {
  private readonly rooms: RoomServiceClient;
  private readonly receiver: WebhookReceiver;

  constructor(@Inject(ENV) private readonly env: Env) {
    const { LIVEKIT_API_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET } = env;
    this.rooms = new RoomServiceClient(LIVEKIT_API_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
      requestTimeout: 5,
    });
    this.receiver = new WebhookReceiver(LIVEKIT_API_KEY, LIVEKIT_API_SECRET);
  }

  /** Opens the room if it is closed. LiveKit itself never opens one for a token. */
  async open(room: string, maxParticipants: number): Promise<void> {
    await this.rooms.createRoom({
      name: room,
      emptyTimeout: TICKET_SECONDS,
      departureTimeout: DEPARTURE_SECONDS,
      maxParticipants,
    });
  }

  async close(room: string): Promise<void> {
    await this.rooms.deleteRoom(room).catch(ignoreMissing);
  }

  async ticket(room: string, identity: string, rights: VoiceRights): Promise<VoiceTicket> {
    const { LIVEKIT_API_KEY, LIVEKIT_API_SECRET, LIVEKIT_URL } = this.env;
    const token = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
      identity,
      ttl: TICKET_SECONDS,
    });
    const { canPublishSources, ...grant } = permissionOf(rights);
    token.addGrant({ room, roomJoin: true, ...grant, canPublishSources });
    return { url: LIVEKIT_URL, token: await token.toJwt() };
  }

  /** Everybody who is connected or about to be. */
  async participants(room: string): Promise<ParticipantInfo[]> {
    const all = await this.rooms.listParticipants(room).catch((error: unknown) => {
      ignoreMissing(error);
      return [];
    });
    return all.filter(({ state }) => state !== ParticipantInfo_State.DISCONNECTED);
  }

  /**
   * Also voids every token that this session was given for the room, even if it is not connected.
   * LiveKit counts in whole seconds. `forGood` includes the current one, so a new ticket works
   * only from the next second on.
   */
  async remove(room: string, identity: string, { forGood = false } = {}): Promise<void> {
    const before = Math.floor(Date.now() / 1000) + (forGood ? 1 : 0);
    await this.rooms
      .removeParticipant(room, identity, { revokeTokenTs: BigInt(before) })
      .catch(ignoreMissing);
  }

  async openRooms(): Promise<string[]> {
    return (await this.rooms.listRooms()).map(({ name }) => name);
  }

  /** Stops what somebody is sending as soon as they may no longer send it. */
  async permit(room: string, participant: ParticipantInfo, rights: VoiceRights): Promise<void> {
    const wanted = permissionOf(rights);
    const now = participant.permission;
    const same =
      now?.canPublish === wanted.canPublish &&
      now.canPublishSources.length === wanted.canPublishSources.length &&
      wanted.canPublishSources.every((source) => now.canPublishSources.includes(source));
    if (same) return;
    await this.rooms
      .updateParticipant(room, participant.identity, { permission: wanted })
      .catch(ignoreMissing);
  }

  /** The room that a message of LiveKit is about. Refuses what somebody else sent. */
  async roomOf(body: string, authorization: string | undefined): Promise<string | null> {
    const event = await this.receiver.receive(body, authorization).catch((error: unknown) => {
      throw new UnauthorizedException(undefined, { cause: error });
    });
    return event.room?.name ?? null;
  }
}

function permissionOf({ microphone, camera, screen }: VoiceRights) {
  const canPublishSources = [
    ...(microphone ? [TrackSource.MICROPHONE] : []),
    ...(camera ? [TrackSource.CAMERA] : []),
    // Without its sound: that would be a way to talk without the right to speak.
    ...(screen ? [TrackSource.SCREEN_SHARE] : []),
  ];
  return {
    canSubscribe: true,
    // An empty list would allow every source.
    canPublish: canPublishSources.length > 0,
    canPublishSources,
    canPublishData: false,
    canUpdateMetadata: false,
  };
}

/** Somebody who has just left, or a room that has just closed, is as wanted. */
function ignoreMissing(error: unknown): void {
  if (!(error instanceof Error && 'code' in error && error.code === 'not_found')) throw error;
}

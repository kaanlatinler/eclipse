import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { type VoiceState, voiceStateSchema } from '@eclipse/shared';
import { z } from 'zod';
import { RedisService } from '../redis/redis.service.js';

export type RoomName = `channel:${string}` | `call:${string}`;

/** Somebody who was in the room when LiveKit was last asked. */
const occupantSchema = z.object({
  userId: z.string(),
  ...voiceStateSchema.shape,
  camera: z.boolean(),
  screen: z.boolean(),
});
export type Occupant = z.infer<typeof occupantSchema>;
/** Where a person was last let in. They can be in one place at a time. */
export interface Whereabouts extends VoiceState {
  room: RoomName;
  sessionId: string;
}

/** How long one look at a room may take before another instance tries. */
const LOCK_MS = 20_000;
/** Rooms with somebody in them are looked at this often, even if nobody says that it is needed. */
const RECHECK_MS = 30_000;
/** Longer than a ticket is good for. */
const EXPECTED_MS = 65_000;
const DAY_SECONDS = 24 * 60 * 60;

const DUE = 'media:due';
const lock = (room: string) => `media:lock:${room}`;
const occupants = (room: string) => `media:room:${room}`;
const expected = (room: string) => `media:expected:${room}`;
const ofServer = (serverId: string) => `media:server:${serverId}`;
const where = (userId: string) => `media:where:${userId}`;

const NOW = `
local time = redis.call('TIME')
local now = time[1] * 1000 + math.floor(time[2] / 1000)
`;
/** Hands out rooms that are due, each to one instance, and plans the next look at them. */
const CLAIM = `${NOW}
local claimed = {}
for _, room in ipairs(redis.call('ZRANGEBYSCORE', KEYS[1], 0, now, 'LIMIT', 0, 20)) do
  if redis.call('SET', 'media:lock:' .. room, ARGV[1], 'NX', 'PX', ARGV[2]) then
    redis.call('ZADD', KEYS[1], now + ARGV[3], room)
    table.insert(claimed, room)
    table.insert(claimed, tostring(now + ARGV[3]))
  end
end
return claimed
`;
/** Forgets an empty room, unless somebody asked for another look meanwhile. */
const FINISH = `
if ARGV[2] == '1' and redis.call('ZSCORE', KEYS[1], ARGV[1]) == ARGV[3] then
  redis.call('ZREM', KEYS[1], ARGV[1])
end
if redis.call('GET', KEYS[2]) == ARGV[4] then redis.call('DEL', KEYS[2]) end
return 0
`;
const SOON = `${NOW}
local at = now + ARGV[2]
local planned = redis.call('ZSCORE', KEYS[1], ARGV[1])
if not planned or tonumber(planned) > at then redis.call('ZADD', KEYS[1], at, ARGV[1]) end
return 0
`;
/** Counts those who are there and those who are on the way, so that a limit holds. */
const EXPECT = `${NOW}
redis.call('ZREMRANGEBYSCORE', KEYS[1], 0, now)
local taken = 0
for _, id in ipairs(redis.call('ZRANGE', KEYS[1], 0, -1)) do
  if id ~= ARGV[1] then taken = taken + 1 end
end
for _, one in ipairs(cjson.decode(redis.call('GET', KEYS[2]) or '[]')) do
  if one.userId ~= ARGV[1] and not redis.call('ZSCORE', KEYS[1], one.userId) then
    taken = taken + 1
  end
end
if taken >= tonumber(ARGV[2]) then return 0 end
redis.call('ZADD', KEYS[1], now + ARGV[3], ARGV[1])
redis.call('PEXPIRE', KEYS[1], ARGV[3])
return 1
`;

export interface Claim {
  room: RoomName;
  token: string;
  plannedAt: string;
}

/** What is known about rooms at this moment. All of it can be worked out again from LiveKit. */
@Injectable()
export class RoomStore {
  constructor(private readonly redis: RedisService) {}

  async claim(): Promise<Claim[]> {
    const token = randomUUID();
    const found = (await this.redis.client.eval(
      CLAIM,
      1,
      DUE,
      token,
      LOCK_MS,
      RECHECK_MS,
    )) as string[];
    return Array.from({ length: found.length / 2 }, (_, index) => ({
      room: found[index * 2] as RoomName,
      plannedAt: found[index * 2 + 1] ?? '',
      token,
    }));
  }

  async finish({ room, token, plannedAt }: Claim, empty: boolean): Promise<void> {
    await this.redis.client.eval(
      FINISH,
      2,
      DUE,
      lock(room),
      room,
      empty ? '1' : '0',
      plannedAt,
      token,
    );
  }

  /** Has somebody look at the room, now or in a moment. */
  async lookAt(room: RoomName, inMs = 0): Promise<void> {
    await this.redis.client.eval(SOON, 1, DUE, room, inMs);
  }

  /** Remembers that somebody is on the way. False if the room is full. */
  async expect(room: RoomName, userId: string, limit: number): Promise<boolean> {
    const keys = [expected(room), occupants(room)] as const;
    return (await this.redis.client.eval(EXPECT, 2, ...keys, userId, limit, EXPECTED_MS)) === 1;
  }

  /** They have arrived, or are not coming. */
  async unexpect(room: RoomName, userIds: string[]): Promise<void> {
    if (userIds.length > 0) await this.redis.client.zrem(expected(room), ...userIds);
  }

  async expected(room: RoomName): Promise<string[]> {
    return this.redis.client.zrangebyscore(expected(room), Date.now(), '+inf');
  }

  async occupants(rooms: RoomName[]): Promise<Map<RoomName, Occupant[]>> {
    if (rooms.length === 0) return new Map();
    const stored = await this.redis.client.mget(rooms.map(occupants));
    return new Map(
      rooms.map((room, index) => {
        const text = stored[index];
        return [room, text ? z.array(occupantSchema).parse(JSON.parse(text)) : []];
      }),
    );
  }

  /** Returns whether anything is different from before. */
  async setOccupants(room: RoomName, list: Occupant[], serverId: string | null): Promise<boolean> {
    const { client } = this.redis;
    const key = occupants(room);
    if (list.length === 0) {
      if (serverId) await client.srem(ofServer(serverId), room);
      return (await client.del(key)) > 0;
    }
    if (serverId) await client.sadd(ofServer(serverId), room);
    const text = JSON.stringify(list);
    return (await client.set(key, text, 'EX', DAY_SECONDS, 'GET')) !== text;
  }

  async occupiedIn(serverId: string): Promise<RoomName[]> {
    return (await this.redis.client.smembers(ofServer(serverId))) as RoomName[];
  }

  /** Remembers the room before anybody is in it, so that a change to the server reaches it. */
  async belongsTo(room: RoomName, serverId: string): Promise<void> {
    await this.redis.client.sadd(ofServer(serverId), room);
  }

  async whereIs(userId: string): Promise<Whereabouts | null> {
    const found = await this.redis.client.hgetall(where(userId));
    const { room, sessionId, muted, deafened } = found;
    if (!room || !sessionId) return null;
    return {
      room: room as RoomName,
      sessionId,
      muted: muted === '1',
      deafened: deafened === '1',
    };
  }

  async putAt(userId: string, { room, sessionId, muted, deafened }: Whereabouts): Promise<void> {
    const key = where(userId);
    await this.redis.client
      .multi()
      .hset(key, { room, sessionId, muted: muted ? '1' : '0', deafened: deafened ? '1' : '0' })
      .expire(key, 7 * DAY_SECONDS)
      .exec();
  }

  async isNowhere(userId: string): Promise<void> {
    await this.redis.client.del(where(userId));
  }
}

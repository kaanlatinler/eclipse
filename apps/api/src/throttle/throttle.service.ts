import { createHash } from 'node:crypto';
import { isIPv6 } from 'node:net';
import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCode } from '@eclipse/shared';
import { ApiError } from '../http/api-error.js';
import { RedisService } from '../redis/redis.service.js';

export interface ThrottlePolicy {
  name: string;
  /** Attempts before any waiting starts. */
  free: number;
  /** The first wait. Doubles with each further attempt. */
  baseMs: number;
  maxMs: number;
  /** The count is forgotten after this long without an attempt. */
  windowMs: number;
}

export interface ThrottleKey {
  policy: ThrottlePolicy;
  subject: string;
}

/**
 * All keys or none: returns the longest wait if any key is blocked, otherwise counts the
 * attempt against every key. Counting before the attempt runs is what stops parallel guesses.
 */
const ATTEMPT = `
local time = redis.call('TIME')
local now = time[1] * 1000 + math.floor(time[2] / 1000)
local wait = 0
for _, key in ipairs(KEYS) do
  wait = math.max(wait, tonumber(redis.call('HGET', key, 'until') or '0') - now)
end
if wait > 0 then return wait end
for i, key in ipairs(KEYS) do
  local free, base = tonumber(ARGV[i * 4 - 3]), tonumber(ARGV[i * 4 - 2])
  local max, window = tonumber(ARGV[i * 4 - 1]), tonumber(ARGV[i * 4])
  local over = redis.call('HINCRBY', key, 'count', 1) - free
  if over >= 0 then
    redis.call('HSET', key, 'until', now + math.min(max, base * 2 ^ math.min(over, 30)))
  end
  redis.call('PEXPIRE', key, math.max(window, max))
end
return 0
`;

/** For things people do all the time: `burst` at once, then one every `everyMs`. */
export interface PacePolicy {
  name: string;
  burst: number;
  everyMs: number;
}

/** Keeps the moment at which everything done so far is paid off. */
const PACE = `
local time = redis.call('TIME')
local now = time[1] * 1000 + math.floor(time[2] / 1000)
local burst, every = tonumber(ARGV[1]), tonumber(ARGV[2])
local paid = math.max(now, tonumber(redis.call('GET', KEYS[1]) or '0')) + every
local wait = paid - now - burst * every
if wait > 0 then return wait end
redis.call('SET', KEYS[1], paid, 'PX', paid - now)
return 0
`;

@Injectable()
export class ThrottleService {
  constructor(private readonly redis: RedisService) {}

  /** Counts an attempt, or throws RATE_LIMITED without counting it. */
  async attempt(...keys: ThrottleKey[]): Promise<void> {
    const waitMs = (await this.redis.client.eval(
      ATTEMPT,
      keys.length,
      ...keys.map((key) => this.redisKey(key)),
      ...keys.flatMap(({ policy }) => [policy.free, policy.baseMs, policy.maxMs, policy.windowMs]),
    )) as number;
    if (waitMs > 0) throw tooMany('Too many attempts', waitMs);
  }

  /** Throws RATE_LIMITED for somebody who is too fast. */
  async pace(policy: PacePolicy, subject: string): Promise<void> {
    const waitMs = (await this.redis.client.eval(
      PACE,
      1,
      this.redisKey({ policy, subject }),
      policy.burst,
      policy.everyMs,
    )) as number;
    if (waitMs > 0) throw tooMany('That was a lot at once', waitMs);
  }

  /** Forgets earlier attempts, after one that proved who the caller is. */
  async clear(...keys: ThrottleKey[]): Promise<void> {
    await this.redis.client.del(...keys.map((key) => this.redisKey(key)));
  }

  private redisKey({ policy, subject }: { policy: { name: string }; subject: string }): string {
    // Hashed, so Redis holds no email addresses.
    return `throttle:${policy.name}:${createHash('sha256').update(subject).digest('base64url')}`;
  }
}

function tooMany(what: string, waitMs: number): ApiError {
  const seconds = Math.ceil(waitMs / 1000);
  return new ApiError(
    HttpStatus.TOO_MANY_REQUESTS,
    ErrorCode.RATE_LIMITED,
    `${what}. Try again in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}.`,
    undefined,
    seconds,
  );
}

/** One subject per IPv6 network: a single customer usually controls a whole /64. */
export function networkOf(ip: string): string {
  if (!isIPv6(ip)) return ip;
  const [head = '', tail] = ip.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const zeros = tail === undefined ? 0 : 8 - left.length - right.length;
  const groups = [...left, ...Array<string>(zeros).fill('0'), ...right];
  return groups
    .slice(0, 4)
    .map((group) => Number.parseInt(group, 16).toString(16))
    .join(':');
}

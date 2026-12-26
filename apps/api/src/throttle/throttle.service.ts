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
    if (waitMs > 0) {
      const seconds = Math.ceil(waitMs / 1000);
      throw new ApiError(
        HttpStatus.TOO_MANY_REQUESTS,
        ErrorCode.RATE_LIMITED,
        `Too many attempts. Try again in ${seconds} seconds.`,
        undefined,
        seconds,
      );
    }
  }

  /** Forgets earlier attempts, after one that proved who the caller is. */
  async clear(...keys: ThrottleKey[]): Promise<void> {
    await this.redis.client.del(...keys.map((key) => this.redisKey(key)));
  }

  private redisKey({ policy, subject }: ThrottleKey): string {
    // Hashed, so Redis holds no email addresses.
    return `throttle:${policy.name}:${createHash('sha256').update(subject).digest('base64url')}`;
  }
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

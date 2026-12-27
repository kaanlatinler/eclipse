import { parseEnv } from './env.js';

const password = 'a'.repeat(24);
const production = {
  NODE_ENV: 'production',
  ALLOWED_ORIGINS: 'app://eclipse',
  DATABASE_URL: `postgresql://eclipse:${password}@db:5432/eclipse`,
  REDIS_URL: `redis://:${password}@redis:6379`,
  TRUSTED_PROXY_HOPS: '1',
  AUTH_SECRET: 's'.repeat(43),
  SMTP_URL: 'smtps://user:pass@mail.example',
  MAIL_FROM: 'Eclipse <no-reply@eclipse.example>',
  S3_ENDPOINT: 'https://files.example',
  S3_REGION: 'us-east-1',
  S3_BUCKET: 'eclipse',
  S3_ACCESS_KEY_ID: 'key',
  S3_SECRET_ACCESS_KEY: password,
  LIVEKIT_URL: 'wss://media.example',
  LIVEKIT_API_KEY: 'key',
  LIVEKIT_API_SECRET: 'l'.repeat(32),
};

describe('parseEnv', () => {
  it('accepts a complete production environment', () => {
    const env = parseEnv(production);
    expect(env.ALLOWED_ORIGINS).toEqual(['app://eclipse']);
    expect(env.API_PORT).toBe(4000);
  });

  it.each([
    ['a missing database URL', { DATABASE_URL: undefined }, 'DATABASE_URL'],
    ['a weak database password', { DATABASE_URL: 'postgresql://e:dev@db/e' }, 'DATABASE_URL'],
    ['a Redis without a password', { REDIS_URL: 'redis://redis:6379' }, 'REDIS_URL'],
    ['an unstated proxy', { TRUSTED_PROXY_HOPS: undefined }, 'TRUSTED_PROXY_HOPS'],
    ['a short secret', { AUTH_SECRET: 'secret' }, 'AUTH_SECRET'],
    ['mail without a login', { SMTP_URL: 'smtp://mail.example' }, 'SMTP_URL'],
    ['storage without encryption', { S3_ENDPOINT: 'http://files.example' }, 'S3_ENDPOINT'],
    ['a weak storage secret', { S3_SECRET_ACCESS_KEY: 'dev' }, 'S3_SECRET_ACCESS_KEY'],
    ['media without encryption', { LIVEKIT_URL: 'ws://media.example' }, 'LIVEKIT_URL'],
    ['a short media secret', { LIVEKIT_API_SECRET: 'secret' }, 'LIVEKIT_API_SECRET'],
    ['a wildcard origin', { ALLOWED_ORIGINS: '*' }, 'ALLOWED_ORIGINS'],
    ['an http origin', { ALLOWED_ORIGINS: 'http://localhost:5173' }, 'ALLOWED_ORIGINS'],
    ['an origin with a path', { ALLOWED_ORIGINS: 'https://a.example/x' }, 'ALLOWED_ORIGINS'],
    ['an unknown mode', { NODE_ENV: 'staging' }, 'NODE_ENV'],
  ])('rejects %s', (_, change, variable) => {
    expect(() => parseEnv({ ...production, ...change })).toThrow(variable);
  });

  it('does not repeat values in the error', () => {
    expect(() => parseEnv({ ...production, DATABASE_URL: 'mysql://root:hunter2@db/e' })).toThrow(
      /^(?!.*hunter2)/s,
    );
  });
});

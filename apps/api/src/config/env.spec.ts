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

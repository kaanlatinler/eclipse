import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rmdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { Auth } from '../src/main/auth.js';
import { type Cipher, SessionStore } from '../src/main/session-store.js';
import { newProfile } from './harness.js';

/** The session logic of the main process, without Electron, against a pretend server. */

const API = 'https://api.test';
const reversed = (text: string) => Array.from(text).reverse().join('');
const cipher = (available = true): Cipher => ({
  isAvailable: () => Promise.resolve(available),
  encrypt: (text) => Promise.resolve(Buffer.from(reversed(text))),
  decrypt: (data) => Promise.resolve(reversed(data.toString())),
});

type Answer = { status: number; body?: unknown } | 'offline';

const tokens = (name: string, lifetimeMs = 600_000) => ({
  accessToken: `access-${name}`,
  accessTokenExpiresAt: new Date(Date.now() + lifetimeMs).toISOString(),
  refreshToken: `refresh-${name}`,
});
const refused = {
  status: 401,
  body: { error: { code: 'INVALID_REFRESH_TOKEN', message: 'Sign in again.' } },
};

async function setup({ answers, saved }: { answers: Answer[]; saved?: string }) {
  const folder = await newProfile();
  const file = join(folder, 'session');
  const sent: { path: string; body: unknown }[] = [];
  const store = new SessionStore(file, API, cipher());
  if (saved) await store.save(saved);
  const auth = new Auth({
    apiUrl: API,
    store: new SessionStore(file, API, cipher()),
    deviceFile: join(folder, 'device-id'),
    device: { name: 'Test', platform: 'linux', appVersion: '0.0.0' },
    fetcher: (input, init) => {
      sent.push({
        path: new URL(input as string).pathname,
        body: init?.body ? JSON.parse(init.body as string) : undefined,
      });
      const answer = answers.shift();
      if (!answer) throw new Error('Unexpected request');
      if (answer === 'offline') return Promise.reject(new TypeError('offline'));
      const { status, body } = answer;
      return Promise.resolve(new Response(body ? JSON.stringify(body) : null, { status }));
    },
  });
  return { auth, file, sent, reload: () => new SessionStore(file, API, cipher()).load() };
}

test('renews once for many callers and saves the new token', async () => {
  const { auth, sent, reload } = await setup({
    saved: 'refresh-0',
    answers: [{ status: 200, body: tokens('1') }],
  });
  const results = await Promise.all([1, 2, 3].map(() => auth.getAccessToken()));
  expect(results).toEqual(Array(3).fill({ ok: true, data: 'access-1' }));
  expect(sent).toEqual([{ path: '/v1/auth/refresh', body: { refreshToken: 'refresh-0' } }]);
  expect(await reload()).toBe('refresh-1');
});

test('renews before expiry, and once when several callers saw the same refused token', async () => {
  const { auth, sent } = await setup({
    saved: 'refresh-0',
    answers: [
      { status: 200, body: tokens('1', 30_000) },
      { status: 200, body: tokens('2') },
      { status: 200, body: tokens('3') },
    ],
  });
  await auth.getAccessToken();
  expect(await auth.getAccessToken()).toEqual({ ok: true, data: 'access-2' });
  const forced = await Promise.all([auth.getAccessToken(true), auth.getAccessToken(true)]);
  expect(forced).toEqual(Array(2).fill({ ok: true, data: 'access-3' }));
  expect(sent).toHaveLength(3);
});

test('keeps the session while offline and drops it when the server refuses it', async () => {
  const { auth, reload } = await setup({ saved: 'refresh-0', answers: ['offline', refused] });
  expect(await auth.getAccessToken()).toMatchObject({ ok: false, error: { code: 'UNREACHABLE' } });
  expect(await reload()).toBe('refresh-0');
  expect(await auth.getAccessToken()).toEqual({ ok: true, data: null });
  expect(await reload()).toBeNull();
});

test('signs out here even when the server cannot be told', async () => {
  const { auth, reload } = await setup({ saved: 'refresh-0', answers: ['offline'] });
  await auth.signOut();
  expect(await auth.getAccessToken()).toEqual({ ok: true, data: null });
  expect(await reload()).toBeNull();
});

test('signs out here even when the saved session cannot be read', async () => {
  const { auth, file } = await setup({ answers: [] });
  await mkdir(file);
  await expect(auth.signOut()).rejects.toThrow();
  await rmdir(file).catch(() => undefined);
  expect(await auth.getAccessToken()).toEqual({ ok: true, data: null });
});

test('never sends a token to another server, and ignores a damaged file', async () => {
  const { file } = await setup({ saved: 'refresh-0', answers: [] });
  expect(await new SessionStore(file, 'https://other.test', cipher()).load()).toBeNull();
  await writeFile(file, randomUUID());
  expect(await new SessionStore(file, API, cipher()).load()).toBeNull();
});

test('writes nothing when the token cannot be protected', async () => {
  const file = join(await newProfile(), 'session');
  const store = new SessionStore(file, API, cipher(false));
  await store.save('refresh-0');
  expect(await store.load()).toBe('refresh-0');
  await expect(readFile(file)).rejects.toThrow('ENOENT');
});

/**
 * Measures the API against a large, made-up community: `pnpm --filter @eclipse/api perf`. See docs/DEVELOPMENT.md.
 * It makes a database of its own, eclipse_perf, next to the one in DATABASE_URL.
 */
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { hash } from '@node-rs/argon2';
import pg from 'pg';
import { io } from 'socket.io-client';

const only = process.argv
  .find((arg) => arg.startsWith('--only='))
  ?.slice(7)
  .toLowerCase();
const PORT = 4100;
const PEOPLE = 60;
const PASSWORD = 'correct horse battery';
const folder = new URL('..', import.meta.url).pathname;

const url = new URL(process.env.DATABASE_URL);
if (!['127.0.0.1', 'localhost'].includes(url.hostname)) throw new Error('Only for local databases');
const main = url.href;
url.pathname = '/eclipse_perf';
const redis = new URL(process.env.REDIS_URL);
redis.pathname = '/5';
const env = {
  ...process.env,
  NODE_ENV: 'test',
  DATABASE_URL: url.href,
  REDIS_URL: redis.href,
  API_PORT: String(PORT),
  TRUSTED_PROXY_HOPS: '1',
};

async function query(connectionString, sql, values) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    return (await client.query(sql, values)).rows;
  } finally {
    await client.end();
  }
}

async function prepare() {
  const [exists] = await query(main, `SELECT 1 FROM pg_database WHERE datname = 'eclipse_perf'`);
  const fill = !exists || process.argv.includes('--fresh');
  if (fill) {
    await query(main, 'DROP DATABASE IF EXISTS eclipse_perf');
    await query(main, 'CREATE DATABASE eclipse_perf');
  }
  const prisma = ['node_modules/prisma/build/index.js', 'migrate', 'deploy'];
  const migrated = spawnSync(process.execPath, prisma, { cwd: folder, env, stdio: 'inherit' });
  if (migrated.status !== 0) throw new Error('The migrations failed');
  if (!fill) return;
  console.log('Writing 2.3 million messages, which takes a few minutes');
  const client = new pg.Client({ connectionString: url.href });
  await client.connect();
  const passwordHash = await hash(PASSWORD, { memoryCost: 47_104, timeCost: 1, parallelism: 1 });
  const seed = readFileSync(new URL('seed.sql', import.meta.url), 'utf8');
  await client.query(seed.replaceAll(':passwordHash', client.escapeLiteral(passwordHash)));
  await client.query('VACUUM ANALYZE');
  await client.end();
}

const ipOf = (n) => `2001:db8:9:${n.toString(16)}::1`;

async function call(person, method, path, body) {
  const response = await fetch(`http://127.0.0.1:${PORT}/v1${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-For': ipOf(person.n),
      ...(person.token && { Authorization: `Bearer ${person.token}` }),
    },
    ...(body && { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

function summary(times) {
  const sorted = times.toSorted((a, b) => a - b);
  const at = (share) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];
  return { count: sorted.length, p50: at(0.5), p95: at(0.95), max: sorted.at(-1) };
}

/** `run` once per person and round, `parallel` at a time. */
async function measure(name, people, run, { rounds = 3, parallel = 1, always = false } = {}) {
  if (only && !always && !name.toLowerCase().includes(only)) return;
  const times = [];
  const jobs = Array.from({ length: rounds }, (_, round) => people.map((p) => [p, round])).flat();
  const began = performance.now();
  await Promise.all(
    Array.from({ length: parallel }, async () => {
      for (let job = jobs.shift(); job; job = jobs.shift()) {
        const start = performance.now();
        await run(...job);
        times.push(performance.now() - start);
      }
    }),
  );
  const perSecond = times.length / ((performance.now() - began) / 1000);
  const { count, p50, p95, max } = summary(times);
  console.log(
    `${name.padEnd(46)} ${String(count).padStart(5)}  ${[p50, p95, max].map((t) => t.toFixed(1).padStart(8)).join('')} ${perSecond.toFixed(0).padStart(7)}/s`,
  );
}

await prepare();
const api = spawn(process.execPath, ['dist/main.js'], {
  cwd: folder,
  env,
  stdio: ['ignore', 'ignore', 'inherit'],
});
try {
  for (let tries = 0; ; tries += 1) {
    const ready = await fetch(`http://127.0.0.1:${PORT}/health/ready`).catch(() => null);
    if (ready?.ok) break;
    if (tries > 100) throw new Error('The API did not start');
    await sleep(200);
  }
  const people = Array.from({ length: PEOPLE }, (_, index) => ({ n: index + 1 }));
  const rss = () =>
    `${Math.round(Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${api.pid}/status`, 'utf8'))[1]) / 1024)} MB`;
  console.log(`Memory of the API after starting: ${rss()}`);
  console.log(`${''.padEnd(46)} count       p50     p95     max (ms)`);

  await measure(
    'Sign in',
    people,
    async (person) => {
      const { accessToken, user } = await call(person, 'POST', '/auth/login', {
        email: `person_${person.n}@perf.example`,
        password: PASSWORD,
        device: { name: 'Perf', platform: 'linux', appVersion: '0.0.0' },
      });
      Object.assign(person, { token: accessToken, id: user.id });
    },
    { rounds: 1, always: true },
  );

  const [big] = await query(url.href, `SELECT id FROM servers WHERE name = 'Server 1'`);
  const channels = await query(
    url.href,
    `SELECT id FROM channels WHERE "serverId" = $1 AND position % 10 <> 0 ORDER BY position`,
    [big.id],
  );
  const busy = channels[0].id;
  const [middle] = await query(
    url.href,
    `SELECT id FROM messages WHERE "channelId" = $1 ORDER BY id OFFSET 250000 LIMIT 1`,
    [busy],
  );
  const get = (path) => (person) => call(person, 'GET', path);
  const reads = [
    ['Servers', '/servers'],
    ['Channels of every server', '/channels'],
    ['Unread, 100 servers and 200 conversations', '/unread'],
    ['Conversations', '/conversations'],
    ['Friends', '/friends'],
    ['Notifications', '/notifications'],
    ['Newest messages of the busiest channel', `/places/${busy}/messages`],
    ['Messages in its middle', `/places/${busy}/messages?around=${middle.id}`],
    ['Members of the largest server', `/servers/${big.id}/members`],
    ['Members found by name', `/servers/${big.id}/members?q=person%2099`],
    ['Search, one rare word', `/servers/${big.id}/search?q=number1234568`],
    ['Search, a word in 100 messages', `/servers/${big.id}/search?q=word77`],
    ['Search, a word in every fourth message', `/servers/${big.id}/search?q=common`],
    ['Search, a word in every message', `/servers/${big.id}/search?q=fox`],
    ['People found by name', '/users/search?q=person%2099'],
  ];
  for (const [name, path] of reads) await measure(name, people, get(path));
  await measure('Moderation log', people.slice(0, 1), get(`/servers/${big.id}/moderation-log`), {
    rounds: 10,
  });

  const send = (person, round) =>
    call(person, 'POST', `/places/${channels[1 + ((person.n + round) % 80)].id}/messages`, {
      clientNonce: randomUUID(),
      content: `Hello from ${person.n}`,
    });
  await measure('Send a message', people, send, { rounds: 3 });

  const sockets = [];
  await measure(
    'Connect, until ready',
    people,
    async (person) => {
      const socket = io(`http://127.0.0.1:${PORT}`, {
        transports: ['websocket'],
        forceNew: true,
        auth: { token: person.token },
      });
      sockets.push(socket);
      await new Promise((resolve, reject) => {
        socket.once('ready', resolve);
        socket.once('connect_error', reject);
      });
    },
    { rounds: 5, parallel: 10 },
  );
  console.log(`Memory with ${sockets.length} connections: ${rss()}`);

  await measure('Send, 20 at once, 300 listening', people, send, { rounds: 5, parallel: 20 });
  await measure('Newest messages, 50 at once', people, get(`/places/${busy}/messages`), {
    rounds: 40,
    parallel: 50,
  });
  await measure('Unread, 20 at once', people, get('/unread'), { rounds: 5, parallel: 20 });
  await sleep(1000);
  console.log(`Memory at the end: ${rss()}`);
  for (const socket of sockets) socket.disconnect();
} finally {
  api.kill('SIGTERM');
}

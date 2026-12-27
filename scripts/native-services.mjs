/**
 * Starts the services of compose.dev.yml without Docker, on Windows and macOS. For CI, whose
 * machines with these systems cannot run Linux containers. They end with the machine.
 */
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { openSync, readFileSync, writeFileSync } from 'node:fs';
import { chmod, mkdir, readdir } from 'node:fs/promises';
import { connect } from 'node:net';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { loadEnvFile } from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const home = join(homedir(), '.eclipse-services');
const windows = process.platform === 'win32';
if (!windows && process.platform !== 'darwin') throw new Error('Use pnpm services:up on Linux');
const system = `${windows ? 'windows' : 'darwin'}-${process.arch}`;
const POSTGRES = '18.7.0-beta.19';

loadEnvFile(join(root, '.env'));
const { env } = process;

/** Same versions as in compose.dev.yml. The checksums make sure that nobody exchanged them. */
const DOWNLOADS = {
  weed: {
    'windows-x64': [
      'https://github.com/seaweedfs/seaweedfs/releases/download/4.59/windows_amd64.zip',
      '',
    ],
    'darwin-arm64': [
      'https://github.com/seaweedfs/seaweedfs/releases/download/4.59/darwin_arm64.tar.gz',
      '',
    ],
  },
  mailpit: {
    'windows-x64': [
      'https://github.com/axllent/mailpit/releases/download/v1.35.1/mailpit-windows-amd64.zip',
      '',
    ],
    'darwin-arm64': [
      'https://github.com/axllent/mailpit/releases/download/v1.35.1/mailpit-darwin-arm64.tar.gz',
      '',
    ],
  },
  'livekit-server': {
    'windows-x64': [
      'https://github.com/livekit/livekit/releases/download/v1.14.1/livekit_1.14.1_windows_amd64.zip',
      '',
    ],
  },
};

const run = (file, args, options = {}) =>
  execFileSync(file, args, { stdio: 'inherit', ...options });

/** Returns the path of the program. */
async function download(name) {
  const found = DOWNLOADS[name][system];
  if (!found) throw new Error(`${name} is not set up for ${system}`);
  const [url, sha256] = found;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  const content = Buffer.from(await response.arrayBuffer());
  const actual = createHash('sha256').update(content).digest('hex');
  if (actual !== sha256) throw new Error(`${url} has the checksum ${actual}`);
  const folder = join(home, name);
  await mkdir(folder, { recursive: true });
  const archive = join(home, url.split('/').at(-1));
  writeFileSync(archive, content);
  // Both systems come with a tar that also opens zip files.
  run(windows ? join(env.SystemRoot, 'System32', 'tar.exe') : 'tar', [
    '-xf',
    archive,
    '-C',
    folder,
  ]);
  return join(folder, windows ? `${name}.exe` : name);
}

function start(name, file, args, more = {}) {
  const log = openSync(join(home, `${name}.log`), 'a');
  const child = spawn(file, args, {
    cwd: home,
    detached: true,
    windowsHide: true,
    stdio: ['ignore', log, log],
    env: { ...env, ...more },
  });
  child.unref();
}

async function ready(name, check) {
  for (let attempt = 0; attempt < 240; attempt += 1) {
    if (await check().catch(() => false)) {
      console.log(`${name} is ready`);
      return;
    }
    await sleep(500);
  }
  const log = readFileSync(join(home, `${name}.log`), 'utf8');
  throw new Error(`${name} did not start:\n${log.slice(-5_000)}`);
}

const listens = (port) =>
  new Promise((resolve) => {
    const socket = connect({ host: '127.0.0.1', port });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });

async function startPostgres() {
  const name = `@embedded-postgres/${system}`;
  // Checked by npm against the registry's checksum.
  const install = ['install', '--no-save', '--ignore-scripts', '--prefix', home];
  run('npm', [...install, `${name}@${POSTGRES}`], { shell: windows });
  const native = join(home, 'node_modules', name, 'native');
  if (!windows) {
    const bin = join(native, 'bin');
    for (const file of await readdir(bin)) await chmod(join(bin, file), 0o755);
  }
  const data = join(home, 'postgres');
  const password = join(home, 'postgres-password');
  writeFileSync(password, env.POSTGRES_PASSWORD, { mode: 0o600 });
  const program = (file) => join(native, 'bin', windows ? `${file}.exe` : file);
  const how = ['--username=eclipse', '--auth=scram-sha-256', '--encoding=UTF8', '--locale=C'];
  run(program('initdb'), [`--pgdata=${data}`, `--pwfile=${password}`, ...how]);
  const options = `-c listen_addresses=127.0.0.1 -c port=5432 -c unix_socket_directories=''`;
  const log = join(home, 'postgres.log');
  run(
    program('pg_ctl'),
    ['start', '--wait', `--pgdata=${data}`, `--log=${log}`, `--options=${options}`],
    { stdio: 'ignore' },
  );
  const { default: pg } = await import(
    pathToFileURL(createRequire(join(root, 'apps/api/package.json')).resolve('pg')).href
  );
  const url = new URL(env.DATABASE_URL);
  url.pathname = '/postgres';
  const client = new pg.Client({ connectionString: url.href });
  await client.connect();
  await client.query('CREATE DATABASE eclipse');
  await client.end();
  console.log('postgres is ready');
}

async function startRedis() {
  const args = [
    '--bind',
    '127.0.0.1',
    '--port',
    '6379',
    '--save',
    '',
    '--requirepass',
    env.REDIS_PASSWORD,
  ];
  if (windows) {
    // The Redis for Windows. Its installer starts a service without a password.
    run('choco', ['install', 'memurai-developer', '--yes', '--no-progress']);
    run('powershell', ['-Command', 'Stop-Service Memurai']);
    start('redis', join(env.ProgramFiles, 'Memurai', 'memurai.exe'), args);
  } else {
    run('brew', ['install', '--quiet', 'redis']);
    start('redis', 'redis-server', args);
  }
  await ready('redis', () => listens(6379));
}

async function startStorage() {
  const data = join(home, 'storage');
  await mkdir(data, { recursive: true });
  start(
    'storage',
    await download('weed'),
    [
      'server',
      `-dir=${data}`,
      '-ip=127.0.0.1',
      '-ip.bind=127.0.0.1',
      '-s3',
      '-master.volumeSizeLimitMB=256',
    ],
    { AWS_ACCESS_KEY_ID: env.S3_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY: env.S3_SECRET_ACCESS_KEY },
  );
  await ready('storage', async () => {
    const answer = await fetch('http://127.0.0.1:9333/dir/assign');
    return (await answer.text()).includes('fid') && (await listens(8333));
  });
}

async function startLiveKit() {
  if (!windows) run('brew', ['install', '--quiet', 'livekit']);
  const program = windows ? await download('livekit-server') : 'livekit-server';
  const config = join(home, 'livekit.yaml');
  const dev = readFileSync(join(root, 'infra/livekit/livekit.dev.yaml'), 'utf8');
  writeFileSync(config, dev.replace('host.docker.internal', '127.0.0.1'));
  start('livekit', program, ['--config', config, '--node-ip', '127.0.0.1'], {
    LIVEKIT_KEYS: `${env.LIVEKIT_API_KEY}: ${env.LIVEKIT_API_SECRET}`,
  });
  await ready('livekit', async () => (await fetch('http://127.0.0.1:7880/')).ok);
}

async function startMail() {
  start('mail', await download('mailpit'), [
    '--smtp',
    '127.0.0.1:1025',
    '--listen',
    '127.0.0.1:8025',
  ]);
  await ready('mail', async () => (await fetch('http://127.0.0.1:8025/readyz')).ok);
}

await mkdir(home, { recursive: true });
const results = await Promise.allSettled([
  startPostgres(),
  startRedis(),
  startStorage(),
  startLiveKit(),
  startMail(),
]);
for (const { reason } of results.filter(({ status }) => status === 'rejected')) {
  console.error(reason);
  process.exitCode = 1;
}

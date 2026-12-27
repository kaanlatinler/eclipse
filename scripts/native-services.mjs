/**
 * Starts the services of compose.dev.yml without Docker, on Windows and macOS. For CI, whose
 * machines with these systems cannot run Linux containers. They end with the machine.
 */
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, openSync, readFileSync, writeFileSync } from 'node:fs';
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

loadEnvFile(join(root, '.env'));
const { env } = process;

/** Same versions as in compose.dev.yml. The checksums make sure that nobody exchanged them. */
const DOWNLOADS = {
  postgres: {
    'windows-x64': [
      'https://registry.npmjs.org/@embedded-postgres/windows-x64/-/windows-x64-18.7.0-beta.19.tgz',
      '1a7d083431a33e7a46122f518f5cae9888604bbb4c009ace914bb92ca214e0dc',
    ],
    'darwin-arm64': [
      'https://registry.npmjs.org/@embedded-postgres/darwin-arm64/-/darwin-arm64-18.7.0-beta.19.tgz',
      'e8ac62b2cf2c5aeb3d4da81e77a12cd92683312987c535ccd367992bda3a806a',
    ],
  },
  weed: {
    'windows-x64': [
      'https://github.com/seaweedfs/seaweedfs/releases/download/4.59/windows_amd64.zip',
      '319d9bcf31f5b3bf011519c141a7670cb03db219240353c5a5703f72f8a94481',
    ],
    'darwin-arm64': [
      'https://github.com/seaweedfs/seaweedfs/releases/download/4.59/darwin_arm64.tar.gz',
      'a4264d3e8aacc785be75a8e1b6407724c0d9d64dd398f0ba9d02846be3cdde67',
    ],
  },
  mailpit: {
    'windows-x64': [
      'https://github.com/axllent/mailpit/releases/download/v1.35.1/mailpit-windows-amd64.zip',
      '9d2c3cff5066130b4ec441a6d4e8bc53bc291ad9eaaab640ae120f912d708d27',
    ],
    'darwin-arm64': [
      'https://github.com/axllent/mailpit/releases/download/v1.35.1/mailpit-darwin-arm64.tar.gz',
      'b4a10f859ceaef30f19aa320571a4ea0c885d127e67dcede2bb4da66dd15443a',
    ],
  },
  'livekit-server': {
    'windows-x64': [
      'https://github.com/livekit/livekit/releases/download/v1.14.1/livekit_1.14.1_windows_amd64.zip',
      'e97e314cde8907ed0a99aebca43f569f9e1ddb0a04e995c37bd04c4acf202734',
    ],
  },
};

const run = (file, args, options = {}) =>
  execFileSync(file, args, { stdio: 'inherit', ...options });

/** Returns the folder with what was in it. */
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
  return folder;
}

const downloadProgram = async (name) => join(await download(name), windows ? `${name}.exe` : name);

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
  const native = join(await download('postgres'), 'package', 'native');
  if (!windows) {
    const bin = join(native, 'bin');
    for (const file of await readdir(bin)) await chmod(join(bin, file), 0o755);
  }
  const data = join(home, 'postgres-data');
  const password = join(home, 'postgres-password');
  writeFileSync(password, env.POSTGRES_PASSWORD, { mode: 0o600 });
  const program = (file) => join(native, 'bin', windows ? `${file}.exe` : file);
  const how = ['--username=eclipse', '--auth=scram-sha-256', '--encoding=UTF8', '--locale=C'];
  run(program('initdb'), [`--pgdata=${data}`, `--pwfile=${password}`, ...how]);
  const settings = [
    "listen_addresses = '127.0.0.1'",
    'port = 5432',
    "unix_socket_directories = ''",
  ];
  appendFileSync(join(data, 'postgresql.conf'), `\n${settings.join('\n')}\n`);
  const log = join(home, 'postgres.log');
  // Also lets go of the rights of an administrator, with which Postgres refuses to run.
  const starting = ['start', '--wait', `--pgdata=${data}`, `--log=${log}`];
  try {
    run(program('pg_ctl'), starting, { stdio: 'ignore' });
  } catch (error) {
    throw new Error(`postgres did not start:\n${readFileSync(log, 'utf8')}`, { cause: error });
  }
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
    run('choco', ['install', 'memurai-developer', '--version=4.1.8', '--yes', '--no-progress']);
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
    await downloadProgram('weed'),
    [
      'server',
      `-dir=${data}`,
      '-ip=127.0.0.1',
      '-ip.bind=127.0.0.1',
      '-s3',
      '-master.volumeSizeLimitMB=256',
      // As many as fit on the disk, like the container does. Each bucket takes several.
      '-volume.max=0',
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
  const program = windows ? await downloadProgram('livekit-server') : 'livekit-server';
  const config = join(home, 'livekit.yaml');
  const dev = readFileSync(join(root, 'infra/livekit/livekit.dev.yaml'), 'utf8');
  writeFileSync(config, dev.replace('host.docker.internal', '127.0.0.1'));
  start('livekit', program, ['--config', config, '--node-ip', '127.0.0.1'], {
    LIVEKIT_KEYS: `${env.LIVEKIT_API_KEY}: ${env.LIVEKIT_API_SECRET}`,
  });
  await ready('livekit', async () => (await fetch('http://127.0.0.1:7880/')).ok);
}

async function startMail() {
  start('mail', await downloadProgram('mailpit'), [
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

import { type ChildProcess, spawn } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { once } from 'node:events';
import { rmSync } from 'node:fs';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { createServer, request, type Server } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import type { Duplex } from 'node:stream';
import { basename, dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test';

/** Where the built app expects the API. */
export const API_URL = 'http://127.0.0.1:4000';
const API_PORT = 4100;
const desktopDir = join(import.meta.dirname, '..');
/** Outside of Electron, its package is the path of the program. */
const electronPath = createRequire(import.meta.url)('electron') as string;

/**
 * The real API behind a small reverse proxy. The proxy gives each run its own client address,
 * so runs do not share rate limits, and can be taken away to look like a lost connection.
 */
export class Backend {
  private api?: ChildProcess;
  private proxy?: Server;
  private readonly tunnels = new Set<Duplex>();
  private readonly ip = `198.18.${randomInt(256)}.${randomInt(1, 255)}`;

  async start(): Promise<void> {
    this.api = spawn(process.execPath, ['--env-file-if-exists=../../.env', 'dist/main.js'], {
      cwd: join(desktopDir, '../api'),
      env: { ...process.env, API_PORT: String(API_PORT), TRUSTED_PROXY_HOPS: '1' },
      stdio: 'inherit',
    });
    for (let attempt = 0; ; attempt++) {
      const ready = await fetch(`http://127.0.0.1:${API_PORT}/health/ready`).then(
        (response) => response.ok,
        () => false,
      );
      if (ready) break;
      if (attempt === 100) throw new Error('The API did not start');
      await sleep(200);
    }
    await this.connect();
  }

  async connect(): Promise<void> {
    this.proxy = createServer((incoming, outgoing) => {
      const forwarded = request(
        {
          port: API_PORT,
          host: '127.0.0.1',
          method: incoming.method,
          path: incoming.url,
          headers: { ...incoming.headers, 'x-forwarded-for': this.ip },
        },
        (response) => {
          outgoing.writeHead(response.statusCode ?? 502, response.headers);
          response.pipe(outgoing);
        },
      );
      forwarded.on('error', () => outgoing.destroy());
      incoming.pipe(forwarded);
    });
    this.proxy.on('upgrade', (incoming, client, head) => {
      const forwarded = request({
        port: API_PORT,
        host: '127.0.0.1',
        path: incoming.url,
        headers: { ...incoming.headers, 'x-forwarded-for': this.ip },
      });
      forwarded.on('upgrade', (response, upstream, rest) => {
        const lines = Object.entries(response.headers).map(
          ([name, value]) => `${name}: ${String(value)}`,
        );
        client.write(`HTTP/1.1 101 Switching Protocols\r\n${lines.join('\r\n')}\r\n\r\n`);
        client.write(rest);
        upstream.write(head);
        client.pipe(upstream).pipe(client);
        this.tunnels.add(client);
        client.on('close', () => {
          this.tunnels.delete(client);
          upstream.destroy();
        });
        for (const socket of [client, upstream]) socket.on('error', () => client.destroy());
      });
      forwarded.on('response', () => client.destroy());
      forwarded.on('error', () => client.destroy());
      forwarded.end();
    });
    this.proxy.listen(Number(new URL(API_URL).port), '127.0.0.1');
    await once(this.proxy, 'listening');
  }

  async disconnect(): Promise<void> {
    if (!this.proxy) return;
    const closed = once(this.proxy, 'close');
    this.proxy.close();
    this.proxy.closeAllConnections();
    for (const tunnel of this.tunnels) tunnel.destroy();
    await closed;
    delete this.proxy;
  }

  async stop(): Promise<void> {
    await this.disconnect();
    if (this.api?.exitCode !== null) return;
    this.api.kill('SIGTERM');
    await once(this.api, 'exit');
  }
}

export const newProfile = () => mkdtemp(join(tmpdir(), 'eclipse-e2e-'));

/**
 * A tone and a pause for the microphone, which repeats them. Every app gets its own pitch and
 * rhythm: the same sound from two of them would be echo, which Chromium removes.
 */
function beeps(): Buffer {
  const rate = 48_000;
  const pitch = randomInt(200, 1_200);
  const samples = Int16Array.from({ length: randomInt(rate, 1.6 * rate) }, (_, index) =>
    index < rate / 2 ? 12_000 * Math.sin((2 * Math.PI * pitch * index) / rate) : 0,
  );
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + samples.byteLength, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // One channel
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(samples.byteLength, 40);
  return Buffer.concat([header, Buffer.from(samples.buffer)]);
}

/** Starts the built app with its own profile folder. */
export async function launch(profile: string): Promise<{ app: ElectronApplication; page: Page }> {
  // The process for sound is in a sandbox. On macOS that lets it read nothing but the app itself.
  const sound =
    process.platform === 'darwin'
      ? join(dirname(electronPath), `../Resources/${basename(profile)}.wav`)
      : join(profile, 'microphone.wav');
  await writeFile(sound, beeps());
  // Never with --no-sandbox: the tests are about the sandbox too. They cannot run as root.
  const app = await electron.launch({
    args: [
      '--require',
      join(import.meta.dirname, 'real-keyring.cjs'),
      desktopDir,
      `--user-data-dir=${profile}`,
      // A camera with a moving picture and a microphone that beeps. Permissions stay as they are.
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${sound}`,
      // The windows of a test lie on top of each other. macOS says so, and Chromium then treats
      // the lower ones as hidden: rightly so for people, but here somebody is reading in each.
      '--disable-backgrounding-occluded-windows',
    ],
  });
  if (process.platform === 'darwin') {
    app.on('close', () => {
      rmSync(sound, { force: true });
    });
    // macOS asks the person whether the app may use the camera, and here nobody can answer.
    await app.evaluate(({ systemPreferences }) => {
      systemPreferences.askForMediaAccess = () => Promise.resolve(true);
    });
  }
  return { app, page: await app.firstWindow() };
}

interface Mailbox {
  messages: { ID: string; Subject: string }[];
}

/** The code in the newest mail to this address whose subject starts with `subject`. */
export async function codeFrom(to: string, subject: string): Promise<string> {
  const mailpit = 'http://127.0.0.1:8025/api/v1';
  for (let attempt = 0; attempt < 50; attempt++) {
    const found = await fetch(`${mailpit}/search?query=${encodeURIComponent(`to:"${to}"`)}`);
    const { messages } = (await found.json()) as Mailbox;
    const mail = messages.find((message) => message.Subject.startsWith(subject));
    if (mail) {
      const { Text } = (await (await fetch(`${mailpit}/message/${mail.ID}`)).json()) as {
        Text: string;
      };
      const code = /[0-9A-Z]{5}-[0-9A-Z]{5}/.exec(Text)?.[0];
      if (code) return code;
    }
    await sleep(100);
  }
  throw new Error(`No mail "${subject}" arrived for ${to}`);
}

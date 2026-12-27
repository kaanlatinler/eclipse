import { randomBytes, randomInt } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { type LoginResult, loginResultSchema } from '@eclipse/shared';
import request from 'supertest';
import { z } from 'zod';

const MAILPIT = 'http://127.0.0.1:8025/api/v1';
export const PASSWORD = 'correct horse battery';

export const idOf = (person: Person) => person.tokens?.user.id ?? '';
const group = () => randomInt(0x1000, 0x10000).toString(16);
/**
 * A network of its own. Limits count per network, and the range of IPv4 addresses for tests is so
 * small that two people in one run got the same now and then.
 */
export const randomIp = () => `2001:db8:${group()}:${group()}::1`;

/** Someone with their own address, inbox and device. */
export class Person {
  readonly username = `t_${randomBytes(6).toString('hex')}`;
  email = `${this.username}@test.example`;
  password = PASSWORD;
  ip = randomIp();
  tokens?: LoginResult;

  constructor(private readonly app: NestExpressApplication) {}

  /** An anonymous request, unless `token` or this person's session is used. */
  send(
    method: 'get' | 'post' | 'patch' | 'put' | 'delete',
    path: string,
    body?: object,
    token = this.tokens?.accessToken,
  ): request.Test {
    const client = request(this.app.getHttpServer());
    const call = client[method](`/v1${path}`).set('X-Forwarded-For', this.ip);
    if (token) call.set('Authorization', `Bearer ${token}`);
    return body ? call.send(body) : call;
  }

  register(changes: object = {}): request.Test {
    const { email, username, password } = this;
    return this.send('post', '/auth/register', { email, username, password, ...changes });
  }

  login(changes: object = {}): request.Test {
    const { email, password } = this;
    const device = { name: 'Test device', platform: 'linux', appVersion: '0.0.0' };
    return this.send('post', '/auth/login', { email, password, device, ...changes });
  }

  async signIn(changes: object = {}): Promise<LoginResult> {
    const response = await this.login(changes).expect(200);
    this.tokens = loginResultSchema.parse(response.body);
    return this.tokens;
  }

  verify(code: string): request.Test {
    const { email, password } = this;
    return this.send('post', '/auth/email/verify', { email, password, code });
  }

  /** Registers, verifies the email and signs in. */
  async join(): Promise<this> {
    await this.register().expect(202);
    await this.verify(await codeFrom(this.email, 'Verify')).expect(204);
    await this.signIn();
    return this;
  }
}

const listSchema = z.object({
  messages: z.array(z.object({ ID: z.string(), Subject: z.string() })),
});
const messageSchema = z.object({ Text: z.string() });

async function get<T>(path: string, schema: z.ZodType<T>): Promise<T> {
  const response = await fetch(MAILPIT + path, { headers: { Connection: 'close' } });
  return schema.parse(await response.json());
}

/** Subjects of the mails an address received, newest first. */
export async function subjects(to: string): Promise<string[]> {
  const query = encodeURIComponent(`to:"${to}"`);
  const { messages } = await get(`/search?query=${query}`, listSchema);
  return messages.map((message) => message.Subject);
}

/** Waits for the newest mail whose subject starts with `subject`. */
export async function mailTo(to: string, subject: string, count = 1): Promise<string> {
  const query = encodeURIComponent(`to:"${to}"`);
  for (let attempt = 0; attempt < 60; attempt++) {
    const { messages } = await get(`/search?query=${query}`, listSchema);
    const matching = messages.filter((message) => message.Subject.startsWith(subject));
    if (matching.length >= count && matching[0]) {
      return (await get(`/message/${matching[0].ID}`, messageSchema)).Text;
    }
    await sleep(50);
  }
  throw new Error(`No mail "${subject}" arrived for ${to}`);
}

export async function codeFrom(to: string, subject: string, count = 1): Promise<string> {
  const code = /[0-9A-Z]{5}-[0-9A-Z]{5}/.exec(await mailTo(to, subject, count))?.[0];
  if (!code) throw new Error('The mail has no code');
  return code;
}

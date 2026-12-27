import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { sessionListSchema, tokensSchema } from '@eclipse/shared';
import { SignJWT } from 'jose';
import type { Response } from 'supertest';
import { CleanupService } from '../src/auth/cleanup.service.js';
import { deriveKey } from '../src/auth/keys.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { createTestApp } from './create-test-app.js';
import { codeFrom, mailTo, Person, PASSWORD, randomIp, subjects } from './person.js';

const NEW_PASSWORD = 'another good password';
const codeOf = (response: Response) => (response.body as { error: { code: string } }).error.code;

describe('accounts', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const person = () => new Person(app);

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  });
  afterAll(() => app.close());

  describe('registration', () => {
    it('needs a verified email before signing in', async () => {
      const kaan = person();
      await kaan.register().expect(202);
      const code = await codeFrom(kaan.email, 'Verify');
      expect(codeOf(await kaan.login().expect(401))).toBe('INVALID_CREDENTIALS');
      const typed = ` ${code.toLowerCase().replace('-', ' ')} `;
      await kaan.verify(typed).expect(204);
      // Single use.
      expect(codeOf(await kaan.verify(typed).expect(400))).toBe('INVALID_CODE');
      const { user } = await kaan.signIn();
      expect(user).toMatchObject({ username: kaan.username, email: kaan.email });
      expect((await kaan.send('get', '/users/me').expect(200)).body).toEqual(user);
    });

    it('stores an Argon2id hash and never returns it', async () => {
      const kaan = await person().join();
      const row = await prisma.user.findUniqueOrThrow({ where: { email: kaan.email } });
      expect(row.passwordHash).toMatch(/^\$argon2id\$v=19\$m=47104,t=1,p=1\$/);
      const me = await kaan.send('get', '/users/me');
      expect(JSON.stringify(me.body)).not.toMatch(/argon2|passwordHash/);
    });

    it('does not reveal that an address is registered', async () => {
      const owner = await person().join();
      const probe = (email: string) => {
        const stranger = person();
        stranger.email = email;
        return stranger;
      };
      const taken = probe(owner.email);
      const fresh = person();
      const takenAnswer = await taken.register().expect(202);
      const freshAnswer = await fresh.register().expect(202);
      expect(takenAnswer.body).toEqual(freshAnswer.body);
      expect(await mailTo(owner.email, 'You already have')).toContain(owner.username);

      // Asking for the same usernames again, with other addresses, looks the same too.
      for (const { username } of [taken, fresh]) {
        const again = await person().register({ username }).expect(409);
        expect(codeOf(again)).toBe('USERNAME_TAKEN');
      }
      // The account itself is untouched.
      await owner.signIn();
    });

    it('lets the owner of an inbox replace an unverified registration', async () => {
      const squatter = person();
      squatter.password = 'squatters password';
      await squatter.register().expect(202);
      const oldCode = await codeFrom(squatter.email, 'Verify');

      const owner = person();
      owner.email = squatter.email;
      await owner.register().expect(202);
      const code = await codeFrom(owner.email, 'Verify', 2);
      await owner.verify(oldCode).expect(400);
      await owner.verify(code).expect(204);
      await squatter.login().expect(401);
      expect((await owner.signIn()).user.username).toBe(owner.username);
    });

    it('does not let somebody slip their registration under the owner’s code', async () => {
      const owner = person();
      await owner.register().expect(202);
      await codeFrom(owner.email, 'Verify');
      const intruder = person();
      intruder.email = owner.email;
      intruder.password = 'intruders password';
      await intruder.register().expect(202);
      const newest = await codeFrom(owner.email, 'Verify', 2);

      // The owner reads the newest code and types it into the form that was open.
      expect(codeOf(await owner.verify(newest).expect(400))).toBe('INVALID_CODE');
      await intruder.login().expect(401);
      const row = await prisma.user.findUniqueOrThrow({ where: { email: owner.email } });
      expect(row.emailVerifiedAt).toBeNull();
    });

    it('answers registering and then signing in the same for known and new addresses', async () => {
      const known = person();
      known.email = (await person().join()).email;
      known.password = 'chosen by a stranger';
      const fresh = person();
      const answers = [];
      for (const stranger of [known, fresh]) {
        await stranger.register().expect(202);
        await mailTo(stranger.email, stranger === known ? 'You already have' : 'Verify');
        const answer = await stranger.login();
        answers.push({ status: answer.status, body: answer.body as unknown });
      }
      expect(answers[0]).toEqual(answers[1]);
    });

    it('answers parallel registrations of one address the same, known or not', async () => {
      const { email } = await person().join();
      for (const address of [email, person().email]) {
        const answers = await Promise.all(
          Array.from({ length: 3 }, () => person().register({ email: address })),
        );
        expect(answers.map((answer) => answer.status)).toEqual([202, 202, 202]);
        const { username } = person();
        const racing = await Promise.all([
          person().register({ email: address, username }),
          person().register({ username }),
        ]);
        expect(racing.map((answer) => answer.status).sort()).toEqual([202, 409]);
      }
    });

    it('creates one account when the same username is requested at once', async () => {
      const { username } = person();
      const answers = await Promise.all(
        Array.from({ length: 6 }, () => person().register({ username })),
      );
      expect(answers.map((answer) => answer.status).sort()).toEqual([202, 409, 409, 409, 409, 409]);
    });

    it.each([
      ['a short password', { password: 'short' }, 'password'],
      ['a reserved username', { username: 'Admin' }, 'username'],
      ['a username with markup', { username: '<b>kaan</b>' }, 'username'],
      ['a bad address', { email: 'nobody' }, 'email'],
    ])('explains %s', async (_, change, field) => {
      const response = await person().register(change).expect(400);
      expect(response.body).toMatchObject({
        error: { code: 'VALIDATION_FAILED', fields: { [field]: expect.any(Array) as unknown } },
      });
    });

    it('ignores fields a client must not set', async () => {
      const kaan = person();
      await kaan
        .register({ platformRole: 'ADMIN', emailVerifiedAt: new Date().toISOString() })
        .expect(202);
      await codeFrom(kaan.email, 'Verify');
      const row = await prisma.user.findUniqueOrThrow({ where: { email: kaan.email } });
      expect(row).toMatchObject({ platformRole: 'USER', emailVerifiedAt: null });
    });
  });

  describe('access tokens', () => {
    it('refuses missing, forged, unsigned and foreign tokens', async () => {
      const kaan = await person().join();
      const { userId, id: sid } = await prisma.session.findFirstOrThrow({
        where: { user: { email: kaan.email } },
      });
      const key = deriveKey(process.env['AUTH_SECRET'] ?? '', 'access-token');
      const jwt = (audience = 'eclipse-api', expires = '5m', sub = userId) =>
        new SignJWT({ sid })
          .setProtectedHeader({ alg: 'HS256' })
          .setIssuer('eclipse')
          .setAudience(audience)
          .setSubject(sub)
          .setExpirationTime(expires);
      const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
      const claims = { sub: userId, sid, iss: 'eclipse', aud: 'eclipse-api', exp: 9_999_999_999 };
      const me = (token: string) => kaan.send('get', '/users/me', undefined, token);

      await me(await jwt().sign(key)).expect(200);
      for (const token of [
        '',
        'nonsense',
        `${encode({ alg: 'none' })}.${encode(claims)}.`,
        await jwt().sign(Buffer.alloc(32)),
        await jwt('something-else').sign(key),
        await jwt('eclipse-api', '-1s').sign(key),
        // A valid session, claimed for somebody else.
        await jwt('eclipse-api', '5m', randomUUID()).sign(key),
      ]) {
        const answer = await (token ? me(token) : new Person(app).send('get', '/users/me'));
        expect([answer.status, codeOf(answer)]).toEqual([401, 'UNAUTHENTICATED']);
      }
    });

    it('does not accept a token from a cookie or the query', async () => {
      const kaan = await person().join();
      const token = kaan.tokens?.accessToken ?? '';
      const stranger = new Person(app);
      await stranger
        .send('post', '/auth/logout')
        .set('Cookie', [`accessToken=${token}`, `Authorization=Bearer ${token}`])
        .expect(401);
      await stranger.send('get', `/users/me?access_token=${token}`).expect(401);
      await kaan.send('get', '/users/me').expect(200);
    });
  });

  describe('refresh tokens', () => {
    const refresh = (who: Person, refreshToken: string) =>
      who.send('post', '/auth/refresh', { refreshToken });
    const ageUsedTokens = (email: string) =>
      prisma.refreshToken.updateMany({
        where: { session: { user: { email } }, usedAt: { not: null } },
        data: { usedAt: new Date(Date.now() - 60_000) },
      });

    it('rotates, and stores only hashes', async () => {
      const kaan = await person().join();
      const first = kaan.tokens?.refreshToken ?? '';
      const next = tokensSchema.parse((await refresh(kaan, first).expect(200)).body);
      expect(next.refreshToken).not.toBe(first);
      await kaan.send('get', '/users/me', undefined, next.accessToken).expect(200);
      const rows = await prisma.refreshToken.findMany({
        where: { session: { user: { email: kaan.email } } },
      });
      expect(rows).toHaveLength(2);
      expect(rows.every((row) => row.tokenHash.length === 32)).toBe(true);
    });

    it('ends the session when a used token comes back', async () => {
      const kaan = await person().join();
      const stolen = kaan.tokens?.refreshToken ?? '';
      const next = tokensSchema.parse((await refresh(kaan, stolen).expect(200)).body);
      await ageUsedTokens(kaan.email);

      const thief = new Person(app);
      expect(codeOf(await refresh(thief, stolen).expect(401))).toBe('INVALID_REFRESH_TOKEN');
      // Whoever holds the newest pair is signed out as well.
      await kaan.send('get', '/users/me', undefined, next.accessToken).expect(401);
      await refresh(kaan, next.refreshToken).expect(401);
      const reuse = await prisma.auditLog.findFirst({
        where: { event: 'refresh.reused', user: { email: kaan.email } },
      });
      expect(reuse).not.toBeNull();
    });

    it('lets a client that lost the answer ask again, once', async () => {
      const kaan = await person().join();
      const first = kaan.tokens?.refreshToken ?? '';
      const lost = tokensSchema.parse((await refresh(kaan, first).expect(200)).body);
      const retry = tokensSchema.parse((await refresh(kaan, first).expect(200)).body);
      await ageUsedTokens(kaan.email);
      // The pair that got lost is void. Using it means somebody else received it.
      await refresh(kaan, lost.refreshToken).expect(401);
      await refresh(kaan, retry.refreshToken).expect(401);
    });

    it('gives simultaneous uses at most one retry', async () => {
      const kaan = await person().join();
      const token = kaan.tokens?.refreshToken ?? '';
      const answers = await Promise.all(Array.from({ length: 5 }, () => refresh(kaan, token)));
      expect(answers.filter((answer) => answer.status === 200).length).toBeLessThanOrEqual(2);
      const live = await prisma.session.count({
        where: { user: { email: kaan.email }, revokedAt: null },
      });
      expect(live).toBe(0);
    });

    it('ends with the session', async () => {
      const kaan = await person().join();
      const token = kaan.tokens?.refreshToken ?? '';
      await kaan.send('post', '/auth/logout').expect(204);
      await kaan.send('get', '/users/me').expect(401);
      await refresh(kaan, token).expect(401);
      await refresh(kaan, 'made-up').expect(401);
    });
  });

  describe('sessions', () => {
    it('lists devices, and ends one or all others', async () => {
      const kaan = await person().join();
      const phone = await kaan.login().expect(200);
      const tablet = await kaan.login().expect(200);
      const tokenOf = (answer: Response) => (answer.body as { accessToken: string }).accessToken;
      const list = async () =>
        sessionListSchema.parse((await kaan.send('get', '/auth/sessions').expect(200)).body)
          .sessions;

      const all = await list();
      expect(all).toHaveLength(3);
      expect(all.filter((session) => session.current)).toHaveLength(1);
      expect(all[0]?.ipAddress).toBe(kaan.ip);

      const phoneSession = await kaan.send('get', '/auth/sessions', undefined, tokenOf(phone));
      const phoneId = sessionListSchema
        .parse(phoneSession.body)
        .sessions.find((session) => session.current)?.id;
      await kaan.send('delete', `/auth/sessions/${phoneId ?? ''}`).expect(204);
      await kaan.send('get', '/users/me', undefined, tokenOf(phone)).expect(401);
      await kaan.send('get', '/users/me', undefined, tokenOf(tablet)).expect(200);

      await kaan.send('delete', '/auth/sessions').expect(204);
      await kaan.send('get', '/users/me', undefined, tokenOf(tablet)).expect(401);
      expect(await list()).toHaveLength(1);
    });

    it('hides and protects other people’s sessions', async () => {
      const [kaan, other] = await Promise.all([person().join(), person().join()]);
      const theirs = await prisma.session.findFirstOrThrow({
        where: { user: { email: other.email } },
      });
      await kaan.send('delete', `/auth/sessions/${theirs.id}`).expect(404);
      await kaan.send('delete', `/auth/sessions/${randomUUID()}`).expect(404);
      await kaan.send('delete', '/auth/sessions/1').expect(400);
      await other.send('get', '/users/me').expect(200);
    });

    it('keeps one session per device and never adopts a client’s own ID', async () => {
      const [kaan, other] = await Promise.all([person().join(), person().join()]);
      const base = { name: 'Laptop', platform: 'linux', appVersion: '1.0.0' };
      const first = await kaan.signIn({ device: base });
      const again = await kaan.signIn({ device: { ...base, id: first.deviceId } });
      expect(again.deviceId).toBe(first.deviceId);
      await kaan.send('get', '/users/me', undefined, first.accessToken).expect(401);

      // Another person's device, or an invented one, gets a new record.
      const borrowed = await other.signIn({ device: { ...base, id: first.deviceId } });
      expect(borrowed.deviceId).not.toBe(first.deviceId);
      await kaan.send('get', '/users/me').expect(200);
      const invented = randomUUID();
      const fixed = await other.signIn({ device: { ...base, id: invented }, sessionId: invented });
      expect(fixed.deviceId).not.toBe(invented);
      expect(await prisma.session.count({ where: { id: invented } })).toBe(0);
    });
  });

  describe('passwords', () => {
    it('resets with a code, ends every session and tells the owner', async () => {
      const kaan = await person().join();
      const { email } = kaan;
      await new Person(app).send('post', '/auth/password/forgot', { email }).expect(202);
      const code = await codeFrom(email, 'Reset');
      const reset = (body: object) =>
        new Person(app).send('post', '/auth/password/reset', {
          email,
          code,
          newPassword: NEW_PASSWORD,
          ...body,
        });

      await reset({ code: '00000-00000' }).expect(400);
      // The code belongs to one account.
      const other = await person().join();
      await reset({ email: other.email }).expect(400);
      await reset({}).expect(204);
      await reset({}).expect(400);

      await kaan.send('get', '/users/me').expect(401);
      await kaan.login().expect(401);
      await kaan.signIn({ password: NEW_PASSWORD });
      await mailTo(email, 'Your Eclipse password was changed');
    });

    it('says nothing about unknown addresses, and mails nobody', async () => {
      const nobody = person();
      await nobody.send('post', '/auth/password/forgot', { email: nobody.email }).expect(202);
      await nobody.send('post', '/auth/email/resend', { email: nobody.email }).expect(202);
      // A known address asked later has its mail by now, so an unknown one would too.
      const known = await person().join();
      await known.send('post', '/auth/password/forgot', { email: known.email }).expect(202);
      await codeFrom(known.email, 'Reset');
      expect(await subjects(nobody.email)).toEqual([]);
    });

    it('refuses an expired code', async () => {
      const kaan = await person().join();
      await kaan.send('post', '/auth/password/forgot', { email: kaan.email }).expect(202);
      const code = await codeFrom(kaan.email, 'Reset');
      await prisma.emailToken.updateMany({
        where: { user: { email: kaan.email } },
        data: { expiresAt: new Date(Date.now() - 1) },
      });
      const body = { email: kaan.email, code, newPassword: NEW_PASSWORD };
      await kaan.send('post', '/auth/password/reset', body).expect(400);
    });

    it('accepts a code once when it is sent twice at the same time', async () => {
      const kaan = await person().join();
      await kaan.send('post', '/auth/password/forgot', { email: kaan.email }).expect(202);
      const code = await codeFrom(kaan.email, 'Reset');
      const body = { email: kaan.email, code, newPassword: NEW_PASSWORD };
      const answers = await Promise.all(
        Array.from({ length: 4 }, () => kaan.send('post', '/auth/password/reset', body)),
      );
      expect(answers.map((answer) => answer.status).sort()).toEqual([204, 400, 400, 400]);
    });

    it('changes with the current password and keeps only this session', async () => {
      const kaan = await person().join();
      const elsewhere = await kaan.login().expect(200);
      const change = (currentPassword: string) =>
        kaan.send('post', '/auth/password/change', { currentPassword, newPassword: NEW_PASSWORD });
      expect(codeOf(await change('not my password').expect(403))).toBe('WRONG_PASSWORD');
      await change(PASSWORD).expect(204);
      await kaan.send('get', '/users/me').expect(200);
      const { accessToken } = elsewhere.body as { accessToken: string };
      await kaan.send('get', '/users/me', undefined, accessToken).expect(401);
      await kaan.login().expect(401);
      await kaan.login({ password: NEW_PASSWORD }).expect(200);
    });
  });

  describe('email change', () => {
    it('moves the account only after the new inbox confirms', async () => {
      const kaan = await person().join();
      const newEmail = person().email;
      const ask = (currentPassword: string) =>
        kaan.send('post', '/auth/email/change', { currentPassword, newEmail });
      await ask('not my password').expect(403);
      await ask(PASSWORD).expect(202);
      await kaan.login().expect(200);

      const code = await codeFrom(newEmail, 'Confirm');
      const other = await person().join();
      await other.send('post', '/auth/email/change/confirm', { code }).expect(400);
      await kaan.send('post', '/auth/email/change/confirm', { code }).expect(204);
      await kaan.login().expect(401);
      await kaan.login({ email: newEmail }).expect(200);
      expect(await mailTo(kaan.email, 'Your Eclipse email')).not.toContain(newEmail);
    });

    it('is cancelled by a password reset', async () => {
      const kaan = await person().join();
      const newEmail = person().email;
      const ask = { currentPassword: PASSWORD, newEmail };
      await kaan.send('post', '/auth/email/change', ask).expect(202);
      const change = await codeFrom(newEmail, 'Confirm');
      await kaan.send('post', '/auth/password/forgot', { email: kaan.email }).expect(202);
      const code = await codeFrom(kaan.email, 'Reset');
      const reset = { email: kaan.email, code, newPassword: NEW_PASSWORD };
      await kaan.send('post', '/auth/password/reset', reset).expect(204);
      await kaan.signIn({ password: NEW_PASSWORD });
      await kaan.send('post', '/auth/email/change/confirm', { code: change }).expect(400);
    });

    it('does not reveal that the new address is taken', async () => {
      const [kaan, owner] = await Promise.all([person().join(), person().join()]);
      await kaan
        .send('post', '/auth/email/change', { currentPassword: PASSWORD, newEmail: owner.email })
        .expect(202);
      await mailTo(owner.email, 'You already have');
      expect((await subjects(owner.email)).some((s) => s.startsWith('Confirm'))).toBe(false);
    });
  });

  describe('closing an account', () => {
    it('deactivates until the next sign-in', async () => {
      const kaan = await person().join();
      await kaan.send('post', '/auth/deactivate', { currentPassword: 'wrong' }).expect(403);
      await kaan.send('post', '/auth/deactivate', { currentPassword: PASSWORD }).expect(204);
      await kaan.send('get', '/users/me').expect(401);
      const token = kaan.tokens?.refreshToken ?? '';
      await kaan.send('post', '/auth/refresh', { refreshToken: token }).expect(401);
      await kaan.signIn();
      await kaan.send('get', '/users/me').expect(200);
    });

    it('deletes the person and frees the address', async () => {
      const kaan = await person().join();
      const id = kaan.tokens?.user.id ?? '';
      const { email } = kaan;
      await kaan.send('post', '/auth/delete-account', { currentPassword: PASSWORD }).expect(204);
      await kaan.send('get', '/users/me').expect(401);
      await kaan.login().expect(401);

      const row = await prisma.user.findUniqueOrThrow({
        where: { id },
        include: { profile: true, devices: true, sessions: true, settings: true },
      });
      expect(row).toMatchObject({
        email: null,
        passwordHash: null,
        status: 'DELETED',
        profile: { displayName: 'Deleted user' },
        devices: [],
        sessions: [],
        settings: null,
      });
      expect(row.username).toMatch(/^deleted-/);
      const successor = person();
      successor.email = email;
      await successor.register().expect(202);
      await codeFrom(email, 'Verify', 2);
    });

    it('refuses to delete the owner of a server', async () => {
      const kaan = await person().join();
      const ownerId = kaan.tokens?.user.id ?? '';
      const server = await prisma.server.create({ data: { name: 'Mine', ownerId } });
      const remove = () => kaan.send('post', '/auth/delete-account', { currentPassword: PASSWORD });
      expect(codeOf(await remove().expect(409))).toBe('OWNS_SERVERS');
      await kaan.send('get', '/users/me').expect(200);
      await prisma.server.delete({ where: { id: server.id } });
      await remove().expect(204);
    });

    it('locks out a suspended account at once', async () => {
      const kaan = await person().join();
      await prisma.user.update({ where: { email: kaan.email }, data: { status: 'SUSPENDED' } });
      await kaan.send('get', '/users/me').expect(401);
      expect(codeOf(await kaan.login().expect(403))).toBe('ACCOUNT_SUSPENDED');
      expect(codeOf(await kaan.login({ password: 'wrong' }).expect(401))).toBe(
        'INVALID_CREDENTIALS',
      );
    });
  });

  describe('guessing', () => {
    it('slows down one attacker without locking out the owner', async () => {
      const kaan = await person().join();
      const attacker = person();
      const guess = () => attacker.login({ email: kaan.email, password: 'guess' });
      for (let i = 0; i < 5; i++) await guess().expect(401);
      const blocked = await guess().expect(429);
      expect(codeOf(blocked)).toBe('RATE_LIMITED');
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
      // Even the right password has to wait there.
      await attacker.login({ email: kaan.email, password: PASSWORD }).expect(429);
      await kaan.login().expect(200);
    });

    it('counts parallel guesses before it checks them', async () => {
      const kaan = await person().join();
      const attacker = person();
      const answers = await Promise.all(
        Array.from({ length: 20 }, () => attacker.login({ email: kaan.email, password: 'guess' })),
      );
      expect(answers.filter((answer) => answer.status === 401)).toHaveLength(5);
    });

    it('treats unknown addresses the same', async () => {
      const attacker = person();
      const statuses: number[] = [];
      for (let i = 0; i < 6; i++) statuses.push((await attacker.login()).status);
      expect(statuses).toEqual([401, 401, 401, 401, 401, 429]);
    });

    it('limits one address that tries many accounts', async () => {
      const ip = randomIp();
      const answers: number[] = [];
      for (let i = 0; i < 31; i++) {
        const victim = person();
        victim.ip = ip;
        answers.push((await victim.login()).status);
      }
      expect(answers).toEqual([...Array<number>(30).fill(401), 429]);
    });

    it('limits mail to one inbox, whoever asks', async () => {
      const { email } = person();
      const ask = () => person().send('post', '/auth/password/forgot', { email });
      for (let i = 0; i < 5; i++) await ask().expect(202);
      const blocked = await ask().expect(429);
      // Never long, or a stranger could keep the owner from resetting a password.
      expect(Number(blocked.headers['retry-after'])).toBeLessThanOrEqual(600);
    });

    it('limits how much one person asks for at once, and nobody else', async () => {
      const [kaan, other] = await Promise.all([person().join(), person().join()]);
      const statuses: number[] = [];
      // Each opens a connection of its own, and Windows refuses more than 200 at once.
      for (let round = 0; round < 4; round++) {
        const answers = await Promise.all(
          Array.from({ length: 100 }, () => kaan.send('get', '/users/me')),
        );
        statuses.push(...answers.map(({ status }) => status));
      }
      const counts = Map.groupBy(statuses, (status) => status);
      expect([...counts.keys()].sort()).toEqual([200, 429]);
      expect(counts.get(200)?.length).toBeGreaterThanOrEqual(200);
      await other.send('get', '/users/me').expect(200);
    });

    it('refuses characters that no device or person has in a name', async () => {
      const kaan = await person().join();
      const device = { name: 'Lap\0top', platform: 'linux', appVersion: '1.0.0' };
      await kaan.login({ device }).expect(400);
      await kaan.login({ device: { ...device, name: 'Laptop', appVersion: '1\0' } }).expect(400);
      await kaan.send('post', '/friend-requests', { username: 'mi\0ra' }).expect(400);
    });

    it('limits password checks by a signed-in intruder', async () => {
      const kaan = await person().join();
      const guess = (currentPassword: string) =>
        kaan.send('post', '/auth/deactivate', { currentPassword });
      for (let i = 0; i < 5; i++) await guess('guess').expect(403);
      await guess(PASSWORD).expect(429);
    });
  });

  it('cleans up what expired and nothing else', async () => {
    const [verified, waiting] = [await person().join(), person()];
    await waiting.register().expect(202);
    await codeFrom(waiting.email, 'Verify');
    const exists = async (who: Person) =>
      (await prisma.user.count({ where: { email: who.email } })) === 1;

    await app.get(CleanupService).run();
    expect([await exists(verified), await exists(waiting)]).toEqual([true, true]);
    await verified.send('get', '/users/me').expect(200);
    // Older accounts, not a later clock: that would erase what other tests are registering.
    await prisma.user.updateMany({
      where: { email: { in: [verified.email, waiting.email] } },
      data: { createdAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000) },
    });
    await app.get(CleanupService).run();
    expect([await exists(verified), await exists(waiting)]).toEqual([true, false]);
  });
});

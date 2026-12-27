import { randomUUID } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  attachmentSchema,
  memberPageSchema,
  PICTURE,
  pictureUrlsSchema,
  selfUserSchema,
  serverListSchema,
  serverSchema,
  uploadSchema,
} from '@eclipse/shared';
import { PrismaService } from '../src/database/prisma.service.js';
import { FilesCleanupService } from '../src/files/files-cleanup.service.js';
import { StorageService } from '../src/files/storage.service.js';
import { createTestApp } from './create-test-app.js';
import { idOf, PASSWORD, Person } from './person.js';
import { createServer } from './server-setup.js';

type Purpose = 'ATTACHMENT' | 'AVATAR' | 'SERVER_ICON';

/** Enough of a PNG for whoever only looks at its head. */
function png(width: number, height: number): Buffer {
  const head = Buffer.alloc(25);
  head.writeUInt32BE(13, 0);
  head.write('IHDR', 4, 'latin1');
  head.writeUInt32BE(width, 8);
  head.writeUInt32BE(height, 12);
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([signature, head, deflateSync(Buffer.alloc(64))]);
}
const GOOD = png(PICTURE.pixels, PICTURE.pixels);

describe('pictures', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const join = () => new Person(app).join();

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  });
  afterAll(() => app.close());

  async function put(who: Person, purpose: Purpose, content = GOOD): Promise<string> {
    const body = { purpose, name: 'picture.png', size: content.length };
    const answer = await who.send('post', '/files', body).expect(201);
    const { id, url, headers } = uploadSchema.parse(answer.body);
    const stored = await fetch(url, { method: 'PUT', body: new Uint8Array(content), headers });
    expect(stored.status).toBe(200);
    return id;
  }
  const complete = (who: Person, id: string) => who.send('post', `/files/${id}/complete`);
  async function upload(who: Person, purpose: Purpose): Promise<string> {
    const id = await put(who, purpose);
    attachmentSchema.parse((await complete(who, id).expect(200)).body);
    return id;
  }
  const setAvatar = (who: Person, fileId: string | null) =>
    who.send('put', '/users/me/avatar', { fileId });
  const urls = async (who: Person, ...ids: string[]) =>
    pictureUrlsSchema.parse((await who.send('post', '/files/pictures', { ids }).expect(200)).body)
      .urls;

  it('shows the picture of a person to others, and replaces it', async () => {
    const server = await createServer(app);
    const kaan = await server.addMember();
    const [first, second] = [await upload(kaan, 'AVATAR'), await upload(kaan, 'AVATAR')];
    // Uploaded is not yet shown.
    expect(await urls(kaan, first)).toEqual({});
    const self = selfUserSchema.parse((await setAvatar(kaan, first).expect(200)).body);
    expect(self.avatar).toBe(first);

    const list = await server.owner.send('get', `/servers/${server.id}/members`).expect(200);
    const { items } = memberPageSchema.parse(list.body);
    expect(items.find(({ userId }) => userId === idOf(kaan))?.avatar).toBe(first);
    const shown = await urls(server.owner, first, second, randomUUID());
    expect(Object.keys(shown)).toEqual([first]);
    const response = await fetch(shown[first] ?? '');
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(Buffer.from(await response.arrayBuffer()).equals(GOOD)).toBe(true);

    await setAvatar(kaan, second).expect(200);
    expect(Object.keys(await urls(server.owner, first, second))).toEqual([second]);
    expect((await fetch(shown[first] ?? '')).status).toBe(404);
    const without = await setAvatar(kaan, null).expect(200);
    expect(selfUserSchema.parse(without.body).avatar).toBeNull();
    expect(await urls(kaan, second)).toEqual({});
  });

  it('takes only small PNG files of the one size', async () => {
    const kaan = await join();
    const declare = (name: string, size: number) =>
      kaan.send('post', '/files', { purpose: 'AVATAR', name, size });
    await declare('picture.jpg', 100).expect(422);
    await declare('picture.zip', 100).expect(422);
    await declare('picture.png', PICTURE.maxBytes + 1).expect(422);
    for (const content of [
      png(PICTURE.pixels, PICTURE.pixels + 1),
      png(60_000, 60_000),
      GOOD.subarray(0, 20),
    ]) {
      const id = await put(kaan, 'AVATAR', content);
      await complete(kaan, id).expect(422);
      await setAvatar(kaan, id).expect(422);
    }
  });

  it('takes only an unused picture of the right kind that the person uploaded', async () => {
    const [kaan, mira] = [await join(), await join()];
    const avatar = await upload(kaan, 'AVATAR');
    await setAvatar(mira, avatar).expect(422);
    await setAvatar(kaan, await upload(kaan, 'SERVER_ICON')).expect(422);
    await setAvatar(kaan, await upload(kaan, 'ATTACHMENT')).expect(422);
    await setAvatar(kaan, await put(kaan, 'AVATAR')).expect(422);
    await setAvatar(kaan, randomUUID()).expect(422);

    await setAvatar(kaan, avatar).expect(200);
    // In use, so it can neither be thrown away nor be sent.
    await kaan.send('delete', `/files/${avatar}`).expect(404);
    const server = await createServer(app);
    const room = await server.addChannel({ name: 'room' });
    const spare = await upload(server.owner, 'AVATAR');
    const body = { clientNonce: randomUUID(), content: 'x', attachmentIds: [spare] };
    await server.owner.send('post', `/places/${room.id}/messages`, body).expect(422);
    expect(Object.keys(await urls(kaan, avatar))).toEqual([avatar]);
  });

  it('keeps an attachment out of the public pictures', async () => {
    const server = await createServer(app);
    const room = await server.addChannel({ name: 'room' });
    const file = await upload(server.owner, 'ATTACHMENT');
    const body = { clientNonce: randomUUID(), content: '', attachmentIds: [file] };
    await server.owner.send('post', `/places/${room.id}/messages`, body).expect(201);
    expect(await urls(server.owner, file)).toEqual({});
  });

  it('gives a server its icon, if the member may manage the server', async () => {
    const server = await createServer(app);
    const kaan = await server.addMember();
    const setIcon = (who: Person, fileId: string | null) =>
      who.send('put', `/servers/${server.id}/icon`, { fileId });
    await setIcon(kaan, await upload(kaan, 'SERVER_ICON')).expect(403);
    await setIcon(await join(), null).expect(404);

    const icon = await upload(server.owner, 'SERVER_ICON');
    const changed = await setIcon(server.owner, icon).expect(200);
    expect(serverSchema.parse(changed.body).icon).toBe(icon);
    const list = await kaan.send('get', '/servers').expect(200);
    const { servers } = serverListSchema.parse(list.body);
    expect(servers).toMatchObject([{ id: server.id, icon }]);
    expect(Object.keys(await urls(kaan, icon))).toEqual([icon]);

    await setIcon(server.owner, null).expect(200);
    expect(await urls(kaan, icon)).toEqual({});
  });

  it('takes the icon of a deleted server out of storage at once', async () => {
    const { owner, id } = await createServer(app);
    const icon = await upload(owner, 'SERVER_ICON');
    await owner.send('put', `/servers/${id}/icon`, { fileId: icon }).expect(200);
    const url = (await urls(owner, icon))[icon] ?? '';
    expect((await fetch(url)).status).toBe(200);
    const body = { currentPassword: PASSWORD };
    await owner.send('post', `/servers/${id}/delete`, body).expect(204);
    expect((await fetch(url)).status).toBe(404);
  });

  it('keeps a new picture even if storage cannot delete the old one', async () => {
    const kaan = await join();
    const [first, second] = [await upload(kaan, 'AVATAR'), await upload(kaan, 'AVATAR')];
    await setAvatar(kaan, first).expect(200);
    const storage = app.get(StorageService);
    let tries = 0;
    Object.assign(storage, {
      delete: () => {
        tries++;
        return Promise.reject(new Error('Storage is away'));
      },
    });
    const self = selfUserSchema.parse((await setAvatar(kaan, second).expect(200)).body);
    // What the class itself does is there again.
    Reflect.deleteProperty(storage, 'delete');
    expect(tries).toBe(1);
    expect(self.avatar).toBe(second);
    expect(await urls(kaan, first)).toEqual({});
  });

  it('never leaves a picture on a deleted account', async () => {
    for (let round = 0; round < 5; round++) {
      const kaan = await join();
      const id = await upload(kaan, 'AVATAR');
      const [removed] = await Promise.all([
        kaan.send('post', '/auth/delete-account', { currentPassword: PASSWORD }),
        setAvatar(kaan, id),
        kaan.send('patch', '/users/me/profile', { displayName: 'Still here' }),
      ]);
      expect(removed.status).toBe(204);
      const where = { userId: idOf(kaan) };
      expect(await prisma.userProfile.findUniqueOrThrow({ where })).toMatchObject({
        avatarFileId: null,
        displayName: 'Deleted user',
      });
    }
  });

  it('cleans up what is not used, and what lost its person or server', async () => {
    const server = await createServer(app);
    const kaan = await join();
    const unused = await upload(kaan, 'AVATAR');
    const used = await upload(server.owner, 'AVATAR');
    const [avatar, icon] = [
      await upload(kaan, 'AVATAR'),
      await upload(server.owner, 'SERVER_ICON'),
    ];
    await setAvatar(kaan, avatar).expect(200);
    await setAvatar(server.owner, used).expect(200);
    await server.owner.send('put', `/servers/${server.id}/icon`, { fileId: icon }).expect(200);
    const all = [unused, used, avatar, icon];
    const left = async () => {
      await prisma.storedFile.updateMany({
        where: { id: { in: all } },
        data: { createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000) },
      });
      await app.get(FilesCleanupService).run();
      const files = await prisma.storedFile.findMany({ where: { id: { in: all } } });
      return files.map(({ id }) => id).sort();
    };
    expect(await left()).toEqual([used, avatar, icon].sort());
    const body = { currentPassword: PASSWORD };
    await server.owner.send('post', `/servers/${server.id}/delete`, body).expect(204);
    await kaan.send('post', '/auth/delete-account', body).expect(204);
    expect(await left()).toEqual([used]);
  });
});

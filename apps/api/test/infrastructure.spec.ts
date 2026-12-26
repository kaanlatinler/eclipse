import { randomUUID } from 'node:crypto';
import {
  CreateBucketCommand,
  DeleteBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { RoomServiceClient } from 'livekit-server-sdk';

/** Properties of the local services that the design depends on. */

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. Run: pnpm run setup`);
  return value;
}

describe('object storage', () => {
  const Bucket = `test-${randomUUID()}`;
  const s3 = new S3Client({
    endpoint: required('S3_ENDPOINT'),
    region: required('S3_REGION'),
    forcePathStyle: true,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    credentials: {
      accessKeyId: required('S3_ACCESS_KEY_ID'),
      secretAccessKey: required('S3_SECRET_ACCESS_KEY'),
    },
  });

  const signPut = (Key: string, ContentLength: number) =>
    getSignedUrl(
      s3,
      new PutObjectCommand({ Bucket, Key, ContentLength, ContentType: 'image/png' }),
      { expiresIn: 60, signableHeaders: new Set(['content-length', 'content-type', 'host']) },
    );
  const put = (url: string, body: string, type = 'image/png') =>
    fetch(url, { method: 'PUT', body, headers: { 'Content-Type': type } });

  beforeAll(async () => {
    await s3.send(new CreateBucketCommand({ Bucket }));
  });
  afterAll(async () => {
    await s3.send(new DeleteBucketCommand({ Bucket }));
    s3.destroy();
  });

  it('accepts exactly the upload that was signed, and keeps it private', async () => {
    const Key = randomUUID();
    const url = await signPut(Key, 5);
    expect((await put(url, 'hello')).status).toBe(200);

    const plain = `${required('S3_ENDPOINT')}/${Bucket}/${Key}`;
    expect((await fetch(plain)).status).toBe(403);

    const signed = await getSignedUrl(s3, new GetObjectCommand({ Bucket, Key }), { expiresIn: 60 });
    expect(await (await fetch(signed)).text()).toBe('hello');
    await s3.send(new DeleteObjectCommand({ Bucket, Key }));
  });

  it('refuses another size, type or key', async () => {
    const Key = randomUUID();
    const url = await signPut(Key, 5);
    expect((await put(url, 'hello, longer')).status).toBe(403);
    expect((await put(url, 'hello', 'text/html')).status).toBe(403);
    expect((await put(url.replace(Key, randomUUID()), 'hello')).status).toBe(403);
  });
});

describe('LiveKit', () => {
  const url = required('LIVEKIT_URL').replace(/^ws/, 'http');
  const key = required('LIVEKIT_API_KEY');

  it('lets the API manage rooms, and refuses a wrong secret', async () => {
    const rooms = new RoomServiceClient(url, key, required('LIVEKIT_API_SECRET'));
    const name = `test-${randomUUID()}`;
    await rooms.createRoom({ name, emptyTimeout: 5 });
    expect((await rooms.listRooms([name])).map((room) => room.name)).toEqual([name]);
    await rooms.deleteRoom(name);

    const intruder = new RoomServiceClient(url, key, 'x'.repeat(48));
    await expect(intruder.listRooms()).rejects.toThrow();
  });
});

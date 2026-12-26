import type { NestExpressApplication } from '@nestjs/platform-express';
import { apiErrorSchema, metaSchema } from '@eclipse/shared';
import request from 'supertest';
import { RedisService } from '../src/redis/redis.service.js';
import { createTestApp } from './create-test-app.js';

describe('HTTP foundation', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });
  afterAll(() => app.close());

  const http = () => request(app.getHttpServer());

  it('identifies itself', async () => {
    const response = await http().get('/v1/meta').expect(200);
    expect(metaSchema.parse(response.body).product).toBe('eclipse');
  });

  it('is live and ready', async () => {
    await http().get('/health/live').expect(200);
    await http().get('/health/ready').expect(200);
  });

  it('answers the desktop origin and no other', async () => {
    const own = await http().get('/v1/meta').set('Origin', 'app://eclipse');
    expect(own.headers['access-control-allow-origin']).toBe('app://eclipse');

    for (const origin of ['https://evil.example', 'app://eclipse.evil', 'null']) {
      const foreign = await http().get('/v1/meta').set('Origin', origin);
      expect(foreign.headers['access-control-allow-origin']).toBeUndefined();
    }
  });

  it('never allows cookies and sets none', async () => {
    const response = await http().get('/v1/meta').set('Origin', 'app://eclipse');
    expect(response.headers['access-control-allow-credentials']).toBeUndefined();
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('uses one error shape', async () => {
    const response = await http().get('/v1/nothing-here').expect(404);
    expect(apiErrorSchema.parse(response.body).error.code).toBe('NOT_FOUND');
  });

  it('rejects malformed and oversized bodies without a server error', async () => {
    const post = () => http().post('/v1/meta').set('Content-Type', 'application/json');
    const malformed = await post().send('{"a":').expect(400);
    expect(apiErrorSchema.parse(malformed.body).error.code).toBe('BAD_REQUEST');
    await post()
      .send(JSON.stringify({ a: 'x'.repeat(70_000) }))
      .expect(413);
  });

  // Last: it takes Redis away from this application.
  it('stays live but is not ready without Redis, and does not say why', async () => {
    app.get(RedisService).client.disconnect();
    await http().get('/health/live').expect(200);
    const response = await http().get('/health/ready').expect(503);
    expect(response.body).toEqual({
      error: { code: 'SERVICE_UNAVAILABLE', message: 'Service Unavailable' },
    });
  });
});

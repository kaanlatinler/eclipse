import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';

/** The real application, on real PostgreSQL and Redis. */
export async function createTestApp(): Promise<NestExpressApplication> {
  // Lets each test client have its own address, through X-Forwarded-For.
  process.env['TRUSTED_PROXY_HOPS'] = '1';
  const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = module.createNestApplication<NestExpressApplication>({
    bodyParser: false,
    logger: false,
  });
  configureApp(app);
  await app.init();
  return app;
}

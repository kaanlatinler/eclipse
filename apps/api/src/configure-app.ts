import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { ENV } from './config/config.module.js';
import type { Env } from './config/env.js';
import { ApiErrorFilter } from './http/api-error.filter.js';
import { createValidationPipe } from './http/validation.pipe.js';

/** Everything that shapes requests. Shared by `main.ts` and the integration tests. */
export function configureApp(app: NestExpressApplication): Env {
  const env = app.get<Env>(ENV);
  app.set('trust proxy', env.TRUSTED_PROXY_HOPS);
  app.set('query parser', 'simple');
  app.use(helmet());
  app.useBodyParser('json', { limit: '64kb' });
  // The signature of LiveKit covers the exact text.
  app.useBodyParser('text', { limit: '256kb', type: 'application/webhook+json' });
  app.enableCors({
    origin: env.ALLOWED_ORIGINS,
    credentials: false,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Authorization', 'Content-Type'],
    exposedHeaders: ['Retry-After'],
    maxAge: 600,
  });
  app.setGlobalPrefix('v1', { exclude: ['health/live', 'health/ready'] });
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalFilters(new ApiErrorFilter());
  app.enableShutdownHooks();
  return env;
}

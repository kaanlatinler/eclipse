import 'reflect-metadata';
import { ConsoleLogger, Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configureApp } from './configure-app.js';

const production = process.env['NODE_ENV'] === 'production';

const app = await NestFactory.create<NestExpressApplication>(AppModule, {
  bodyParser: false,
  logger: new ConsoleLogger({
    json: production,
    logLevels: production
      ? ['fatal', 'error', 'warn', 'log']
      : ['fatal', 'error', 'warn', 'log', 'debug'],
  }),
});
const env = configureApp(app);
await app.listen(env.API_PORT, env.API_HOST);
new Logger('Main').log(`Listening on ${await app.getUrl()}`);

import { Inject, Injectable, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { PrismaClient } from '../generated/prisma/client.js';

/** Nothing somebody asks for takes this long. What does is stuck, and holds a connection. */
const LONGEST_MS = 30_000;

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnApplicationShutdown {
  constructor(@Inject(ENV) env: Env) {
    super({
      adapter: new PrismaPg({
        connectionString: env.DATABASE_URL,
        max: env.DATABASE_CONNECTIONS,
        connectionTimeoutMillis: 5_000,
        statement_timeout: LONGEST_MS,
      }),
    });
  }

  async onModuleInit(): Promise<void> {
    await this.ping();
  }

  /** Last, because others still tidy up when the application stops. */
  async onApplicationShutdown(): Promise<void> {
    await this.$disconnect();
  }

  async ping(): Promise<void> {
    await this.$queryRaw`SELECT 1`;
  }
}

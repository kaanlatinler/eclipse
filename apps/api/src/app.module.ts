import { Module } from '@nestjs/common';
import { ConfigModule } from './config/config.module.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthModule } from './health/health.module.js';
import { MetaModule } from './meta/meta.module.js';
import { RedisModule } from './redis/redis.module.js';

@Module({ imports: [ConfigModule, DatabaseModule, RedisModule, HealthModule, MetaModule] })
export class AppModule {}

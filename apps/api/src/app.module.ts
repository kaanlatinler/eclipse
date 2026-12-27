import { Module } from '@nestjs/common';
import { AuditModule } from './audit/audit.module.js';
import { AuthModule } from './auth/auth.module.js';
import { ChannelsModule } from './channels/channels.module.js';
import { ConfigModule } from './config/config.module.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthModule } from './health/health.module.js';
import { MailModule } from './mail/mail.module.js';
import { MetaModule } from './meta/meta.module.js';
import { PermissionsModule } from './permissions/permissions.module.js';
import { RedisModule } from './redis/redis.module.js';
import { ServersModule } from './servers/servers.module.js';
import { ThrottleModule } from './throttle/throttle.module.js';
import { UsersModule } from './users/users.module.js';

@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    RedisModule,
    ThrottleModule,
    AuditModule,
    MailModule,
    AuthModule,
    UsersModule,
    PermissionsModule,
    ChannelsModule,
    ServersModule,
    HealthModule,
    MetaModule,
  ],
})
export class AppModule {}

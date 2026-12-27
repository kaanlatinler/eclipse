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
import { ConversationsModule } from './conversations/conversations.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { AdministrationModule } from './moderation/administration.module.js';
import { SocialModule } from './social/social.module.js';
import { FilesModule } from './files/files.module.js';
import { MediaModule } from './media/media.module.js';
import { MessagingModule } from './messaging/messaging.module.js';
import { GatewayModule } from './realtime/gateway.module.js';
import { RealtimeModule } from './realtime/realtime.module.js';
import { RedisModule } from './redis/redis.module.js';
import { RemovalModule } from './removal/removal.module.js';
import { ServersModule } from './servers/servers.module.js';
import { ThrottleModule } from './throttle/throttle.module.js';
import { UsersModule } from './users/users.module.js';

@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    RedisModule,
    RealtimeModule,
    ThrottleModule,
    AuditModule,
    MailModule,
    AuthModule,
    UsersModule,
    PermissionsModule,
    ChannelsModule,
    ServersModule,
    FilesModule,
    MessagingModule,
    MediaModule,
    ConversationsModule,
    NotificationsModule,
    SocialModule,
    AdministrationModule,
    RemovalModule,
    GatewayModule,
    HealthModule,
    MetaModule,
  ],
})
export class AppModule {}

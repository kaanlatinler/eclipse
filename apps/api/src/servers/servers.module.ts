import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ChannelsModule } from '../channels/channels.module.js';
import { FilesModule } from '../files/files.module.js';
import { ModerationModule } from '../moderation/moderation.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { PermissionsModule } from '../permissions/permissions.module.js';
import { PresenceModule } from '../presence/presence.module.js';
import { SocialPolicyModule } from '../social/social-policy.module.js';
import { InvitationsController } from './invitations.controller.js';
import { InvitationsService } from './invitations.service.js';
import { MembersService } from './members.service.js';
import { ServersController } from './servers.controller.js';
import { ServersService } from './servers.service.js';

@Module({
  imports: [
    AuthModule,
    FilesModule,
    PermissionsModule,
    PresenceModule,
    ChannelsModule,
    ModerationModule,
    NotificationsModule,
    SocialPolicyModule,
  ],
  controllers: [ServersController, InvitationsController],
  providers: [ServersService, MembersService, InvitationsService],
  exports: [ServersService],
})
export class ServersModule {}

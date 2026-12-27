import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { ModerationModule } from '../moderation/moderation.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { PermissionsModule } from '../permissions/permissions.module.js';
import { SocialPolicyModule } from '../social/social-policy.module.js';
import { CallsService } from './calls.service.js';
import { LiveKitService } from './livekit.service.js';
import { MediaController } from './media.controller.js';
import { RoomStore } from './room-store.service.js';
import { RoomsService } from './rooms.service.js';

@Module({
  imports: [
    AuthModule,
    ConversationsModule,
    ModerationModule,
    NotificationsModule,
    PermissionsModule,
    SocialPolicyModule,
  ],
  controllers: [MediaController],
  providers: [CallsService, LiveKitService, RoomStore, RoomsService],
})
export class MediaModule {}

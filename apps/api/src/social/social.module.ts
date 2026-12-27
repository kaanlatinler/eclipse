import { Module } from '@nestjs/common';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { PresenceModule } from '../presence/presence.module.js';
import { FriendsService } from './friends.service.js';
import { SocialController } from './social.controller.js';
import { SocialPolicyModule } from './social-policy.module.js';

@Module({
  imports: [ConversationsModule, NotificationsModule, PresenceModule, SocialPolicyModule],
  controllers: [SocialController],
  providers: [FriendsService],
  exports: [FriendsService],
})
export class SocialModule {}

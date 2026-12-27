import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { PresenceModule } from '../presence/presence.module.js';
import { FriendsService } from './friends.service.js';
import { SocialController } from './social.controller.js';
import { SocialPolicyModule } from './social-policy.module.js';

@Module({
  imports: [NotificationsModule, PresenceModule, SocialPolicyModule],
  controllers: [SocialController],
  providers: [FriendsService],
})
export class SocialModule {}

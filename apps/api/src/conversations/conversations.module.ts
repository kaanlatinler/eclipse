import { Module } from '@nestjs/common';
import { PresenceModule } from '../presence/presence.module.js';
import { SocialPolicyModule } from '../social/social-policy.module.js';
import { ConversationsController } from './conversations.controller.js';
import { ConversationsService } from './conversations.service.js';

@Module({
  imports: [PresenceModule, SocialPolicyModule],
  controllers: [ConversationsController],
  providers: [ConversationsService],
  exports: [ConversationsService],
})
export class ConversationsModule {}

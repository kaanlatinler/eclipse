import { Module } from '@nestjs/common';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { SocialPolicyModule } from '../social/social-policy.module.js';
import { UsersController } from './users.controller.js';
import { UsersService } from './users.service.js';

@Module({
  imports: [ConversationsModule, SocialPolicyModule],
  controllers: [UsersController],
  providers: [UsersService],
  exports: [UsersService, SocialPolicyModule],
})
export class UsersModule {}

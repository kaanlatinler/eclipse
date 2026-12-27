import { Module } from '@nestjs/common';
import { SocialPolicyModule } from '../social/social-policy.module.js';
import { PresenceService } from './presence.service.js';

@Module({
  imports: [SocialPolicyModule],
  providers: [PresenceService],
  exports: [PresenceService],
})
export class PresenceModule {}

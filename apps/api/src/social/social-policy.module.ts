import { Module } from '@nestjs/common';
import { SocialPolicy } from './social-policy.service.js';

@Module({ providers: [SocialPolicy], exports: [SocialPolicy] })
export class SocialPolicyModule {}

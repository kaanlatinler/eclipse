import { Module } from '@nestjs/common';
import { ModerationLogService } from './moderation-log.service.js';

@Module({ providers: [ModerationLogService], exports: [ModerationLogService] })
export class ModerationModule {}

import { Module } from '@nestjs/common';
import { FilesModule } from '../files/files.module.js';
import { ModerationModule } from '../moderation/moderation.module.js';
import { PermissionsModule } from '../permissions/permissions.module.js';
import { LinkPreviewsService } from './link-previews.service.js';
import { MessageReader } from './message-reader.js';
import { MessagesController } from './messages.controller.js';
import { MessagesService } from './messages.service.js';
import { ReactionsService } from './reactions.service.js';
import { ReadingService } from './reading.service.js';

@Module({
  imports: [FilesModule, ModerationModule, PermissionsModule],
  controllers: [MessagesController],
  providers: [
    LinkPreviewsService,
    MessageReader,
    MessagesService,
    ReactionsService,
    ReadingService,
  ],
})
export class MessagingModule {}

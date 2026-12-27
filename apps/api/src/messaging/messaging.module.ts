import { Module } from '@nestjs/common';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { FilesModule } from '../files/files.module.js';
import { ModerationModule } from '../moderation/moderation.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { PermissionsModule } from '../permissions/permissions.module.js';
import { PlacesModule } from '../places/places.module.js';
import { SocialPolicyModule } from '../social/social-policy.module.js';
import { LinkPreviewsService } from './link-previews.service.js';
import { MessageReader } from './message-reader.js';
import { MessagesController } from './messages.controller.js';
import { MessagesService } from './messages.service.js';
import { ReactionsService } from './reactions.service.js';
import { ReadingService } from './reading.service.js';

@Module({
  imports: [
    ConversationsModule,
    FilesModule,
    ModerationModule,
    NotificationsModule,
    PermissionsModule,
    PlacesModule,
    SocialPolicyModule,
  ],
  controllers: [MessagesController],
  providers: [
    LinkPreviewsService,
    MessageReader,
    MessagesService,
    ReactionsService,
    ReadingService,
  ],
  exports: [MessagesService],
})
export class MessagingModule {}

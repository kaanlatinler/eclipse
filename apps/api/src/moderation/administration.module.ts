import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { FilesModule } from '../files/files.module.js';
import { MessagingModule } from '../messaging/messaging.module.js';
import { PermissionsModule } from '../permissions/permissions.module.js';
import { ServersModule } from '../servers/servers.module.js';
import { SocialModule } from '../social/social.module.js';
import { AdministrationController } from './administration.controller.js';
import { AdministrationService } from './administration.service.js';
import { HistoryService } from './history.service.js';
import { ModerationController } from './moderation.controller.js';
import { ModerationModule } from './moderation.module.js';
import { ReportsService } from './reports.service.js';

/** Reports, and what is done about them. The log itself is in `ModerationModule`. */
@Module({
  imports: [
    AuthModule,
    FilesModule,
    MessagingModule,
    ModerationModule,
    PermissionsModule,
    ServersModule,
    SocialModule,
  ],
  controllers: [ModerationController, AdministrationController],
  providers: [AdministrationService, HistoryService, ReportsService],
})
export class AdministrationModule {}

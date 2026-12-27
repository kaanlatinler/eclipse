import { Module } from '@nestjs/common';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { PermissionsModule } from '../permissions/permissions.module.js';
import { PlacesService } from './places.service.js';

@Module({
  imports: [ConversationsModule, PermissionsModule],
  providers: [PlacesService],
  exports: [PlacesService],
})
export class PlacesModule {}

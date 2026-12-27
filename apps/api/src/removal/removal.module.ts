import { Module } from '@nestjs/common';
import { ChannelsModule } from '../channels/channels.module.js';
import { MessagingModule } from '../messaging/messaging.module.js';
import { ServersModule } from '../servers/servers.module.js';
import { RemovalService } from './removal.service.js';

@Module({
  imports: [ChannelsModule, MessagingModule, ServersModule],
  providers: [RemovalService],
})
export class RemovalModule {}

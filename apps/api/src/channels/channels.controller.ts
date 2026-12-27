import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import {
  type Channel,
  type channelListSchema,
  channelOrderSchema,
  createChannelSchema,
  updateChannelSchema,
  idSchema,
} from '@eclipse/shared';
import type { z } from 'zod';
import { type Auth, CurrentAuth } from '../auth/auth.decorators.js';
import { ChannelsService } from './channels.service.js';

const id = { schema: idSchema };

@Controller()
export class ChannelsController {
  constructor(private readonly channels: ChannelsService) {}

  @Get('channels')
  async listAll(@CurrentAuth() { userId }: Auth): Promise<z.output<typeof channelListSchema>> {
    return { channels: await this.channels.listAll(userId) };
  }

  @Post('servers/:serverId/channels')
  create(
    @CurrentAuth() { userId }: Auth,
    @Param('serverId', id) serverId: string,
    @Body({ schema: createChannelSchema }) body: z.output<typeof createChannelSchema>,
  ): Promise<Channel> {
    return this.channels.create(userId, serverId, body);
  }

  @Put('servers/:serverId/channels/order')
  async reorder(
    @CurrentAuth() { userId }: Auth,
    @Param('serverId', id) serverId: string,
    @Body({ schema: channelOrderSchema }) body: z.output<typeof channelOrderSchema>,
  ): Promise<{ channels: Channel[] }> {
    return { channels: await this.channels.reorder(userId, serverId, body) };
  }

  @Patch('channels/:channelId')
  update(
    @CurrentAuth() { userId }: Auth,
    @Param('channelId', id) channelId: string,
    @Body({ schema: updateChannelSchema }) body: z.output<typeof updateChannelSchema>,
  ): Promise<Channel> {
    return this.channels.update(userId, channelId, body);
  }

  @Delete('channels/:channelId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(
    @CurrentAuth() { userId }: Auth,
    @Param('channelId', id) channelId: string,
  ): Promise<void> {
    await this.channels.delete(userId, channelId);
  }
}

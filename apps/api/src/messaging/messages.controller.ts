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
  Query,
} from '@nestjs/common';
import {
  createMessageSchema,
  editMessageSchema,
  emojiSchema,
  idSchema,
  type Message,
  type MessagePage,
  messageQuerySchema,
  readSchema,
  searchQuerySchema,
  type searchResultSchema,
  type unreadSchema,
} from '@eclipse/shared';
import type { z } from 'zod';
import { type Auth, CurrentAuth } from '../auth/auth.decorators.js';
import { MessagesService } from './messages.service.js';
import { ReactionsService } from './reactions.service.js';
import { ReadingService } from './reading.service.js';

const id = { schema: idSchema };
const emoji = { schema: emojiSchema };

@Controller()
export class MessagesController {
  constructor(
    private readonly messages: MessagesService,
    private readonly reactions: ReactionsService,
    private readonly reading: ReadingService,
  ) {}

  @Get('channels/:channelId/messages')
  list(
    @CurrentAuth() { userId }: Auth,
    @Param('channelId', id) channelId: string,
    @Query({ schema: messageQuerySchema }) query: z.output<typeof messageQuerySchema>,
  ): Promise<MessagePage> {
    return this.messages.list(userId, channelId, query);
  }

  @Post('channels/:channelId/messages')
  create(
    @CurrentAuth() { userId }: Auth,
    @Param('channelId', id) channelId: string,
    @Body({ schema: createMessageSchema }) body: z.output<typeof createMessageSchema>,
  ): Promise<Message> {
    return this.messages.create(userId, channelId, body);
  }

  @Get('channels/:channelId/pins')
  async pins(
    @CurrentAuth() { userId }: Auth,
    @Param('channelId', id) channelId: string,
  ): Promise<{ messages: Message[] }> {
    return { messages: await this.reactions.pins(userId, channelId) };
  }

  @Put('channels/:channelId/read')
  @HttpCode(HttpStatus.NO_CONTENT)
  markRead(
    @CurrentAuth() { userId }: Auth,
    @Param('channelId', id) channelId: string,
    @Body({ schema: readSchema }) { messageId }: z.output<typeof readSchema>,
  ): Promise<void> {
    return this.reading.markRead(userId, channelId, messageId);
  }

  @Post('channels/:channelId/typing')
  @HttpCode(HttpStatus.NO_CONTENT)
  typing(
    @CurrentAuth() { userId }: Auth,
    @Param('channelId', id) channelId: string,
  ): Promise<void> {
    return this.reading.typing(userId, channelId);
  }

  @Get('unread')
  async unread(@CurrentAuth() { userId }: Auth): Promise<z.output<typeof unreadSchema>> {
    return { channels: await this.reading.unread(userId) };
  }

  @Get('servers/:serverId/search')
  search(
    @CurrentAuth() { userId }: Auth,
    @Param('serverId', id) serverId: string,
    @Query({ schema: searchQuerySchema }) query: z.output<typeof searchQuerySchema>,
  ): Promise<z.output<typeof searchResultSchema>> {
    return this.reading.search(userId, serverId, query);
  }

  @Patch('messages/:messageId')
  edit(
    @CurrentAuth() { userId }: Auth,
    @Param('messageId', id) messageId: string,
    @Body({ schema: editMessageSchema }) { content }: z.output<typeof editMessageSchema>,
  ): Promise<Message> {
    return this.messages.edit(userId, messageId, content);
  }

  @Delete('messages/:messageId')
  @HttpCode(HttpStatus.NO_CONTENT)
  delete(
    @CurrentAuth() { userId }: Auth,
    @Param('messageId', id) messageId: string,
  ): Promise<void> {
    return this.messages.delete(userId, messageId);
  }

  @Put('messages/:messageId/reactions/:emoji')
  @HttpCode(HttpStatus.NO_CONTENT)
  react(
    @CurrentAuth() { userId }: Auth,
    @Param('messageId', id) messageId: string,
    @Param('emoji', emoji) name: string,
  ): Promise<void> {
    return this.reactions.react(userId, messageId, name, true);
  }

  @Delete('messages/:messageId/reactions/:emoji')
  @HttpCode(HttpStatus.NO_CONTENT)
  unreact(
    @CurrentAuth() { userId }: Auth,
    @Param('messageId', id) messageId: string,
    @Param('emoji', emoji) name: string,
  ): Promise<void> {
    return this.reactions.react(userId, messageId, name, false);
  }

  @Put('messages/:messageId/pin')
  @HttpCode(HttpStatus.NO_CONTENT)
  pin(@CurrentAuth() { userId }: Auth, @Param('messageId', id) messageId: string): Promise<void> {
    return this.reactions.pin(userId, messageId, true);
  }

  @Delete('messages/:messageId/pin')
  @HttpCode(HttpStatus.NO_CONTENT)
  unpin(@CurrentAuth() { userId }: Auth, @Param('messageId', id) messageId: string): Promise<void> {
    return this.reactions.pin(userId, messageId, false);
  }
}

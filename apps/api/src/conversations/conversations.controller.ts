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
  type Conversation,
  createConversationSchema,
  idSchema,
  updateConversationSchema,
} from '@eclipse/shared';
import type { z } from 'zod';
import { type Auth, CurrentAuth } from '../auth/auth.decorators.js';
import { ConversationsService } from './conversations.service.js';

const id = { schema: idSchema };

@Controller('conversations')
export class ConversationsController {
  constructor(private readonly conversations: ConversationsService) {}

  @Get()
  async list(@CurrentAuth() { userId }: Auth): Promise<{ conversations: Conversation[] }> {
    return { conversations: await this.conversations.list(userId) };
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  create(
    @CurrentAuth() { userId }: Auth,
    @Body({ schema: createConversationSchema }) body: z.output<typeof createConversationSchema>,
  ): Promise<Conversation> {
    return this.conversations.create(userId, body);
  }

  @Get(':conversationId')
  get(
    @CurrentAuth() { userId }: Auth,
    @Param('conversationId', id) conversationId: string,
  ): Promise<Conversation> {
    return this.conversations.get(userId, conversationId);
  }

  @Patch(':conversationId')
  rename(
    @CurrentAuth() { userId }: Auth,
    @Param('conversationId', id) conversationId: string,
    @Body({ schema: updateConversationSchema }) { name }: z.output<typeof updateConversationSchema>,
  ): Promise<Conversation> {
    return this.conversations.rename(userId, conversationId, name);
  }

  @Post(':conversationId/hide')
  @HttpCode(HttpStatus.NO_CONTENT)
  hide(
    @CurrentAuth() { userId }: Auth,
    @Param('conversationId', id) conversationId: string,
  ): Promise<void> {
    return this.conversations.hide(userId, conversationId);
  }

  @Put(':conversationId/members/:userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  add(
    @CurrentAuth() { userId }: Auth,
    @Param('conversationId', id) conversationId: string,
    @Param('userId', id) newId: string,
  ): Promise<void> {
    return this.conversations.add(userId, conversationId, newId);
  }

  @Delete(':conversationId/members/:userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentAuth() { userId }: Auth,
    @Param('conversationId', id) conversationId: string,
    @Param('userId', id) targetId: string,
  ): Promise<void> {
    return this.conversations.remove(userId, conversationId, targetId);
  }
}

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
  createFriendRequestSchema,
  type Friends,
  idSchema,
  type Person,
  type Settings,
  updateSettingsSchema,
  type User,
  userSearchSchema,
} from '@eclipse/shared';
import type { z } from 'zod';
import { type Auth, CurrentAuth } from '../auth/auth.decorators.js';
import { FriendsService } from './friends.service.js';

const id = { schema: idSchema };

@Controller()
export class SocialController {
  constructor(private readonly friends: FriendsService) {}

  @Get('users/me/settings')
  settings(@CurrentAuth() { userId }: Auth): Promise<Settings> {
    return this.friends.settings(userId);
  }

  @Patch('users/me/settings')
  changeSettings(
    @CurrentAuth() { userId }: Auth,
    @Body({ schema: updateSettingsSchema }) body: z.output<typeof updateSettingsSchema>,
  ): Promise<Settings> {
    return this.friends.changeSettings(userId, body);
  }

  @Get('users/search')
  async search(
    @CurrentAuth() { userId }: Auth,
    @Query({ schema: userSearchSchema }) { q }: z.output<typeof userSearchSchema>,
  ): Promise<{ people: Person[] }> {
    return { people: await this.friends.search(userId, q) };
  }

  @Get('users/:userId')
  look(@CurrentAuth() auth: Auth, @Param('userId', id) userId: string): Promise<User> {
    return this.friends.look(auth.userId, userId);
  }

  @Get('friends')
  list(@CurrentAuth() { userId }: Auth): Promise<Friends> {
    return this.friends.list(userId);
  }

  @Delete('friends/:userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@CurrentAuth() auth: Auth, @Param('userId', id) userId: string): Promise<void> {
    return this.friends.remove(auth.userId, userId);
  }

  @Post('friend-requests')
  @HttpCode(HttpStatus.NO_CONTENT)
  request(
    @CurrentAuth() { userId }: Auth,
    @Body({ schema: createFriendRequestSchema }) body: z.output<typeof createFriendRequestSchema>,
  ): Promise<void> {
    return this.friends.request(userId, body);
  }

  @Post('friend-requests/:requestId/accept')
  @HttpCode(HttpStatus.NO_CONTENT)
  accept(
    @CurrentAuth() { userId }: Auth,
    @Param('requestId', id) requestId: string,
  ): Promise<void> {
    return this.friends.accept(userId, requestId);
  }

  @Delete('friend-requests/:requestId')
  @HttpCode(HttpStatus.NO_CONTENT)
  dismiss(
    @CurrentAuth() { userId }: Auth,
    @Param('requestId', id) requestId: string,
  ): Promise<void> {
    return this.friends.dismiss(userId, requestId);
  }

  @Put('blocks/:userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  block(@CurrentAuth() auth: Auth, @Param('userId', id) userId: string): Promise<void> {
    return this.friends.block(auth.userId, userId);
  }

  @Delete('blocks/:userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  unblock(@CurrentAuth() auth: Auth, @Param('userId', id) userId: string): Promise<void> {
    return this.friends.unblock(auth.userId, userId);
  }
}

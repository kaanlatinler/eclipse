import { Body, Controller, Get, Patch, Put } from '@nestjs/common';
import { type SelfUser, setPictureSchema, updateProfileSchema } from '@eclipse/shared';
import type { z } from 'zod';
import { type Auth, CurrentAuth } from '../auth/auth.decorators.js';
import { UsersService } from './users.service.js';

@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get('me')
  me(@CurrentAuth() auth: Auth): Promise<SelfUser> {
    return this.users.getSelf(auth.userId);
  }

  @Patch('me/profile')
  updateProfile(
    @CurrentAuth() auth: Auth,
    @Body({ schema: updateProfileSchema }) body: z.output<typeof updateProfileSchema>,
  ): Promise<SelfUser> {
    return this.users.updateProfile(auth.userId, body);
  }

  @Put('me/avatar')
  setAvatar(
    @CurrentAuth() { userId }: Auth,
    @Body({ schema: setPictureSchema }) { fileId }: z.output<typeof setPictureSchema>,
  ): Promise<SelfUser> {
    return this.users.setAvatar(userId, fileId);
  }
}

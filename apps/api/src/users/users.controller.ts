import { Body, Controller, Get, Patch } from '@nestjs/common';
import { type SelfUser, updateProfileSchema } from '@eclipse/shared';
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
}

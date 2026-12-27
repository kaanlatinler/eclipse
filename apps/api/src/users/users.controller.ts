import { Controller, Get } from '@nestjs/common';
import type { SelfUser } from '@eclipse/shared';
import { type Auth, CurrentAuth } from '../auth/auth.decorators.js';
import { UsersService } from './users.service.js';

@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get('me')
  me(@CurrentAuth() auth: Auth): Promise<SelfUser> {
    return this.users.getSelf(auth.userId);
  }
}

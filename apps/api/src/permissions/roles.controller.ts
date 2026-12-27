import {
  Body,
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import {
  createRoleSchema,
  changeMemberRolesSchema,
  type Role,
  roleOrderSchema,
  updateRoleSchema,
  idSchema,
} from '@eclipse/shared';
import type { z } from 'zod';
import { type Auth, CurrentAuth } from '../auth/auth.decorators.js';
import { RolesService } from './roles.service.js';

const id = { schema: idSchema };

@Controller('servers/:serverId')
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @Post('roles')
  create(
    @CurrentAuth() { userId }: Auth,
    @Param('serverId', id) serverId: string,
    @Body({ schema: createRoleSchema }) body: z.output<typeof createRoleSchema>,
  ): Promise<Role> {
    return this.roles.create(userId, serverId, body);
  }

  @Put('roles/order')
  async reorder(
    @CurrentAuth() { userId }: Auth,
    @Param('serverId', id) serverId: string,
    @Body({ schema: roleOrderSchema }) body: z.output<typeof roleOrderSchema>,
  ): Promise<{ roles: Role[] }> {
    return { roles: await this.roles.reorder(userId, serverId, body.roleIds) };
  }

  @Patch('roles/:roleId')
  update(
    @CurrentAuth() { userId }: Auth,
    @Param('serverId', id) serverId: string,
    @Param('roleId', id) roleId: string,
    @Body({ schema: updateRoleSchema }) body: z.output<typeof updateRoleSchema>,
  ): Promise<Role> {
    return this.roles.update(userId, serverId, roleId, body);
  }

  @Delete('roles/:roleId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(
    @CurrentAuth() { userId }: Auth,
    @Param('serverId', id) serverId: string,
    @Param('roleId', id) roleId: string,
  ): Promise<void> {
    await this.roles.delete(userId, serverId, roleId);
  }

  @Patch('members/:userId/roles')
  @HttpCode(HttpStatus.NO_CONTENT)
  async assign(
    @CurrentAuth() { userId }: Auth,
    @Param('serverId', id) serverId: string,
    @Param('userId', id) targetId: string,
    @Body({ schema: changeMemberRolesSchema }) body: z.output<typeof changeMemberRolesSchema>,
  ): Promise<void> {
    await this.roles.assign(userId, serverId, targetId, body);
  }
}

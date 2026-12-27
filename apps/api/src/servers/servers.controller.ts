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
  type banListSchema,
  confirmPasswordSchema,
  createBanSchema,
  createServerSchema,
  type memberPageSchema,
  memberQuerySchema,
  type Server,
  type ServerSummary,
  setPictureSchema,
  transferServerSchema,
  updateMemberSchema,
  updateServerSchema,
  idSchema,
} from '@eclipse/shared';
import type { z } from 'zod';
import { type Auth, CurrentAuth } from '../auth/auth.decorators.js';
import { ClientIp } from '../http/client-ip.js';
import { MembersService } from './members.service.js';
import { ServersService } from './servers.service.js';

type Parsed<Schema extends z.ZodType> = z.output<Schema>;
const id = { schema: idSchema };

@Controller('servers')
export class ServersController {
  constructor(
    private readonly servers: ServersService,
    private readonly members: MembersService,
  ) {}

  @Get()
  async list(@CurrentAuth() { userId }: Auth): Promise<{ servers: ServerSummary[] }> {
    return { servers: await this.servers.list(userId) };
  }

  @Post()
  create(
    @CurrentAuth() { userId }: Auth,
    @Body({ schema: createServerSchema }) body: Parsed<typeof createServerSchema>,
  ): Promise<Server> {
    return this.servers.create(userId, body.name);
  }

  @Put(':serverId/icon')
  setIcon(
    @CurrentAuth() { userId }: Auth,
    @Param('serverId', id) serverId: string,
    @Body({ schema: setPictureSchema }) { fileId }: Parsed<typeof setPictureSchema>,
  ): Promise<Server> {
    return this.servers.setIcon(userId, serverId, fileId);
  }

  @Get(':serverId')
  get(@CurrentAuth() { userId }: Auth, @Param('serverId', id) serverId: string): Promise<Server> {
    return this.servers.get(userId, serverId);
  }

  @Patch(':serverId')
  update(
    @CurrentAuth() { userId }: Auth,
    @Param('serverId', id) serverId: string,
    @Body({ schema: updateServerSchema }) body: Parsed<typeof updateServerSchema>,
  ): Promise<Server> {
    return this.servers.update(userId, serverId, body);
  }

  @Post(':serverId/delete')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(
    @CurrentAuth() { userId }: Auth,
    @Param('serverId', id) serverId: string,
    @Body({ schema: confirmPasswordSchema }) body: Parsed<typeof confirmPasswordSchema>,
    @ClientIp() ip: string,
  ): Promise<void> {
    await this.servers.delete(userId, serverId, body.currentPassword, ip);
  }

  @Post(':serverId/transfer')
  @HttpCode(HttpStatus.NO_CONTENT)
  async transfer(
    @CurrentAuth() { userId }: Auth,
    @Param('serverId', id) serverId: string,
    @Body({ schema: transferServerSchema }) body: Parsed<typeof transferServerSchema>,
  ): Promise<void> {
    await this.servers.transfer(userId, serverId, body);
  }

  @Post(':serverId/leave')
  @HttpCode(HttpStatus.NO_CONTENT)
  async leave(
    @CurrentAuth() { userId }: Auth,
    @Param('serverId', id) serverId: string,
  ): Promise<void> {
    await this.members.leave(userId, serverId);
  }

  @Get(':serverId/members')
  listMembers(
    @CurrentAuth() { userId }: Auth,
    @Param('serverId', id) serverId: string,
    @Query({ schema: memberQuerySchema }) query: Parsed<typeof memberQuerySchema>,
  ): Promise<Parsed<typeof memberPageSchema>> {
    return this.members.list(userId, serverId, query);
  }

  @Patch(':serverId/members/:userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async rename(
    @CurrentAuth() { userId }: Auth,
    @Param('serverId', id) serverId: string,
    @Param('userId', id) targetId: string,
    @Body({ schema: updateMemberSchema }) body: Parsed<typeof updateMemberSchema>,
  ): Promise<void> {
    await this.members.rename(userId, serverId, targetId, body.nickname);
  }

  @Delete(':serverId/members/:userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async kick(
    @CurrentAuth() { userId }: Auth,
    @Param('serverId', id) serverId: string,
    @Param('userId', id) targetId: string,
  ): Promise<void> {
    await this.members.kick(userId, serverId, targetId);
  }

  @Get(':serverId/bans')
  listBans(
    @CurrentAuth() { userId }: Auth,
    @Param('serverId', id) serverId: string,
  ): Promise<Parsed<typeof banListSchema>> {
    return this.members.listBans(userId, serverId);
  }

  @Put(':serverId/bans/:userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async ban(
    @CurrentAuth() { userId }: Auth,
    @Param('serverId', id) serverId: string,
    @Param('userId', id) targetId: string,
    @Body({ schema: createBanSchema }) body: Parsed<typeof createBanSchema>,
  ): Promise<void> {
    await this.members.ban(userId, serverId, targetId, body.reason);
  }

  @Delete(':serverId/bans/:userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async unban(
    @CurrentAuth() { userId }: Auth,
    @Param('serverId', id) serverId: string,
    @Param('userId', id) targetId: string,
  ): Promise<void> {
    await this.members.unban(userId, serverId, targetId);
  }
}

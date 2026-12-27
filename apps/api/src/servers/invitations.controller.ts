import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import {
  createInvitationSchema,
  type Invitation,
  invitationCodeSchema,
  type invitationPreviewSchema,
  idSchema,
  sendInvitationSchema,
} from '@eclipse/shared';
import type { z } from 'zod';
import { type Auth, CurrentAuth } from '../auth/auth.decorators.js';
import { InvitationsService } from './invitations.service.js';

const id = { schema: idSchema };
const code = { schema: invitationCodeSchema };

@Controller()
export class InvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  @Get('servers/:serverId/invitations')
  async list(
    @CurrentAuth() { userId }: Auth,
    @Param('serverId', id) serverId: string,
  ): Promise<{ invitations: Invitation[] }> {
    return { invitations: await this.invitations.list(userId, serverId) };
  }

  @Post('servers/:serverId/invitations')
  create(
    @CurrentAuth() { userId }: Auth,
    @Param('serverId', id) serverId: string,
    @Body({ schema: createInvitationSchema }) body: z.output<typeof createInvitationSchema>,
  ): Promise<Invitation> {
    return this.invitations.create(userId, serverId, body);
  }

  @Delete('servers/:serverId/invitations/:invitationId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async revoke(
    @CurrentAuth() { userId }: Auth,
    @Param('serverId', id) serverId: string,
    @Param('invitationId', id) invitationId: string,
  ): Promise<void> {
    await this.invitations.revoke(userId, serverId, invitationId);
  }

  @Get('invitations/:code')
  preview(
    @CurrentAuth() { userId }: Auth,
    @Param('code', code) value: string,
  ): Promise<z.output<typeof invitationPreviewSchema>> {
    return this.invitations.preview(userId, value);
  }

  @Post('invitations/:code/send')
  @HttpCode(HttpStatus.NO_CONTENT)
  send(
    @CurrentAuth() { userId }: Auth,
    @Param('code', code) value: string,
    @Body({ schema: sendInvitationSchema }) body: z.output<typeof sendInvitationSchema>,
  ): Promise<void> {
    return this.invitations.send(userId, value, body.userId);
  }

  @Post('invitations/:code/accept')
  @HttpCode(HttpStatus.OK)
  async accept(
    @CurrentAuth() { userId }: Auth,
    @Param('code', code) value: string,
  ): Promise<{ serverId: string }> {
    return { serverId: await this.invitations.accept(userId, value) };
  }
}

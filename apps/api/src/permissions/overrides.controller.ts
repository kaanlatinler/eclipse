import { Body, Controller, Get, Param, Patch } from '@nestjs/common';
import { type ChannelOverride, changeOverridesSchema, idSchema } from '@eclipse/shared';
import type { z } from 'zod';
import { type Auth, CurrentAuth } from '../auth/auth.decorators.js';
import { OverridesService } from './overrides.service.js';

const id = { schema: idSchema };

@Controller('channels/:channelId/permissions')
export class OverridesController {
  constructor(private readonly overrides: OverridesService) {}

  @Get()
  async list(
    @CurrentAuth() { userId }: Auth,
    @Param('channelId', id) channelId: string,
  ): Promise<{ overrides: ChannelOverride[] }> {
    return { overrides: await this.overrides.list(userId, channelId) };
  }

  @Patch()
  async change(
    @CurrentAuth() { userId }: Auth,
    @Param('channelId', id) channelId: string,
    @Body({ schema: changeOverridesSchema }) body: z.output<typeof changeOverridesSchema>,
  ): Promise<{ overrides: ChannelOverride[] }> {
    return { overrides: await this.overrides.change(userId, channelId, body.changes) };
  }
}

import { Body, Controller, Get, Param, Put } from '@nestjs/common';
import { type ChannelOverride, overridesSchema } from '@eclipse/shared';
import { z } from 'zod';
import { type Auth, CurrentAuth } from '../auth/auth.decorators.js';
import { OverridesService } from './overrides.service.js';

const id = { schema: z.uuid() };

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

  @Put()
  async replace(
    @CurrentAuth() { userId }: Auth,
    @Param('channelId', id) channelId: string,
    @Body({ schema: overridesSchema }) body: z.output<typeof overridesSchema>,
  ): Promise<{ overrides: ChannelOverride[] }> {
    return { overrides: await this.overrides.replace(userId, channelId, body.overrides) };
  }
}

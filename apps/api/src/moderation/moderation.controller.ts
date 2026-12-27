import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';
import {
  createReportSchema,
  idSchema,
  moderationLogQuerySchema,
  type moderationLogSchema,
  resolveReportSchema,
  type serverReportPageSchema,
  serverReportQuerySchema,
} from '@eclipse/shared';
import type { z } from 'zod';
import { type Auth, CurrentAuth } from '../auth/auth.decorators.js';
import { HistoryService } from './history.service.js';
import { ReportsService } from './reports.service.js';

const id = { schema: idSchema };

@Controller()
export class ModerationController {
  constructor(
    private readonly reports: ReportsService,
    private readonly history: HistoryService,
  ) {}

  @Post('reports')
  @HttpCode(HttpStatus.NO_CONTENT)
  async report(
    @CurrentAuth() { userId }: Auth,
    @Body({ schema: createReportSchema }) body: z.output<typeof createReportSchema>,
  ): Promise<void> {
    await this.reports.create(userId, body);
  }

  @Get('servers/:serverId/reports')
  list(
    @CurrentAuth() { userId }: Auth,
    @Param('serverId', id) serverId: string,
    @Query({ schema: serverReportQuerySchema }) query: z.output<typeof serverReportQuerySchema>,
  ): Promise<z.output<typeof serverReportPageSchema>> {
    return this.reports.inServer(userId, serverId, query);
  }

  @Post('servers/:serverId/reports/:reportId/resolve')
  @HttpCode(HttpStatus.NO_CONTENT)
  async resolve(
    @CurrentAuth() { userId }: Auth,
    @Param('serverId', id) serverId: string,
    @Param('reportId', id) reportId: string,
    @Body({ schema: resolveReportSchema }) body: z.output<typeof resolveReportSchema>,
  ): Promise<void> {
    await this.reports.resolveInServer(userId, serverId, reportId, body);
  }

  @Get('servers/:serverId/moderation-log')
  log(
    @CurrentAuth() { userId }: Auth,
    @Param('serverId', id) serverId: string,
    @Query({ schema: moderationLogQuerySchema }) query: z.output<typeof moderationLogQuerySchema>,
  ): Promise<z.output<typeof moderationLogSchema>> {
    return this.history.ofServer(userId, serverId, query);
  }
}

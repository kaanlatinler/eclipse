import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  adminActionSchema,
  type adminReportPageSchema,
  adminReportQuerySchema,
  type adminServerPageSchema,
  adminServerQuerySchema,
  type AdminUserDetail,
  type adminUserPageSchema,
  adminUserQuerySchema,
  auditLogQuerySchema,
  type auditLogSchema,
  type fileUrlSchema,
  idSchema,
  resolveReportSchema,
} from '@eclipse/shared';
import type { z } from 'zod';
import { AccountService } from '../auth/account.service.js';
import { type Auth, CurrentAuth } from '../auth/auth.decorators.js';
import { PasswordConfirmation } from '../auth/password-confirmation.js';
import { ClientIp } from '../http/client-ip.js';
import { ServersService } from '../servers/servers.service.js';
import { AdministrationService } from './administration.service.js';
import { HistoryService } from './history.service.js';
import { PlatformAdminGuard } from './platform-admin.guard.js';
import { ReportsService } from './reports.service.js';

type Parsed<Schema extends z.ZodType> = z.output<Schema>;
const id = { schema: idSchema };

/** For the people who run this installation of Eclipse. */
@Controller('admin')
@UseGuards(PlatformAdminGuard)
export class AdministrationController {
  constructor(
    private readonly administration: AdministrationService,
    private readonly reports: ReportsService,
    private readonly history: HistoryService,
    private readonly accounts: AccountService,
    private readonly servers: ServersService,
    private readonly passwords: PasswordConfirmation,
  ) {}

  @Get('reports')
  listReports(
    @CurrentAuth() { userId }: Auth,
    @Query({ schema: adminReportQuerySchema }) query: Parsed<typeof adminReportQuerySchema>,
  ): Promise<Parsed<typeof adminReportPageSchema>> {
    return this.reports.forPlatform(userId, query);
  }

  @Post('reports/:id/resolve')
  @HttpCode(HttpStatus.NO_CONTENT)
  async resolve(
    @CurrentAuth() { userId }: Auth,
    @Param('id', id) reportId: string,
    @Body({ schema: resolveReportSchema }) body: Parsed<typeof resolveReportSchema>,
    @ClientIp() ip: string,
  ): Promise<void> {
    await this.reports.resolveForPlatform(userId, reportId, body, ip);
  }

  @Post('reports/:id/remove-message')
  @HttpCode(HttpStatus.NO_CONTENT)
  async removeMessage(
    @CurrentAuth() { userId }: Auth,
    @Param('id', id) reportId: string,
    @ClientIp() ip: string,
  ): Promise<void> {
    await this.reports.removeMessage(userId, reportId, ip);
  }

  @Get('reports/:id/files/:fileId/url')
  openFile(
    @CurrentAuth() { userId }: Auth,
    @Param('id', id) reportId: string,
    @Param('fileId', id) fileId: string,
    @ClientIp() ip: string,
  ): Promise<Parsed<typeof fileUrlSchema>> {
    return this.reports.openFile(userId, reportId, fileId, ip);
  }

  @Get('users')
  listUsers(
    @CurrentAuth() { userId }: Auth,
    @Query({ schema: adminUserQuerySchema }) query: Parsed<typeof adminUserQuerySchema>,
  ): Promise<Parsed<typeof adminUserPageSchema>> {
    return this.administration.users(userId, query);
  }

  @Get('users/:id')
  user(
    @CurrentAuth() { userId: adminId }: Auth,
    @Param('id', id) userId: string,
  ): Promise<AdminUserDetail> {
    return this.administration.user(adminId, userId);
  }

  @Post('users/:id/suspend')
  @HttpCode(HttpStatus.NO_CONTENT)
  async suspend(
    @CurrentAuth() { userId }: Auth,
    @Param('id', id) targetId: string,
    @Body({ schema: adminActionSchema }) body: Parsed<typeof adminActionSchema>,
    @ClientIp() ip: string,
  ): Promise<void> {
    await this.passwords.confirm(userId, body.currentPassword);
    await this.accounts.suspend(userId, targetId, body.reason, ip);
  }

  @Post('users/:id/reinstate')
  @HttpCode(HttpStatus.NO_CONTENT)
  async reinstate(
    @CurrentAuth() { userId }: Auth,
    @Param('id', id) targetId: string,
    @ClientIp() ip: string,
  ): Promise<void> {
    await this.accounts.reinstate(userId, targetId, ip);
  }

  @Get('servers')
  listServers(
    @CurrentAuth() { userId }: Auth,
    @Query({ schema: adminServerQuerySchema }) query: Parsed<typeof adminServerQuerySchema>,
  ): Promise<Parsed<typeof adminServerPageSchema>> {
    return this.administration.servers(userId, query);
  }

  @Post('servers/:id/delete')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteServer(
    @CurrentAuth() { userId }: Auth,
    @Param('id', id) serverId: string,
    @Body({ schema: adminActionSchema }) body: Parsed<typeof adminActionSchema>,
    @ClientIp() ip: string,
  ): Promise<void> {
    await this.passwords.confirm(userId, body.currentPassword);
    await this.servers.deleteAsPlatform(userId, serverId, body.reason, ip);
  }

  @Get('audit-log')
  auditLog(
    @CurrentAuth() { userId }: Auth,
    @Query({ schema: auditLogQuerySchema }) query: Parsed<typeof auditLogQuerySchema>,
  ): Promise<Parsed<typeof auditLogSchema>> {
    return this.history.ofAccounts(userId, query);
  }
}

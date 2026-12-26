import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import {
  changeEmailSchema,
  changePasswordSchema,
  confirmEmailChangeSchema,
  confirmPasswordSchema,
  type sessionListSchema,
} from '@eclipse/shared';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import { ClientIp } from '../http/client-ip.js';
import { AccountService } from './account.service.js';
import { type Auth, CurrentAuth } from './auth.decorators.js';
import { SessionService } from './session.service.js';

type Parsed<Schema extends z.ZodType> = z.output<Schema>;

/** What a signed-in person can do with their own account. */
@Controller('auth')
export class AccountController {
  constructor(
    private readonly accounts: AccountService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
  ) {}

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(@CurrentAuth() auth: Auth): Promise<void> {
    await this.sessions.revoke({ id: auth.sessionId }, 'logout');
  }

  @Get('sessions')
  async list(@CurrentAuth() auth: Auth): Promise<Parsed<typeof sessionListSchema>> {
    return { sessions: await this.sessions.list(auth) };
  }

  /** Signs out every other device. */
  @Delete('sessions')
  @HttpCode(HttpStatus.NO_CONTENT)
  async revokeOthers(@CurrentAuth() auth: Auth, @ClientIp() ip: string): Promise<void> {
    const { userId, sessionId } = auth;
    const count = await this.sessions.revoke({ userId, id: { not: sessionId } }, 'revoked');
    await this.audit.record({ event: 'sessions.revoked', userId, ip, metadata: { count } });
  }

  @Delete('sessions/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async revoke(
    @CurrentAuth() { userId }: Auth,
    @Param('id', { schema: z.uuid() }) id: string,
    @ClientIp() ip: string,
  ): Promise<void> {
    // Scoped to the caller, so another person's session looks like a missing one.
    if ((await this.sessions.revoke({ id, userId }, 'revoked')) === 0) {
      throw new NotFoundException();
    }
    await this.audit.record({
      event: 'session.revoked',
      userId,
      ip,
      metadata: { sessionId: id },
    });
  }

  @Post('password/change')
  @HttpCode(HttpStatus.NO_CONTENT)
  async changePassword(
    @CurrentAuth() auth: Auth,
    @Body({ schema: changePasswordSchema }) body: Parsed<typeof changePasswordSchema>,
    @ClientIp() ip: string,
  ): Promise<void> {
    await this.accounts.changePassword(auth, body.currentPassword, body.newPassword, ip);
  }

  @Post('email/change')
  @HttpCode(HttpStatus.ACCEPTED)
  async changeEmail(
    @CurrentAuth() auth: Auth,
    @Body({ schema: changeEmailSchema }) body: Parsed<typeof changeEmailSchema>,
    @ClientIp() ip: string,
  ): Promise<void> {
    await this.accounts.requestEmailChange(auth, body.currentPassword, body.newEmail, ip);
  }

  @Post('email/change/confirm')
  @HttpCode(HttpStatus.NO_CONTENT)
  async confirmEmail(
    @CurrentAuth() auth: Auth,
    @Body({ schema: confirmEmailChangeSchema }) body: Parsed<typeof confirmEmailChangeSchema>,
    @ClientIp() ip: string,
  ): Promise<void> {
    await this.accounts.confirmEmailChange(auth, body.code, ip);
  }

  @Post('deactivate')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deactivate(
    @CurrentAuth() auth: Auth,
    @Body({ schema: confirmPasswordSchema }) body: Parsed<typeof confirmPasswordSchema>,
    @ClientIp() ip: string,
  ): Promise<void> {
    await this.accounts.deactivate(auth, body.currentPassword, ip);
  }

  @Post('delete-account')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(
    @CurrentAuth() auth: Auth,
    @Body({ schema: confirmPasswordSchema }) body: Parsed<typeof confirmPasswordSchema>,
    @ClientIp() ip: string,
  ): Promise<void> {
    await this.accounts.delete(auth, body.currentPassword, ip);
  }
}

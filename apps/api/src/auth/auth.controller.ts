import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import {
  emailOnlySchema,
  type LoginResult,
  loginSchema,
  refreshSchema,
  registerSchema,
  resetPasswordSchema,
  type tokensSchema,
  verifyEmailSchema,
} from '@eclipse/shared';
import type { z } from 'zod';
import { ClientIp } from '../http/client-ip.js';
import { ThrottleService } from '../throttle/throttle.service.js';
import { AccountService } from './account.service.js';
import { Public } from './auth.decorators.js';
import { LoginService } from './login.service.js';
import { RegistrationService } from './registration.service.js';
import { SessionService } from './session.service.js';
import { throttleFor } from './throttle-policies.js';

type Parsed<Schema extends z.ZodType> = z.output<Schema>;

/** What a person can do before signing in. */
@Public()
@Controller('auth')
export class AuthController {
  constructor(
    private readonly registration: RegistrationService,
    private readonly logins: LoginService,
    private readonly accounts: AccountService,
    private readonly sessions: SessionService,
    private readonly throttle: ThrottleService,
  ) {}

  @Post('register')
  @HttpCode(HttpStatus.ACCEPTED)
  async register(
    @Body({ schema: registerSchema }) body: Parsed<typeof registerSchema>,
    @ClientIp() ip: string,
  ): Promise<void> {
    await this.registration.register(body, ip);
  }

  @Post('email/resend')
  @HttpCode(HttpStatus.ACCEPTED)
  async resend(
    @Body({ schema: emailOnlySchema }) body: Parsed<typeof emailOnlySchema>,
    @ClientIp() ip: string,
  ): Promise<void> {
    await this.registration.resend(body.email, ip);
  }

  @Post('email/verify')
  @HttpCode(HttpStatus.NO_CONTENT)
  async verify(
    @Body({ schema: verifyEmailSchema }) body: Parsed<typeof verifyEmailSchema>,
    @ClientIp() ip: string,
  ): Promise<void> {
    await this.registration.verify(body.email, body.code, ip);
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  login(
    @Body({ schema: loginSchema }) body: Parsed<typeof loginSchema>,
    @ClientIp() ip: string,
  ): Promise<LoginResult> {
    return this.logins.login(body, ip);
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Body({ schema: refreshSchema }) body: Parsed<typeof refreshSchema>,
    @ClientIp() ip: string,
  ): Promise<Parsed<typeof tokensSchema>> {
    await this.throttle.attempt(throttleFor.refresh(ip));
    return this.sessions.refresh(body.refreshToken, ip);
  }

  @Post('password/forgot')
  @HttpCode(HttpStatus.ACCEPTED)
  async forgot(
    @Body({ schema: emailOnlySchema }) body: Parsed<typeof emailOnlySchema>,
    @ClientIp() ip: string,
  ): Promise<void> {
    await this.accounts.forgotPassword(body.email, ip);
  }

  @Post('password/reset')
  @HttpCode(HttpStatus.NO_CONTENT)
  async reset(
    @Body({ schema: resetPasswordSchema }) body: Parsed<typeof resetPasswordSchema>,
    @ClientIp() ip: string,
  ): Promise<void> {
    await this.accounts.resetPassword(body.email, body.code, body.newPassword, ip);
  }
}

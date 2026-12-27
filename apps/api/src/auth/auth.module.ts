import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ModerationModule } from '../moderation/moderation.module.js';
import { UsersModule } from '../users/users.module.js';
import { AccessTokenService } from './access-token.service.js';
import { AccountController } from './account.controller.js';
import { AccountService } from './account.service.js';
import { AuthController } from './auth.controller.js';
import { AuthGuard } from './auth.guard.js';
import { CleanupService } from './cleanup.service.js';
import { EmailCodeService } from './email-code.service.js';
import { LoginService } from './login.service.js';
import { PasswordConfirmation } from './password-confirmation.js';
import { PasswordHasher } from './password-hasher.js';
import { RegistrationService } from './registration.service.js';
import { SessionService } from './session.service.js';

@Module({
  imports: [UsersModule, ModerationModule],
  controllers: [AuthController, AccountController],
  providers: [
    AccessTokenService,
    AccountService,
    CleanupService,
    EmailCodeService,
    LoginService,
    PasswordConfirmation,
    PasswordHasher,
    RegistrationService,
    SessionService,
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
  exports: [AccessTokenService, AccountService, PasswordConfirmation, SessionService],
})
export class AuthModule {}

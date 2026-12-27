import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { ErrorCode } from '@eclipse/shared';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { isUniqueViolation } from '../database/unique-violation.js';
import type { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../http/api-error.js';
import { MailService } from '../mail/mail.service.js';
import { ModerationLogService } from '../moderation/moderation-log.service.js';
import { ThrottleService } from '../throttle/throttle.service.js';
import { SocialPolicy } from '../social/social-policy.service.js';
import { UsersService } from '../users/users.service.js';
import type { Auth } from './auth.decorators.js';
import { EmailCodeService } from './email-code.service.js';
import { RealtimePublisher } from '../realtime/realtime.publisher.js';
import { lockEmail, lockUser } from './lock-user.js';
import { mails } from './mails.js';
import { PasswordConfirmation, wrongPassword } from './password-confirmation.js';
import { PasswordHasher } from './password-hasher.js';
import { SessionService } from './session.service.js';
import { throttleFor } from './throttle-policies.js';

/** Changes to an existing account's credentials and life. */
@Injectable()
export class AccountService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly throttle: ThrottleService,
    private readonly passwords: PasswordConfirmation,
    private readonly hasher: PasswordHasher,
    private readonly codes: EmailCodeService,
    private readonly sessions: SessionService,
    private readonly users: UsersService,
    private readonly policy: SocialPolicy,
    private readonly mail: MailService,
    private readonly audit: AuditService,
    private readonly log: ModerationLogService,
    private readonly realtime: RealtimePublisher,
  ) {}

  /** Says nothing about whether the address is known. */
  async forgotPassword(email: string, ip: string): Promise<void> {
    await this.throttle.attempt(...throttleFor.mail(email, ip));
    this.mail.sendLater(async () => {
      const known = await this.prisma.user.findUnique({ where: { email } });
      if (!known?.emailVerifiedAt) return null;
      return this.prisma.$transaction(async (tx) => {
        const user = await lockUser(known.id, tx);
        // A suspension also voids the codes that are on their way.
        if (user.email !== email || user.status === 'SUSPENDED') return null;
        await this.audit.record({ event: 'password.reset_requested', userId: known.id, ip }, tx);
        return mails.resetPassword(email, await this.codes.issue(known.id, 'RESET_PASSWORD', tx));
      });
    });
  }

  async resetPassword(email: string, code: string, newPassword: string, ip: string): Promise<void> {
    await this.throttle.attempt(...throttleFor.code(email, ip));
    const passwordHash = await this.hasher.hash(newPassword);
    const userId = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { email }, select: { id: true } });
      if (user) await lockUser(user.id, tx);
      const { userId } = await this.codes.consume(user?.id, 'RESET_PASSWORD', code, tx);
      await tx.user.update({ where: { id: userId }, data: { passwordHash } });
      await this.codes.voidAll(userId, tx);
      await this.sessions.revoke({ userId }, 'password_reset', tx);
      await this.audit.record({ event: 'password.reset', userId, ip }, tx);
      return userId;
    });
    await this.realtime.sessionsChanged(userId);
    this.mail.send(mails.passwordChanged(email));
  }

  async changePassword(
    auth: Auth,
    currentPassword: string,
    newPassword: string,
    ip: string,
  ): Promise<void> {
    const proof = await this.passwords.confirm(auth.userId, currentPassword);
    const passwordHash = await this.hasher.hash(newPassword);
    const email = await this.withProof(auth, proof, async (tx, user) => {
      await tx.user.update({ where: { id: auth.userId }, data: { passwordHash } });
      await this.codes.voidAll(auth.userId, tx);
      await this.revokeOthers(auth, 'password_changed', tx);
      await this.audit.record({ event: 'password.changed', userId: auth.userId, ip }, tx);
      return user.email;
    });
    await this.realtime.sessionsChanged(auth.userId);
    this.mail.send(mails.passwordChanged(email));
  }

  /** Answers the same when the new address already has an account. That owner is told. */
  async requestEmailChange(
    auth: Auth,
    currentPassword: string,
    newEmail: string,
    ip: string,
  ): Promise<void> {
    await this.throttle.attempt(...throttleFor.mail(newEmail, ip));
    const message = await this.withProof(
      auth,
      await this.passwords.confirm(auth.userId, currentPassword),
      async (tx) => {
        await this.audit.record({ event: 'email.change_requested', userId: auth.userId, ip }, tx);
        const code = await this.codes.issue(auth.userId, 'CHANGE_EMAIL', tx, newEmail);
        const owner = await tx.user.findUnique({ where: { email: newEmail } });
        return owner?.emailVerifiedAt
          ? mails.alreadyRegistered(newEmail, owner.username)
          : mails.confirmNewEmail(newEmail, code);
      },
    );
    this.mail.send(message);
  }

  async confirmEmailChange(auth: Auth, code: string, ip: string): Promise<void> {
    await this.throttle.attempt(...throttleFor.code(auth.userId, ip));
    let changed: { from: string | null; to: string };
    try {
      changed = await this.prisma.$transaction(async (tx) => {
        const user = await lockUser(auth.userId, tx);
        const { newEmail } = await this.codes.consume(auth.userId, 'CHANGE_EMAIL', code, tx);
        if (!newEmail) throw new Error('An email change has no address');
        await lockEmail(newEmail, tx);
        // The code proves who reads this inbox. An unverified registration does not.
        await tx.user.deleteMany({ where: { email: newEmail, emailVerifiedAt: null } });
        await tx.user.update({ where: { id: auth.userId }, data: { email: newEmail } });
        await this.codes.voidAll(auth.userId, tx);
        await this.revokeOthers(auth, 'email_changed', tx);
        await this.audit.record({ event: 'email.changed', userId: auth.userId, ip }, tx);
        return { from: user.email, to: newEmail };
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      throw new ApiError(
        HttpStatus.CONFLICT,
        ErrorCode.EMAIL_TAKEN,
        'Another account uses this address now',
      );
    }
    await this.realtime.sessionsChanged(auth.userId);
    if (changed.from) this.mail.send(mails.emailChanged(changed.from, changed.to));
  }

  /** Signing in again brings the account back. */
  async deactivate(auth: Auth, currentPassword: string, ip: string): Promise<void> {
    await this.withProof(
      auth,
      await this.passwords.confirm(auth.userId, currentPassword),
      async (tx) => {
        await tx.user.update({ where: { id: auth.userId }, data: { status: 'DEACTIVATED' } });
        await this.sessions.revoke({ userId: auth.userId }, 'account_closed', tx);
        await this.audit.record({ event: 'account.deactivated', userId: auth.userId, ip }, tx);
      },
    );
    await this.realtime.sessionsChanged(auth.userId);
  }

  async delete(auth: Auth, currentPassword: string, ip: string): Promise<void> {
    const contacts = await this.policy.contactsOf(auth.userId);
    await this.withProof(
      auth,
      await this.passwords.confirm(auth.userId, currentPassword),
      async (tx) => {
        await this.users.erase(auth.userId, tx);
        await this.audit.record({ event: 'account.deleted', userId: auth.userId, ip }, tx);
      },
      (tx) => this.users.lockPlacesOf(auth.userId, tx),
    );
    await this.realtime.sessionsChanged(auth.userId);
    // Their lists still show who was there.
    if (contacts.size > 0) this.realtime.toUsers(contacts, 'friends:changed', {});
  }

  /**
   * For the platform's administrators. The caller has checked that it is one. An administrator
   * cannot shut out another: that takes the server's command line.
   */
  async suspend(adminId: string, userId: string, reason: string, ip: string): Promise<void> {
    const contacts = await this.policy.contactsOf(userId);
    const { email, username } = await this.prisma.$transaction(async (tx) => {
      const user = await this.lockForAdmin(userId, tx);
      if (user.platformRole === 'ADMIN') {
        throw conflict('Administrators of Eclipse can’t be suspended here');
      }
      if (user.status === 'SUSPENDED') throw conflict('This account is already suspended');
      await tx.user.update({ where: { id: userId }, data: { status: 'SUSPENDED' } });
      await this.codes.voidAll(userId, tx);
      await this.sessions.revoke({ userId }, 'suspended', tx);
      await this.log.record(
        {
          action: 'USER_SUSPENDED',
          actorId: adminId,
          targetUserId: userId,
          reason,
          details: { was: user.status },
        },
        tx,
      );
      const metadata = { targetUserId: userId, username: user.username };
      await this.audit.record({ event: 'admin.user_suspended', userId: adminId, ip, metadata }, tx);
      return user;
    });
    await this.realtime.sessionsChanged(userId);
    if (contacts.size > 0) this.realtime.toUsers(contacts, 'friends:changed', {});
    this.mail.send(mails.suspended(email, username, reason));
  }

  /** The account is again what it was before. */
  async reinstate(adminId: string, userId: string, ip: string): Promise<void> {
    const { email, username } = await this.prisma.$transaction(async (tx) => {
      const user = await this.lockForAdmin(userId, tx);
      if (user.status !== 'SUSPENDED') throw conflict('This account is not suspended');
      const deactivated = await this.log.wasDeactivated(userId, tx);
      await tx.user.update({
        where: { id: userId },
        data: { status: deactivated ? 'DEACTIVATED' : 'ACTIVE' },
      });
      await this.log.record(
        { action: 'USER_REINSTATED', actorId: adminId, targetUserId: userId },
        tx,
      );
      const metadata = { targetUserId: userId, username: user.username };
      await this.audit.record(
        { event: 'admin.user_reinstated', userId: adminId, ip, metadata },
        tx,
      );
      return user;
    });
    const contacts = await this.policy.contactsOf(userId);
    if (contacts.size > 0) this.realtime.toUsers(contacts, 'friends:changed', {});
    this.mail.send(mails.reinstated(email, username));
  }

  /** 404 for an account that is gone, or was never confirmed. */
  private async lockForAdmin(userId: string, tx: Prisma.TransactionClient) {
    await tx.$queryRaw`SELECT 1 FROM "users" WHERE "id" = ${userId}::uuid FOR UPDATE`;
    const user = await tx.user.findFirst({
      where: { id: userId, emailVerifiedAt: { not: null }, status: { not: 'DELETED' } },
      select: { username: true, email: true, status: true, platformRole: true },
    });
    if (!user?.email) throw new NotFoundException();
    return { ...user, email: user.email };
  }

  private revokeOthers(
    auth: Auth,
    reason: 'password_changed' | 'email_changed',
    tx: Prisma.TransactionClient,
  ): Promise<number> {
    return this.sessions.revoke({ userId: auth.userId, id: { not: auth.sessionId } }, reason, tx);
  }

  /** Runs `change` with the user's row locked, if the proven password is still the current one. */
  private withProof<Result>(
    { userId }: Auth,
    provenHash: string | null,
    change: (tx: Prisma.TransactionClient, user: { email: string }) => Promise<Result>,
    /** Locks that must be taken before the one on the user. */
    lockFirst?: (tx: Prisma.TransactionClient) => Promise<void>,
  ): Promise<Result> {
    return this.prisma.$transaction(async (tx) => {
      await lockFirst?.(tx);
      const { passwordHash, email, status } = await lockUser(userId, tx);
      if (passwordHash !== provenHash || !email || status !== 'ACTIVE') throw wrongPassword();
      return change(tx, { email });
    });
  }
}

function conflict(message: string): ApiError {
  return new ApiError(HttpStatus.CONFLICT, ErrorCode.OUT_OF_DATE, message);
}

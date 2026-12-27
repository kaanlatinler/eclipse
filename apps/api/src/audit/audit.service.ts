import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';

export type AuditEvent =
  | 'account.registered'
  | 'account.verified'
  | 'account.deactivated'
  | 'account.reactivated'
  | 'account.deleted'
  | 'login.succeeded'
  | 'login.failed'
  | 'logout'
  | 'session.revoked'
  | 'sessions.revoked'
  | 'refresh.reused'
  | 'password.changed'
  | 'password.reset_requested'
  | 'password.reset'
  | 'email.change_requested'
  | 'email.changed'
  | 'server.deleted'
  | 'admin.granted'
  | 'admin.revoked'
  | 'admin.report_resolved'
  | 'admin.report_file_opened'
  | 'admin.message_removed'
  | 'admin.user_suspended'
  | 'admin.user_reinstated'
  | 'admin.server_deleted';

export interface AuditEntry {
  event: AuditEvent;
  userId: string;
  /** Null for what is done on the server's command line. */
  ip: string | null;
  metadata?: Prisma.InputJsonObject;
  /** Administrators who do not find it in the log. */
  hiddenFrom?: string[];
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /** Pass the transaction when the entry must exist exactly if the change does. */
  async record(
    { event, userId, ip, metadata, hiddenFrom = [] }: AuditEntry,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<void> {
    await db.auditLog.create({
      data: { event, userId, ipAddress: ip, hiddenFrom, ...(metadata && { metadata }) },
    });
  }
}

import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  AdminServer,
  adminServerPageSchema,
  adminServerQuerySchema,
  AdminUser,
  AdminUserDetail,
  adminUserPageSchema,
  adminUserQuerySchema,
} from '@eclipse/shared';
import type { z } from 'zod';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PERSON, presentPerson } from '../users/present-person.js';
import { HistoryService } from './history.service.js';
import { paged } from './reports.service.js';

const PAGE = 30;
/** Only the reports that administrators handle. */
const OPEN_REPORTS = { where: { audience: 'PLATFORM', status: 'OPEN' } } as const;
const USER = {
  ...PERSON,
  status: true,
  platformRole: true,
  createdAt: true,
  _count: { select: { reportsAgainst: OPEN_REPORTS } },
} satisfies Prisma.UserSelect;

/**
 * Finds people and servers for the platform's administrators. Shows no address of anybody, and no
 * administrator how often they were reported themselves.
 */
@Injectable()
export class AdministrationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly history: HistoryService,
  ) {}

  async users(
    adminId: string,
    { q, status, before }: z.output<typeof adminUserQuerySchema>,
  ): Promise<z.output<typeof adminUserPageSchema>> {
    const match = q && startsWith(q);
    const rows = await this.prisma.user.findMany({
      where: {
        status: status ?? { not: 'DELETED' },
        emailVerifiedAt: { not: null },
        ...(before && { id: { lt: before } }),
        ...(match && { OR: [{ username: match }, { profile: { displayName: match } }] }),
      },
      select: USER,
      orderBy: { id: 'desc' },
      take: PAGE + 1,
    });
    return paged(rows, (row) => presentUser(row, adminId), PAGE);
  }

  async user(adminId: string, id: string): Promise<AdminUserDetail> {
    const row = await this.prisma.user.findFirst({
      where: { id, emailVerifiedAt: { not: null } },
      select: {
        ...USER,
        profile: true,
        _count: {
          select: {
            reportsAgainst: OPEN_REPORTS,
            ownedServers: { where: { deletedAt: null } },
            memberships: true,
          },
        },
      },
    });
    if (!row) throw new NotFoundException();
    return {
      ...presentUser(row, adminId),
      bio: row.profile?.bio ?? null,
      customStatus: row.profile?.customStatus ?? null,
      serversOwned: row._count.ownedServers,
      serversJoined: row._count.memberships,
      history: await this.history.ofAccount(id),
    };
  }

  async servers(
    adminId: string,
    { q, before }: z.output<typeof adminServerQuerySchema>,
  ): Promise<z.output<typeof adminServerPageSchema>> {
    const rows = await this.prisma.server.findMany({
      where: {
        deletedAt: null,
        ...(before && { id: { lt: before } }),
        ...(q && { name: startsWith(q) }),
      },
      include: {
        owner: { select: PERSON },
        _count: { select: { members: true, reports: OPEN_REPORTS } },
      },
      orderBy: { id: 'desc' },
      take: PAGE + 1,
    });
    return paged(
      rows,
      ({ id, name, description, iconFileId, owner, _count, createdAt }): AdminServer => ({
        id,
        name,
        description,
        icon: iconFileId,
        owner: presentPerson(owner),
        members: _count.members,
        openReports: owner.id === adminId ? 0 : _count.reports,
        createdAt: createdAt.toISOString(),
      }),
      PAGE,
    );
  }
}

function startsWith(q: string) {
  // Prisma passes LIKE wildcards through.
  return { startsWith: q.replaceAll(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const };
}

function presentUser(
  row: Prisma.UserGetPayload<{ select: typeof USER }>,
  adminId: string,
): AdminUser {
  return {
    ...presentPerson(row),
    status: row.status,
    admin: row.platformRole === 'ADMIN',
    openReports: row.id === adminId ? 0 : row._count.reportsAgainst,
    createdAt: row.createdAt.toISOString(),
  };
}

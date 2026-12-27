import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/auth.decorators.js';
import { PrismaService } from '../database/prisma.service.js';

/**
 * Lets only the platform's administrators through, and asks the database each time, so a flag that
 * was taken away counts at once. To anybody else these endpoints do not exist.
 */
@Injectable()
export class PlatformAdminGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { auth } = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const admin =
      auth &&
      (await this.prisma.user.findFirst({
        where: { id: auth.userId, platformRole: 'ADMIN', status: 'ACTIVE' },
        select: { id: true },
      }));
    if (!admin) throw new NotFoundException();
    return true;
  }
}

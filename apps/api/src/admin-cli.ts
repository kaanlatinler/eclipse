import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AuditModule } from './audit/audit.module.js';
import { AuditService } from './audit/audit.service.js';
import { ConfigModule } from './config/config.module.js';
import { DatabaseModule } from './database/database.module.js';
import { PrismaService } from './database/prisma.service.js';

/**
 * The only way to make somebody an administrator of the platform. There is no endpoint for it, so
 * it takes access to the server.
 */
@Module({ imports: [ConfigModule, DatabaseModule, AuditModule] })
class AdminCliModule {}

const USAGE = 'Usage: admin list | admin grant <username> | admin revoke <username>';

async function run([command, name]: string[], prisma: PrismaService, audit: AuditService) {
  if (command === 'list') {
    const admins = await prisma.user.findMany({ where: { platformRole: 'ADMIN' } });
    return admins.map(({ username }) => username).join('\n') || 'There are no administrators';
  }
  if ((command !== 'grant' && command !== 'revoke') || !name) throw new Error(USAGE);
  const grant = command === 'grant';
  const username = name.replace(/^@/, '').toLowerCase();
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "users" WHERE "username" = ${username} FOR UPDATE`;
    const user = await tx.user.findUnique({ where: { username } });
    if (!user?.emailVerifiedAt) throw new Error(`Nobody is called ${username}`);
    if (grant && user.status !== 'ACTIVE') throw new Error(`The account ${username} is closed`);
    if ((user.platformRole === 'ADMIN') === grant) return `Nothing to change for ${username}`;
    const platformRole = grant ? 'ADMIN' : 'USER';
    await tx.user.update({ where: { id: user.id }, data: { platformRole } });
    const event = grant ? 'admin.granted' : 'admin.revoked';
    await audit.record({ event, userId: user.id, ip: null }, tx);
    return `${username} is ${grant ? 'now' : 'no longer'} an administrator`;
  });
}

const app = await NestFactory.createApplicationContext(AdminCliModule, { logger: ['error'] });
try {
  const answer = await run(process.argv.slice(2), app.get(PrismaService), app.get(AuditService));
  process.stdout.write(`${answer}\n`);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
} finally {
  await app.close();
}

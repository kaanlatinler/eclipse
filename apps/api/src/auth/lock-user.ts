import type { AccountStatus, Prisma } from '../generated/prisma/client.js';

/** Serializes everything that decides which account an address belongs to. */
export async function lockEmail(email: string, tx: Prisma.TransactionClient): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${email}, 0))`;
}

/** Serializes everything that depends on, or changes, a person's credentials. */
export async function lockUser(
  userId: string,
  tx: Prisma.TransactionClient,
): Promise<{ email: string | null; passwordHash: string | null; status: AccountStatus }> {
  await tx.$queryRaw`SELECT 1 FROM "users" WHERE "id" = ${userId}::uuid FOR UPDATE`;
  return tx.user.findUniqueOrThrow({
    where: { id: userId },
    select: { email: true, passwordHash: true, status: true },
  });
}

/**
 * For whatever makes somebody a member or an owner. Without it, an account could be deleted
 * at the same moment and leave a server that belongs to nobody. False if it is not active.
 */
export async function lockActiveUser(
  userId: string,
  tx: Prisma.TransactionClient,
): Promise<boolean> {
  return (await lockUser(userId, tx)).status === 'ACTIVE';
}

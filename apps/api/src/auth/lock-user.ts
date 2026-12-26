import type { AccountStatus, Prisma } from '../generated/prisma/client.js';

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

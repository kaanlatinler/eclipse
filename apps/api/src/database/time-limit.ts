import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from './prisma.service.js';

/** Runs queries that may turn out expensive. Returns null if one of them took too long. */
export async function withTimeLimit<Result>(
  prisma: PrismaService,
  ms: number,
  work: (tx: Prisma.TransactionClient) => Promise<Result>,
): Promise<Result | null> {
  try {
    return await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('statement_timeout', ${String(ms)}, true)`;
      return work(tx);
    });
  } catch (error) {
    if (isTimeout(error)) return null;
    throw error;
  }
}

function isTimeout(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2010' &&
    JSON.stringify(error.meta).includes('57014')
  );
}

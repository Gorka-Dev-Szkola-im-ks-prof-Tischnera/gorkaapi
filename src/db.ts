import { PrismaClient } from '@prisma/client';

export const prisma = new PrismaClient();

export type Db = PrismaClient;

/** Cheap liveness probe used by /healthz. Throws when the database is down. */
export const pingDatabase = async (client: Db = prisma): Promise<void> => {
  await client.$queryRaw`SELECT 1`;
};

import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.ts';
import { env } from '../config/env.ts';

// Prisma 7 requires a driver adapter — `new PrismaClient()` with no adapter
// is the Prisma 6 pattern and will not connect.
const adapter = new PrismaPg({ connectionString: env.DATABASE_URL });

export const prisma = new PrismaClient({ adapter });

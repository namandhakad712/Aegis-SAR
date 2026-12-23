import path from 'node:path';
import { PrismaClient } from '@prisma/client';

/**
 * Prisma singleton (avoids exhausting connections during Next.js
 * dev-mode hot reloads).
 *
 * SQLite path hardening: Prisma resolves relative `file:./dev.db` URLs
 * against the schema directory, but different entry points (Next build
 * workers, `next start`, tsx scripts, Docker) can disagree on the working
 * directory — which historically produced "Error code 14: Unable to open
 * the database file" at runtime. We normalize any relative SQLite path to
 * an absolute one anchored at the project root here, so every entry point
 * opens the exact same file. Absolute URLs (Docker: file:/app/data/aegis.db)
 * and non-SQLite providers (PostgreSQL) pass through untouched.
 */
function resolveDatabaseUrl(raw: string | undefined): string | undefined {
  if (!raw) return raw;
  const m = raw.match(/^file:(?!\/\/)(.+)$/); // relative file: path, not file://host
  if (!m) return raw;
  const rel = m[1];
  const absolute = path.resolve(process.cwd(), 'prisma', rel.replace(/^\.\//, ''));
  return `file:${absolute}`;
}

const datasourceUrl = resolveDatabaseUrl(process.env.DATABASE_URL);

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    datasourceUrl,
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;

export default prisma;

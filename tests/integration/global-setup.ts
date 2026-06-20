import { execSync } from 'node:child_process';
import { PrismaClient } from '@prisma/client';
import { TEST_DATABASE_URL } from './helpers.js';

/**
 * Vitest global setup, run once before the integration suite. It ensures the
 * dedicated test database exists (connecting to the default `postgres`
 * maintenance database to create it if needed) and then pushes the Prisma
 * schema into it. No extra driver dependency is required: we reuse Prisma's
 * own client pointed at the maintenance database.
 */
export default async function globalSetup(): Promise<void> {
  const url = new URL(TEST_DATABASE_URL);
  const dbName = url.pathname.replace(/^\//, '');

  const adminUrl = new URL(TEST_DATABASE_URL);
  adminUrl.pathname = '/postgres';
  adminUrl.search = '';

  const admin = new PrismaClient({ datasources: { db: { url: adminUrl.toString() } } });
  try {
    const rows = await admin.$queryRawUnsafe<{ exists: boolean }[]>(
      'SELECT EXISTS(SELECT 1 FROM pg_database WHERE datname = $1) AS exists',
      dbName,
    );
    if (!rows[0]?.exists) {
      // dbName comes from our own config, not user input.
      await admin.$executeRawUnsafe(`CREATE DATABASE "${dbName}"`);
    }
  } finally {
    await admin.$disconnect();
  }

  execSync('npx prisma db push --skip-generate --accept-data-loss', {
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
  });
}

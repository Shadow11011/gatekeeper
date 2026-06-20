import { execSync } from 'node:child_process';
import type { Express } from 'express';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';

/**
 * Integration test harness. These tests need a real Postgres so we exercise
 * the actual SQL, transactions, and the race-safe inventory UPDATE. They run
 * against a dedicated `gatekeeper_test` database so they never touch dev data.
 *
 * Set TEST_DATABASE_URL (or rely on the default below, which points at the
 * docker-compose Postgres on host port 55433).
 */

export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  'postgresql://gatekeeper:gatekeeper@localhost:55433/gatekeeper_test?schema=public';

// The app reads config from env at import time, so these must be set before the
// app module is first imported. The integration setup file (below) does that.
process.env.DATABASE_URL = TEST_DATABASE_URL;
process.env.JWT_SECRET ??= 'integration-jwt-secret';
process.env.QR_SECRET ??= 'integration-qr-secret';
process.env.NODE_ENV = 'test';
process.env.BCRYPT_ROUNDS ??= '4'; // keep hashing fast in tests

let prismaSingleton: PrismaClient | undefined;

export function testPrisma(): PrismaClient {
  if (!prismaSingleton) {
    prismaSingleton = new PrismaClient({ datasources: { db: { url: TEST_DATABASE_URL } } });
  }
  return prismaSingleton;
}

/**
 * Push the schema into the test database once per run. Uses prisma db push so
 * no migration history is required for the ephemeral test DB.
 */
export function pushSchema(): void {
  execSync('npx prisma db push --skip-generate --accept-data-loss', {
    stdio: 'ignore',
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
  });
}

/** Wipe every table between tests so each starts from a clean slate. */
export async function resetDb(): Promise<void> {
  const prisma = testPrisma();
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE "Ticket","OrderItem","Order","TicketType","Rep","Event","User" RESTART IDENTITY CASCADE',
  );
}

export async function disconnect(): Promise<void> {
  if (prismaSingleton) {
    await prismaSingleton.$disconnect();
    prismaSingleton = undefined;
  }
}

/** Register an organizer and return a bearer header plus the raw token. */
export async function registerOrganizer(
  app: Express,
  email = 'organizer@test.dev',
  password = 'password123',
): Promise<{ token: string; auth: string; userId: string }> {
  const res = await request(app).post('/api/auth/register').send({ email, password });
  if (res.status !== 201) {
    throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  const token = res.body.token as string;
  return { token, auth: `Bearer ${token}`, userId: res.body.user.id };
}

/** Create a DOOR_STAFF user directly and mint a token for it. */
export async function makeDoorStaff(
  email = 'door@test.dev',
): Promise<{ auth: string; userId: string }> {
  const prisma = testPrisma();
  // Import lazily so env is already configured.
  const bcrypt = (await import('bcryptjs')).default;
  const jwt = (await import('jsonwebtoken')).default;
  const user = await prisma.user.create({
    data: { email, passwordHash: await bcrypt.hash('password123', 4), role: 'DOOR_STAFF' },
  });
  const token = jwt.sign(
    { sub: user.id, email: user.email, role: user.role },
    process.env.JWT_SECRET!,
    { expiresIn: '1h' },
  );
  return { auth: `Bearer ${token}`, userId: user.id };
}

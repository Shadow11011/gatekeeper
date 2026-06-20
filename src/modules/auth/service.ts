import bcrypt from 'bcryptjs';
import { Role } from '@prisma/client';
import { prisma } from '../../prisma.js';
import { env } from '../../env.js';
import { signToken } from '../../middleware/auth.js';
import { AppError } from '../../middleware/error.js';
import type { LoginInput, RegisterInput } from './schema.js';

export interface AuthResult {
  token: string;
  user: { id: string; email: string; role: Role };
}

/**
 * Register an organizer account. REP and DOOR_STAFF accounts are provisioned by
 * an organizer out of band in a real deployment, so self-registration is fixed
 * to the ORGANIZER role.
 */
export async function register(input: RegisterInput): Promise<AuthResult> {
  const existing = await prisma.user.findUnique({ where: { email: input.email } });
  if (existing) {
    throw AppError.conflict('An account with that email already exists');
  }

  const passwordHash = await bcrypt.hash(input.password, env.BCRYPT_ROUNDS);
  const user = await prisma.user.create({
    data: { email: input.email, passwordHash, role: Role.ORGANIZER },
  });

  return buildResult(user);
}

export async function login(input: LoginInput): Promise<AuthResult> {
  const user = await prisma.user.findUnique({ where: { email: input.email } });
  // Always run a compare to keep the timing similar whether or not the user
  // exists, so the endpoint does not leak which emails are registered.
  const hash = user?.passwordHash ?? '$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvaliduu';
  const ok = await bcrypt.compare(input.password, hash);

  if (!user || !ok) {
    throw AppError.unauthorized('Invalid email or password');
  }

  return buildResult(user);
}

function buildResult(user: { id: string; email: string; role: Role }): AuthResult {
  const token = signToken({ sub: user.id, email: user.email, role: user.role });
  return { token, user: { id: user.id, email: user.email, role: user.role } };
}

import { prisma } from '../../prisma.js';
import { AppError } from '../../middleware/error.js';
import { slugify } from '../../lib/slug.js';
import type { CreateRepInput } from './schema.js';

export function listReps() {
  return prisma.rep.findMany({ orderBy: { createdAt: 'asc' } });
}

export async function createRep(input: CreateRepInput) {
  const code = input.code ?? (await generateRepCode(input.name));

  const existing = await prisma.rep.findUnique({ where: { code } });
  if (existing) {
    throw AppError.conflict(`Rep code "${code}" is already taken`);
  }

  return prisma.rep.create({
    data: { name: input.name, code, commissionPct: input.commissionPct },
  });
}

async function generateRepCode(name: string): Promise<string> {
  const base = slugify(name).replace(/-/g, '').slice(0, 8).toUpperCase() || 'REP';
  for (let i = 0; i < 6; i += 1) {
    const candidate = `${base}${Math.floor(100 + Math.random() * 900)}`;
    const clash = await prisma.rep.findUnique({ where: { code: candidate } });
    if (!clash) return candidate;
  }
  throw AppError.conflict('Could not generate a unique rep code; please supply one');
}

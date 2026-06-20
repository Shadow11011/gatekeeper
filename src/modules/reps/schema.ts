import { z } from 'zod';

export const createRepSchema = z.object({
  name: z.string().min(2).max(120),
  // Optional vanity code (e.g. printed on flyers); auto-generated if omitted.
  code: z
    .string()
    .min(3)
    .max(32)
    .regex(/^[A-Za-z0-9_-]+$/, 'Code may contain letters, numbers, hyphen and underscore')
    .optional(),
  commissionPct: z.number().min(0).max(100),
});

export type CreateRepInput = z.infer<typeof createRepSchema>;

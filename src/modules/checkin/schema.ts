import { z } from 'zod';

export const checkInSchema = z.object({
  code: z.string().min(1, 'A ticket code is required'),
});

export type CheckInInput = z.infer<typeof checkInSchema>;

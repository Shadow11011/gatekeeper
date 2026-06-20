import { z } from 'zod';

export const createOrderSchema = z.object({
  eventId: z.string().min(1),
  buyerName: z.string().min(2).max(120),
  buyerPhone: z.string().min(6).max(20),
  repCode: z.string().min(1).max(32).optional(),
  items: z
    .array(
      z.object({
        ticketTypeId: z.string().min(1),
        quantity: z.number().int().positive(),
      }),
    )
    .min(1, 'An order needs at least one item')
    .max(20),
});

export const orderIdParam = z.object({ id: z.string().min(1) });

export type CreateOrderInput = z.infer<typeof createOrderSchema>;

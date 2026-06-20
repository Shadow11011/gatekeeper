import { z } from 'zod';
import { EventStatus } from '@prisma/client';

export const createEventSchema = z.object({
  name: z.string().min(2).max(120),
  venueName: z.string().min(2).max(120),
  city: z.string().min(2).max(80),
  startsAt: z.coerce.date(),
  // Optional custom slug; otherwise derived from the name.
  slug: z
    .string()
    .min(2)
    .max(120)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be kebab-case')
    .optional(),
});

// Organizers may only move an event between lifecycle states; PUBLISHED makes
// it sellable, CLOSED stops sales. DRAFT is the creation default.
export const updateEventSchema = z
  .object({
    status: z.nativeEnum(EventStatus),
  })
  .strict();

export const ticketTypeSchema = z.object({
  name: z.string().min(1).max(80),
  priceKobo: z.number().int().min(0),
  quantityTotal: z.number().int().positive(),
});

export const eventIdParam = z.object({ id: z.string().min(1) });

export type CreateEventInput = z.infer<typeof createEventSchema>;
export type UpdateEventInput = z.infer<typeof updateEventSchema>;
export type TicketTypeInput = z.infer<typeof ticketTypeSchema>;

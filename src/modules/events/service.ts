import { EventStatus, OrderStatus, TicketStatus } from '@prisma/client';
import { prisma } from '../../prisma.js';
import { AppError } from '../../middleware/error.js';
import { slugify, withSuffix } from '../../lib/slug.js';
import { repLeaderboard, type RepInput } from '../../lib/commission.js';
import type { CreateEventInput, TicketTypeInput } from './schema.js';

export async function createEvent(input: CreateEventInput) {
  const baseSlug = input.slug ?? slugify(input.name);
  const slug = await ensureUniqueSlug(baseSlug);

  return prisma.event.create({
    data: {
      name: input.name,
      slug,
      venueName: input.venueName,
      city: input.city,
      startsAt: input.startsAt,
    },
  });
}

export function listEvents() {
  return prisma.event.findMany({
    orderBy: { startsAt: 'asc' },
    include: { ticketTypes: true },
  });
}

export async function getEventOrThrow(id: string) {
  const event = await prisma.event.findUnique({
    where: { id },
    include: { ticketTypes: true },
  });
  if (!event) {
    throw AppError.notFound('Event not found');
  }
  return event;
}

export async function setEventStatus(id: string, status: EventStatus) {
  await getEventOrThrow(id);
  return prisma.event.update({ where: { id }, data: { status } });
}

export async function addTicketType(eventId: string, input: TicketTypeInput) {
  const event = await getEventOrThrow(eventId);
  if (event.status === EventStatus.CLOSED) {
    throw AppError.conflict('Cannot add ticket types to a closed event');
  }

  return prisma.ticketType.create({
    data: {
      eventId,
      name: input.name,
      priceKobo: input.priceKobo,
      quantityTotal: input.quantityTotal,
    },
  });
}

/**
 * Sales analytics for an event: per-tier sell-through, gross revenue from PAID
 * orders, the paid vs pending split, and door check-in rate.
 */
export async function eventAnalytics(eventId: string) {
  const event = await getEventOrThrow(eventId);

  const [orders, tickets] = await Promise.all([
    prisma.order.findMany({ where: { eventId }, select: { status: true, totalKobo: true } }),
    prisma.ticket.findMany({
      where: { order: { eventId } },
      select: { status: true, ticketTypeId: true },
    }),
  ]);

  const paidOrders = orders.filter((o) => o.status === OrderStatus.PAID);
  const pendingOrders = orders.filter((o) => o.status === OrderStatus.PENDING);
  const grossKobo = paidOrders.reduce((sum, o) => sum + o.totalKobo, 0);

  const ticketsByType = new Map<string, { issued: number; checkedIn: number }>();
  for (const ticket of tickets) {
    const bucket = ticketsByType.get(ticket.ticketTypeId) ?? { issued: 0, checkedIn: 0 };
    bucket.issued += 1;
    if (ticket.status === TicketStatus.CHECKED_IN) bucket.checkedIn += 1;
    ticketsByType.set(ticket.ticketTypeId, bucket);
  }

  const tiers = event.ticketTypes.map((tier) => ({
    ticketTypeId: tier.id,
    name: tier.name,
    priceKobo: tier.priceKobo,
    quantityTotal: tier.quantityTotal,
    quantitySold: tier.quantitySold,
    sellThroughPct: tier.quantityTotal === 0 ? 0 : round2((tier.quantitySold / tier.quantityTotal) * 100),
  }));

  const ticketsIssued = tickets.length;
  const ticketsCheckedIn = tickets.filter((t) => t.status === TicketStatus.CHECKED_IN).length;

  return {
    eventId: event.id,
    name: event.name,
    status: event.status,
    revenue: {
      grossKobo,
      paidOrders: paidOrders.length,
      pendingOrders: pendingOrders.length,
    },
    tickets: {
      issued: ticketsIssued,
      checkedIn: ticketsCheckedIn,
      checkInRatePct: ticketsIssued === 0 ? 0 : round2((ticketsCheckedIn / ticketsIssued) * 100),
    },
    tiers,
  };
}

/**
 * Rep leaderboard for an event: gross PAID sales and commission per rep,
 * ranked. The ranking and money maths live in the pure commission lib.
 */
export async function repsLeaderboard(eventId: string) {
  await getEventOrThrow(eventId);

  const reps = await prisma.rep.findMany({
    where: { orders: { some: { eventId } } },
    include: {
      orders: {
        where: { eventId, status: OrderStatus.PAID },
        select: { totalKobo: true, _count: { select: { tickets: true } } },
      },
    },
  });

  const inputs: RepInput[] = reps.map((rep) => ({
    repId: rep.id,
    name: rep.name,
    commissionPct: rep.commissionPct,
    orders: rep.orders.map((o) => ({ totalKobo: o.totalKobo, ticketCount: o._count.tickets })),
  }));

  return { eventId, leaderboard: repLeaderboard(inputs) };
}

async function ensureUniqueSlug(base: string): Promise<string> {
  const candidate = base || 'event';
  const existing = await prisma.event.findUnique({ where: { slug: candidate } });
  if (!existing) return candidate;

  // Collisions are rare, so a short random suffix is plenty.
  for (let i = 0; i < 5; i += 1) {
    const suffixed = withSuffix(candidate, randomSuffix());
    const clash = await prisma.event.findUnique({ where: { slug: suffixed } });
    if (!clash) return suffixed;
  }
  throw AppError.conflict('Could not generate a unique slug; please supply one');
}

function randomSuffix(): string {
  return Math.random().toString(36).slice(2, 7);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

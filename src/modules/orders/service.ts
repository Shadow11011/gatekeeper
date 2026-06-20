import { EventStatus, OrderStatus, TicketStatus } from '@prisma/client';
import { prisma } from '../../prisma.js';
import { env } from '../../env.js';
import { AppError } from '../../middleware/error.js';
import { canSell } from '../../lib/inventory.js';
import { orderTotalKobo, type PricedItem } from '../../lib/pricing.js';
import { signTicket } from '../../lib/qr.js';
import type { CreateOrderInput } from './schema.js';

/**
 * Place an order. The event must be PUBLISHED, every line must reference a
 * ticket type on that event, and the requested quantities must fit current
 * inventory (oversell -> 409). We compute the total via the pricing lib and
 * persist the order as PENDING. No tickets are issued here; that happens on
 * payment, mirroring how a real Paystack flow defers fulfilment until the
 * money has cleared.
 */
export async function createOrder(input: CreateOrderInput) {
  const event = await prisma.event.findUnique({
    where: { id: input.eventId },
    include: { ticketTypes: true },
  });
  if (!event) {
    throw AppError.notFound('Event not found');
  }
  if (event.status !== EventStatus.PUBLISHED) {
    throw AppError.conflict('Tickets are only on sale for published events');
  }

  // Collapse duplicate line items so inventory checks see the true demand.
  const demand = new Map<string, number>();
  for (const item of input.items) {
    demand.set(item.ticketTypeId, (demand.get(item.ticketTypeId) ?? 0) + item.quantity);
  }

  const tierById = new Map(event.ticketTypes.map((t) => [t.id, t]));
  const pricedItems: PricedItem[] = [];
  const lines: { ticketTypeId: string; quantity: number; unitPriceKobo: number }[] = [];

  for (const [ticketTypeId, quantity] of demand) {
    const tier = tierById.get(ticketTypeId);
    if (!tier) {
      throw AppError.badRequest(`Ticket type ${ticketTypeId} does not belong to this event`);
    }

    const check = canSell(tier, quantity);
    if (!check.ok) {
      throw AppError.conflict(
        `Not enough "${tier.name}" tickets: ${check.remaining} remaining, ${quantity} requested`,
        { ticketTypeId, remaining: check.remaining, requested: quantity },
      );
    }

    pricedItems.push({ unitPriceKobo: tier.priceKobo, quantity });
    lines.push({ ticketTypeId, quantity, unitPriceKobo: tier.priceKobo });
  }

  const totalKobo = orderTotalKobo(pricedItems);
  const repId = await resolveRepId(input.repCode);

  return prisma.order.create({
    data: {
      eventId: event.id,
      repId,
      buyerName: input.buyerName,
      buyerPhone: input.buyerPhone,
      totalKobo,
      status: OrderStatus.PENDING,
      items: { create: lines },
    },
    include: { items: true },
  });
}

/**
 * Mark an order PAID and fulfil it. This is the integration point a Paystack
 * (or other PSP) webhook would call once a charge succeeds. The whole thing
 * runs in a single transaction: we re-check inventory under the transaction,
 * decrement `quantitySold`, and mint one signed Ticket per seat. The
 * conditional update on `quantitySold` is the real oversell guard under
 * concurrency, since two simultaneous payments cannot both win the same seat.
 */
export async function payOrder(orderId: string) {
  const { order, tickets, alreadyPaid } = await prisma.$transaction(async (tx) => {
    const found = await tx.order.findUnique({
      where: { id: orderId },
      include: { items: true },
    });
    if (!found) {
      throw AppError.notFound('Order not found');
    }

    // Idempotent: paying an already-paid order returns its existing tickets
    // rather than minting duplicates or double-decrementing stock.
    if (found.status === OrderStatus.PAID) {
      const existing = await tx.ticket.findMany({ where: { orderId } });
      return { order: found, tickets: existing, alreadyPaid: true };
    }
    if (found.status === OrderStatus.REFUNDED) {
      throw AppError.conflict('Order has been refunded and cannot be paid');
    }

    // Race-safe inventory claim. The conditional UPDATE only touches rows where
    // there is still headroom, so concurrent payments cannot oversell the same
    // seats. A row count below 1 means another payment took the last tickets.
    for (const item of found.items) {
      const claimed = await tx.$executeRaw`
        UPDATE "TicketType"
        SET "quantitySold" = "quantitySold" + ${item.quantity}
        WHERE "id" = ${item.ticketTypeId}
          AND "quantityTotal" - "quantitySold" >= ${item.quantity}
      `;
      if (claimed < 1) {
        throw AppError.conflict('Tickets sold out before payment completed', {
          ticketTypeId: item.ticketTypeId,
        });
      }
    }

    await tx.order.update({ where: { id: orderId }, data: { status: OrderStatus.PAID } });

    // Mint one signed ticket per seat. The code is generated from the row id,
    // so we create the ticket first, then stamp its signed code.
    const issued: { id: string; code: string; ticketTypeId: string; status: TicketStatus }[] = [];
    for (const item of found.items) {
      for (let i = 0; i < item.quantity; i += 1) {
        const ticket = await tx.ticket.create({
          data: {
            orderId,
            ticketTypeId: item.ticketTypeId,
            code: 'pending', // replaced immediately below with the signed code
            status: TicketStatus.VALID,
          },
        });
        const code = signTicket({ ticketId: ticket.id, orderId }, env.QR_SECRET);
        const finalized = await tx.ticket.update({
          where: { id: ticket.id },
          data: { code },
        });
        issued.push({
          id: finalized.id,
          code: finalized.code,
          ticketTypeId: finalized.ticketTypeId,
          status: finalized.status,
        });
      }
    }

    const updatedOrder = { ...found, status: OrderStatus.PAID };
    return { order: updatedOrder, tickets: issued, alreadyPaid: false };
  });

  return { order, tickets, alreadyPaid };
}

export async function getOrderOrThrow(orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { items: true, tickets: true, rep: true },
  });
  if (!order) {
    throw AppError.notFound('Order not found');
  }
  return order;
}

/** Map an optional rep code to a rep id, rejecting unknown codes. */
async function resolveRepId(repCode: string | undefined): Promise<string | null> {
  if (!repCode) return null;
  const rep = await prisma.rep.findUnique({ where: { code: repCode } });
  if (!rep) {
    throw AppError.badRequest(`Unknown rep code "${repCode}"`);
  }
  return rep.id;
}

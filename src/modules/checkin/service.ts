import { TicketStatus } from '@prisma/client';
import { prisma } from '../../prisma.js';
import { env } from '../../env.js';
import { AppError } from '../../middleware/error.js';
import { QrError, verifyTicket } from '../../lib/qr.js';
import { decideCheckIn, type CheckInOutcome, type TicketState } from '../../lib/checkin.js';

export interface CheckInResult {
  outcome: CheckInOutcome;
  ticket: {
    id: string;
    status: TicketStatus;
    checkedInAt: Date | null;
    tierName: string;
  };
  buyer: {
    name: string;
    phone: string;
  };
  event: {
    id: string;
    name: string;
  };
}

/**
 * Process a door scan. The code's HMAC signature is verified first, entirely
 * offline, so a forged or tampered code is rejected before any DB lookup. We
 * then apply the pure, idempotent check-in decision and persist it inside a
 * transaction guarded on the ticket's current status, which makes a
 * double-scan race a no-op rather than a double admission.
 */
export async function checkIn(code: string, staffUserId: string): Promise<CheckInResult> {
  let payload;
  try {
    payload = verifyTicket(code, env.QR_SECRET);
  } catch (err) {
    if (err instanceof QrError) {
      throw AppError.unprocessable('Ticket code is invalid or has been tampered with');
    }
    throw err;
  }

  const result = await prisma.$transaction(async (tx) => {
    const ticket = await tx.ticket.findUnique({
      where: { id: payload.ticketId },
      include: {
        ticketType: true,
        order: { include: { event: true } },
      },
    });

    // A signature can be valid while the ticket itself no longer exists (e.g.
    // the order was purged). Treat that as an unprocessable bad ticket.
    if (!ticket || ticket.orderId !== payload.orderId) {
      throw AppError.unprocessable('Ticket not found for this code');
    }

    const decision = decideCheckIn(ticket.status as TicketState);

    if (decision.shouldRecord) {
      // Conditional update: only flips a VALID ticket. If a concurrent scan
      // already admitted it, the count is 0 and we fall through to idempotent
      // handling rather than recording a second admission.
      const updated = await tx.ticket.updateMany({
        where: { id: ticket.id, status: TicketStatus.VALID },
        data: {
          status: TicketStatus.CHECKED_IN,
          checkedInAt: new Date(),
          checkedInById: staffUserId,
        },
      });
      if (updated.count === 0) {
        const fresh = await tx.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
        return { ticket: fresh, ticketType: ticket.ticketType, order: ticket.order, outcome: 'ALREADY_CHECKED_IN' as const };
      }
    }

    const fresh = await tx.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    return { ticket: fresh, ticketType: ticket.ticketType, order: ticket.order, outcome: decision.outcome };
  });

  return {
    outcome: result.outcome,
    ticket: {
      id: result.ticket.id,
      status: result.ticket.status,
      checkedInAt: result.ticket.checkedInAt,
      tierName: result.ticketType.name,
    },
    buyer: {
      name: result.order.buyerName,
      phone: result.order.buyerPhone,
    },
    event: {
      id: result.order.event.id,
      name: result.order.event.name,
    },
  };
}

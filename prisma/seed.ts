import { EventStatus, OrderStatus, PrismaClient, Role, TicketStatus } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { createHmac } from 'node:crypto';

/**
 * Idempotent seed: a single published event in Ibadan with three tiers, a
 * handful of reps, and ~40 orders attributed across them so analytics and the
 * leaderboard return rich data out of the box. Re-running wipes the event's own
 * data first, so the numbers stay stable rather than compounding.
 */

const prisma = new PrismaClient();

const QR_SECRET = process.env.QR_SECRET ?? 'dev-qr-secret-change-me';
const EVENT_SLUG = 'friday-rooftop-sessions-lime-on-the-roof';

// Local, self-contained signer so the seed has no dependency on compiled src.
function signTicket(ticketId: string, orderId: string): string {
  const payload = Buffer.from(JSON.stringify({ ticketId, orderId })).toString('base64url');
  const sig = createHmac('sha256', QR_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

// Deterministic pseudo-random generator so each seed run produces the same
// spread of orders, reps, and check-ins.
function makeRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

async function main(): Promise<void> {
  const passwordHash = await bcrypt.hash('password123', 10);

  await prisma.user.upsert({
    where: { email: 'organizer@gatekeeper.test' },
    update: {},
    create: { email: 'organizer@gatekeeper.test', passwordHash, role: Role.ORGANIZER },
  });
  await prisma.user.upsert({
    where: { email: 'door@gatekeeper.test' },
    update: {},
    create: { email: 'door@gatekeeper.test', passwordHash, role: Role.DOOR_STAFF },
  });

  // Reset prior data for this event so the seed is fully idempotent. We delete
  // in dependency order because OrderItem -> TicketType has no cascade (a tier
  // should never vanish from under a sold item in normal operation).
  const existing = await prisma.event.findUnique({ where: { slug: EVENT_SLUG } });
  if (existing) {
    const orders = await prisma.order.findMany({ where: { eventId: existing.id }, select: { id: true } });
    const orderIds = orders.map((o) => o.id);
    await prisma.ticket.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.order.deleteMany({ where: { eventId: existing.id } });
    await prisma.ticketType.deleteMany({ where: { eventId: existing.id } });
    await prisma.event.delete({ where: { id: existing.id } });
  }

  const event = await prisma.event.create({
    data: {
      name: 'Friday Rooftop Sessions @ Lime On The Roof',
      slug: EVENT_SLUG,
      venueName: 'Lime On The Roof',
      city: 'Ibadan',
      startsAt: new Date('2026-07-03T20:00:00+01:00'),
      status: EventStatus.PUBLISHED,
      ticketTypes: {
        create: [
          { name: 'Regular', priceKobo: 5_000_00, quantityTotal: 250 },
          { name: 'VIP', priceKobo: 15_000_00, quantityTotal: 80 },
          { name: 'Table for 5', priceKobo: 120_000_00, quantityTotal: 20 },
        ],
      },
    },
    include: { ticketTypes: true },
  });

  const tiers = event.ticketTypes;
  const regular = tiers.find((t) => t.name === 'Regular')!;
  const vip = tiers.find((t) => t.name === 'VIP')!;
  const table = tiers.find((t) => t.name === 'Table for 5')!;

  const reps = await Promise.all(
    [
      { name: 'Tobi (Street Team)', code: 'TOBI10', commissionPct: 10 },
      { name: 'Amaka VIP Host', code: 'AMAKA15', commissionPct: 15 },
      { name: 'DJ Spinall Promo', code: 'SPINALL08', commissionPct: 8 },
    ].map((rep) =>
      prisma.rep.upsert({ where: { code: rep.code }, update: { name: rep.name, commissionPct: rep.commissionPct }, create: rep }),
    ),
  );

  const buyers = [
    'Chidinma Okafor', 'Seyi Adewale', 'Funke Bello', 'Emeka Nwosu', 'Aisha Bello',
    'Kunle Adeyemi', 'Ngozi Eze', 'Tunde Bakare', 'Halima Yusuf', 'Bukola Ojo',
    'Ifeanyi Obi', 'Zainab Sani', 'Gbenga Lawal', 'Chioma Nnamdi', 'Yusuf Abubakar',
  ];

  const rng = makeRng(20260703);
  const pick = <T>(arr: readonly T[]): T => arr[Math.floor(rng() * arr.length)]!;

  const tierPool = [regular, regular, regular, vip, vip, table]; // weighted toward regular

  let checkedInBudget = 0; // we'll check in a portion of PAID tickets

  for (let i = 0; i < 40; i += 1) {
    const tier = pick(tierPool);
    const quantity = tier.id === table.id ? 1 : 1 + Math.floor(rng() * 3); // 1-3 (tables sold singly)
    const rep = rng() < 0.75 ? pick(reps) : null; // most sales via reps, some direct
    const willPay = rng() < 0.8; // ~80% PAID, ~20% PENDING
    const totalKobo = tier.priceKobo * quantity;

    const order = await prisma.order.create({
      data: {
        eventId: event.id,
        repId: rep?.id ?? null,
        buyerName: pick(buyers),
        buyerPhone: `+23480${String(10_000_000 + Math.floor(rng() * 89_999_999))}`,
        totalKobo,
        status: willPay ? OrderStatus.PAID : OrderStatus.PENDING,
        items: { create: [{ ticketTypeId: tier.id, quantity, unitPriceKobo: tier.priceKobo }] },
      },
    });

    if (!willPay) continue;

    // Claim inventory and issue signed tickets for the PAID order.
    await prisma.ticketType.update({
      where: { id: tier.id },
      data: { quantitySold: { increment: quantity } },
    });

    for (let s = 0; s < quantity; s += 1) {
      const ticket = await prisma.ticket.create({
        data: { orderId: order.id, ticketTypeId: tier.id, code: 'pending', status: TicketStatus.VALID },
      });
      const code = signTicket(ticket.id, order.id);

      // Check in roughly 45% of issued tickets to give the door analytics life.
      const checkIn = rng() < 0.45;
      await prisma.ticket.update({
        where: { id: ticket.id },
        data: {
          code,
          ...(checkIn
            ? { status: TicketStatus.CHECKED_IN, checkedInAt: new Date('2026-07-03T21:30:00+01:00') }
            : {}),
        },
      });
      if (checkIn) checkedInBudget += 1;
    }
  }

  const counts = {
    orders: await prisma.order.count({ where: { eventId: event.id } }),
    paid: await prisma.order.count({ where: { eventId: event.id, status: OrderStatus.PAID } }),
    pending: await prisma.order.count({ where: { eventId: event.id, status: OrderStatus.PENDING } }),
    tickets: await prisma.ticket.count({ where: { order: { eventId: event.id } } }),
    checkedIn: checkedInBudget,
  };

  console.log('Seeded event:', event.name);
  console.log('Login: organizer@gatekeeper.test / password123 (ORGANIZER)');
  console.log('Login: door@gatekeeper.test / password123 (DOOR_STAFF)');
  console.log('Reps:', reps.map((r) => r.code).join(', '));
  console.log('Counts:', counts);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (err) => {
    console.error(err);
    await prisma.$disconnect();
    process.exit(1);
  });

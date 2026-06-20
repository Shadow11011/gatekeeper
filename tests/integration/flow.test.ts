import './helpers.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../../src/app.js';
import { disconnect, makeDoorStaff, registerOrganizer, resetDb } from './helpers.js';

let app: Express;
let auth: string;

async function publishedEventWithTiers() {
  const eventRes = await request(app)
    .post('/api/events')
    .set('Authorization', auth)
    .send({
      name: 'Friday Rooftop Sessions',
      venueName: 'Lime On The Roof',
      city: 'Ibadan',
      startsAt: '2026-07-03T20:00:00+01:00',
    });
  expect(eventRes.status).toBe(201);
  const eventId = eventRes.body.id as string;

  const regular = await request(app)
    .post(`/api/events/${eventId}/ticket-types`)
    .set('Authorization', auth)
    .send({ name: 'Regular', priceKobo: 5_000_00, quantityTotal: 3 });
  expect(regular.status).toBe(201);

  const vip = await request(app)
    .post(`/api/events/${eventId}/ticket-types`)
    .set('Authorization', auth)
    .send({ name: 'VIP', priceKobo: 15_000_00, quantityTotal: 10 });
  expect(vip.status).toBe(201);

  await request(app).patch(`/api/events/${eventId}`).set('Authorization', auth).send({ status: 'PUBLISHED' });

  return { eventId, regularId: regular.body.id as string, vipId: vip.body.id as string };
}

beforeAll(() => {
  app = createApp();
});

afterAll(async () => {
  await disconnect();
});

beforeEach(async () => {
  await resetDb();
  const organizer = await registerOrganizer(app);
  auth = organizer.auth;
});

describe('health', () => {
  it('is open without auth', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });
});

describe('auth', () => {
  it('registers and logs in an organizer', async () => {
    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: 'organizer@test.dev', password: 'password123' });
    expect(login.status).toBe(200);
    expect(login.body.token).toBeTypeOf('string');
    expect(login.body.user.role).toBe('ORGANIZER');
  });

  it('rejects a duplicate registration', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ email: 'organizer@test.dev', password: 'password123' });
    expect(res.status).toBe(409);
  });

  it('rejects a bad password', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'organizer@test.dev', password: 'wrong-password' });
    expect(res.status).toBe(401);
  });

  it('validates the request body', async () => {
    const res = await request(app).post('/api/auth/register').send({ email: 'nope', password: 'x' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('events and roles', () => {
  it('requires a token to create an event', async () => {
    const res = await request(app).post('/api/events').send({ name: 'x' });
    expect(res.status).toBe(401);
  });

  it('lets an organizer create an event with tiers and publish it', async () => {
    const { eventId } = await publishedEventWithTiers();
    const got = await request(app).get(`/api/events/${eventId}`);
    expect(got.status).toBe(200);
    expect(got.body.status).toBe('PUBLISHED');
    expect(got.body.ticketTypes).toHaveLength(2);
  });

  it('forbids a door-staff token from creating events', async () => {
    const door = await makeDoorStaff();
    const res = await request(app)
      .post('/api/events')
      .set('Authorization', door.auth)
      .send({ name: 'Block', venueName: 'The Annex', city: 'Ibadan', startsAt: '2026-07-03T20:00:00Z' });
    expect(res.status).toBe(403);
  });
});

describe('orders and inventory', () => {
  it('places an order against a published event and computes the total', async () => {
    const { eventId, regularId } = await publishedEventWithTiers();
    const res = await request(app).post('/api/orders').send({
      eventId,
      buyerName: 'Chidinma Okafor',
      buyerPhone: '+2348012345678',
      items: [{ ticketTypeId: regularId, quantity: 2 }],
    });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('PENDING');
    expect(res.body.totalKobo).toBe(2 * 5_000_00);
  });

  it('returns 409 when an order oversells a tier', async () => {
    const { eventId, regularId } = await publishedEventWithTiers(); // Regular has 3
    const res = await request(app).post('/api/orders').send({
      eventId,
      buyerName: 'Greedy Buyer',
      buyerPhone: '+2348000000000',
      items: [{ ticketTypeId: regularId, quantity: 4 }],
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
    expect(res.body.error.details.remaining).toBe(3);
  });

  it('refuses orders for an unpublished event', async () => {
    const eventRes = await request(app)
      .post('/api/events')
      .set('Authorization', auth)
      .send({ name: 'Draft Night', venueName: 'The Backyard', city: 'Ibadan', startsAt: '2026-07-03T20:00:00Z' });
    const tier = await request(app)
      .post(`/api/events/${eventRes.body.id}/ticket-types`)
      .set('Authorization', auth)
      .send({ name: 'Regular', priceKobo: 1000, quantityTotal: 10 });
    const res = await request(app).post('/api/orders').send({
      eventId: eventRes.body.id,
      buyerName: 'Early Bird',
      buyerPhone: '+2348011111111',
      items: [{ ticketTypeId: tier.body.id, quantity: 1 }],
    });
    expect(res.status).toBe(409);
  });
});

describe('payment issues signed tickets and decrements inventory', () => {
  it('pays an order, issues tickets, and reduces remaining stock', async () => {
    const { eventId, regularId } = await publishedEventWithTiers();
    const order = await request(app).post('/api/orders').send({
      eventId,
      buyerName: 'Seyi Adewale',
      buyerPhone: '+2348022222222',
      items: [{ ticketTypeId: regularId, quantity: 2 }],
    });

    const pay = await request(app).post(`/api/orders/${order.body.id}/pay`);
    expect(pay.status).toBe(200);
    expect(pay.body.order.status).toBe('PAID');
    expect(pay.body.tickets).toHaveLength(2);
    for (const ticket of pay.body.tickets) {
      expect(ticket.code).toContain('.'); // signed payload.signature
      expect(ticket.status).toBe('VALID');
    }

    // Inventory dropped by 2; only 1 Regular remains.
    const evt = await request(app).get(`/api/events/${eventId}`);
    const regular = evt.body.ticketTypes.find((t: { id: string }) => t.id === regularId);
    expect(regular.quantitySold).toBe(2);
  });

  it('is idempotent: paying twice does not double-issue or double-decrement', async () => {
    const { eventId, regularId } = await publishedEventWithTiers();
    const order = await request(app).post('/api/orders').send({
      eventId,
      buyerName: 'Funke Bello',
      buyerPhone: '+2348033333333',
      items: [{ ticketTypeId: regularId, quantity: 1 }],
    });

    const first = await request(app).post(`/api/orders/${order.body.id}/pay`);
    const second = await request(app).post(`/api/orders/${order.body.id}/pay`);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body.alreadyPaid).toBe(true);
    expect(second.body.tickets).toHaveLength(first.body.tickets.length);

    const evt = await request(app).get(`/api/events/${eventId}`);
    const regular = evt.body.ticketTypes.find((t: { id: string }) => t.id === regularId);
    expect(regular.quantitySold).toBe(1);
  });
});

describe('door check-in', () => {
  async function paidTicketCode(): Promise<{ code: string; eventId: string }> {
    const { eventId, regularId } = await publishedEventWithTiers();
    const order = await request(app).post('/api/orders').send({
      eventId,
      buyerName: 'Emeka Nwosu',
      buyerPhone: '+2348044444444',
      items: [{ ticketTypeId: regularId, quantity: 1 }],
    });
    const pay = await request(app).post(`/api/orders/${order.body.id}/pay`);
    return { code: pay.body.tickets[0].code as string, eventId };
  }

  it('admits a valid ticket on first scan (200 ADMITTED)', async () => {
    const door = await makeDoorStaff();
    const { code } = await paidTicketCode();
    const res = await request(app).post('/api/checkin').set('Authorization', door.auth).send({ code });
    expect(res.status).toBe(200);
    expect(res.body.outcome).toBe('ADMITTED');
    expect(res.body.ticket.status).toBe('CHECKED_IN');
    expect(res.body.buyer.name).toBe('Emeka Nwosu');
  });

  it('returns 409 ALREADY_CHECKED_IN on a repeat scan (idempotent)', async () => {
    const door = await makeDoorStaff();
    const { code } = await paidTicketCode();
    await request(app).post('/api/checkin').set('Authorization', door.auth).send({ code });
    const second = await request(app).post('/api/checkin').set('Authorization', door.auth).send({ code });
    expect(second.status).toBe(409);
    expect(second.body.outcome).toBe('ALREADY_CHECKED_IN');
  });

  it('returns 422 for a tampered or forged code', async () => {
    const door = await makeDoorStaff();
    const res = await request(app)
      .post('/api/checkin')
      .set('Authorization', door.auth)
      .send({ code: 'forged.signature' });
    expect(res.status).toBe(422);
  });

  it('forbids a non door-staff token from checking in', async () => {
    const { code } = await paidTicketCode();
    const res = await request(app).post('/api/checkin').set('Authorization', auth).send({ code });
    expect(res.status).toBe(403);
  });
});

describe('analytics and leaderboard', () => {
  it('reports revenue, sell-through, and check-in rate', async () => {
    const door = await makeDoorStaff();
    const { eventId, regularId, vipId } = await publishedEventWithTiers();

    // Two PAID orders, one PENDING.
    const o1 = await request(app).post('/api/orders').send({
      eventId, buyerName: 'Chidinma Okafor', buyerPhone: '+2348000000001',
      items: [{ ticketTypeId: regularId, quantity: 2 }],
    });
    await request(app).post(`/api/orders/${o1.body.id}/pay`);

    const o2 = await request(app).post('/api/orders').send({
      eventId, buyerName: 'Seyi Adewale', buyerPhone: '+2348000000002',
      items: [{ ticketTypeId: vipId, quantity: 1 }],
    });
    const pay2 = await request(app).post(`/api/orders/${o2.body.id}/pay`);

    await request(app).post('/api/orders').send({
      eventId, buyerName: 'Funke Bello', buyerPhone: '+2348000000003',
      items: [{ ticketTypeId: vipId, quantity: 1 }],
    });

    // Check in one of the VIP tickets.
    await request(app).post('/api/checkin').set('Authorization', door.auth).send({ code: pay2.body.tickets[0].code });

    const res = await request(app).get(`/api/events/${eventId}/analytics`);
    expect(res.status).toBe(200);
    expect(res.body.revenue.grossKobo).toBe(2 * 5_000_00 + 15_000_00);
    expect(res.body.revenue.paidOrders).toBe(2);
    expect(res.body.revenue.pendingOrders).toBe(1);
    expect(res.body.tickets.issued).toBe(3);
    expect(res.body.tickets.checkedIn).toBe(1);

    const regularTier = res.body.tiers.find((t: { ticketTypeId: string }) => t.ticketTypeId === regularId);
    expect(regularTier.quantitySold).toBe(2);
    expect(regularTier.sellThroughPct).toBeCloseTo((2 / 3) * 100, 1);
  });

  it('ranks reps by gross sales with commission', async () => {
    // Create two reps.
    const repA = await request(app).post('/api/reps').set('Authorization', auth).send({ name: 'Amaka', code: 'AMAKA15', commissionPct: 15 });
    const repB = await request(app).post('/api/reps').set('Authorization', auth).send({ name: 'Tobi', code: 'TOBI10', commissionPct: 10 });
    expect(repA.status).toBe(201);
    expect(repB.status).toBe(201);

    const { eventId, vipId } = await publishedEventWithTiers();

    // Rep B sells more gross (2x VIP) than Rep A (1x VIP).
    const a = await request(app).post('/api/orders').send({
      eventId, buyerName: 'Buyer A', buyerPhone: '+2348000000010', repCode: 'AMAKA15',
      items: [{ ticketTypeId: vipId, quantity: 1 }],
    });
    await request(app).post(`/api/orders/${a.body.id}/pay`);

    const b = await request(app).post('/api/orders').send({
      eventId, buyerName: 'Buyer B', buyerPhone: '+2348000000011', repCode: 'TOBI10',
      items: [{ ticketTypeId: vipId, quantity: 2 }],
    });
    await request(app).post(`/api/orders/${b.body.id}/pay`);

    const res = await request(app).get(`/api/events/${eventId}/reps/leaderboard`);
    expect(res.status).toBe(200);
    const board = res.body.leaderboard;
    expect(board[0].name).toBe('Tobi'); // 30_000_00 gross
    expect(board[0].rank).toBe(1);
    expect(board[0].grossKobo).toBe(2 * 15_000_00);
    expect(board[0].commissionKobo).toBe(Math.round(2 * 15_000_00 * 0.1));
    expect(board[1].name).toBe('Amaka'); // 15_000_00 gross
    expect(board[1].commissionKobo).toBe(Math.round(15_000_00 * 0.15));
  });

  it('rejects an order referencing an unknown rep code', async () => {
    const { eventId, regularId } = await publishedEventWithTiers();
    const res = await request(app).post('/api/orders').send({
      eventId, buyerName: 'X', buyerPhone: '+2348000000099', repCode: 'GHOST999',
      items: [{ ticketTypeId: regularId, quantity: 1 }],
    });
    expect(res.status).toBe(400);
  });
});

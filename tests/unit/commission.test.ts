import { describe, expect, it } from 'vitest';
import {
  commissionKobo,
  repLeaderboard,
  summariseRep,
  type RepInput,
} from '../../src/lib/commission.js';

describe('commissionKobo', () => {
  it('computes a percentage of gross', () => {
    expect(commissionKobo(100_000_00, 10)).toBe(10_000_00);
  });

  it('rounds to the nearest kobo', () => {
    // 12.5% of 1_001 kobo = 125.125 -> 125
    expect(commissionKobo(1_001, 12.5)).toBe(125);
    // 33.333% of 999 = 332.99667 -> 333
    expect(commissionKobo(999, 33.333)).toBe(333);
  });

  it('is zero for zero gross or zero rate', () => {
    expect(commissionKobo(0, 20)).toBe(0);
    expect(commissionKobo(50_000, 0)).toBe(0);
  });

  it('rejects a negative commission rate', () => {
    expect(() => commissionKobo(1000, -5)).toThrow();
  });
});

describe('summariseRep', () => {
  it('rolls orders into gross, ticket count, and commission', () => {
    const rep: RepInput = {
      repId: 'r1',
      name: 'Amaka',
      commissionPct: 15,
      orders: [
        { totalKobo: 30_000_00, ticketCount: 2 },
        { totalKobo: 15_000_00, ticketCount: 1 },
      ],
    };
    expect(summariseRep(rep)).toEqual({
      repId: 'r1',
      name: 'Amaka',
      commissionPct: 15,
      orderCount: 2,
      ticketCount: 3,
      grossKobo: 45_000_00,
      commissionKobo: 6_750_00,
    });
  });

  it('handles a rep with no attributed orders', () => {
    const summary = summariseRep({ repId: 'r0', name: 'Idle', commissionPct: 10, orders: [] });
    expect(summary.grossKobo).toBe(0);
    expect(summary.commissionKobo).toBe(0);
    expect(summary.orderCount).toBe(0);
  });
});

describe('repLeaderboard', () => {
  const reps: RepInput[] = [
    { repId: 'a', name: 'Tobi', commissionPct: 10, orders: [{ totalKobo: 20_000_00, ticketCount: 4 }] },
    { repId: 'b', name: 'Amaka', commissionPct: 15, orders: [{ totalKobo: 50_000_00, ticketCount: 3 }] },
    { repId: 'c', name: 'Spinall', commissionPct: 8, orders: [{ totalKobo: 20_000_00, ticketCount: 9 }] },
  ];

  it('ranks by gross sales descending', () => {
    const board = repLeaderboard(reps);
    expect(board.map((r) => r.repId)).toEqual(['b', 'c', 'a']);
    expect(board[0]!.rank).toBe(1);
    expect(board[2]!.rank).toBe(3);
  });

  it('breaks gross ties by ticket count', () => {
    // a and c both gross 20_000_00; c sold more tickets, so c ranks higher.
    const board = repLeaderboard(reps);
    const a = board.find((r) => r.repId === 'a')!;
    const c = board.find((r) => r.repId === 'c')!;
    expect(c.rank).toBeLessThan(a.rank);
  });

  it('breaks a full tie deterministically by name', () => {
    const tied: RepInput[] = [
      { repId: 'z', name: 'Zeta', commissionPct: 10, orders: [{ totalKobo: 1000, ticketCount: 1 }] },
      { repId: 'a', name: 'Alpha', commissionPct: 10, orders: [{ totalKobo: 1000, ticketCount: 1 }] },
    ];
    expect(repLeaderboard(tied).map((r) => r.name)).toEqual(['Alpha', 'Zeta']);
  });

  it('returns an empty board for no reps', () => {
    expect(repLeaderboard([])).toEqual([]);
  });
});

/**
 * Rep (promoter) earnings and the sales leaderboard. Pure functions over plain
 * data so payout figures can be unit-tested to the kobo.
 */

export interface AttributedOrder {
  totalKobo: number;
  /** Number of tickets the order will produce, used for leaderboard tie-breaks. */
  ticketCount: number;
}

export interface RepInput {
  repId: string;
  name: string;
  commissionPct: number;
  orders: readonly AttributedOrder[];
}

export interface RepStanding {
  repId: string;
  name: string;
  commissionPct: number;
  orderCount: number;
  ticketCount: number;
  grossKobo: number;
  commissionKobo: number;
}

export interface RankedRepStanding extends RepStanding {
  rank: number;
}

/**
 * Commission a rep has earned on a set of PAID orders, rounded to the nearest
 * kobo. `commissionPct` is a percentage (e.g. 12.5 means 12.5%).
 */
export function commissionKobo(grossKobo: number, commissionPct: number): number {
  if (commissionPct < 0) {
    throw new Error('commissionPct cannot be negative');
  }
  return Math.round((grossKobo * commissionPct) / 100);
}

/** Roll one rep's attributed orders up into a standing. */
export function summariseRep(rep: RepInput): RepStanding {
  const grossKobo = rep.orders.reduce((sum, o) => sum + o.totalKobo, 0);
  const ticketCount = rep.orders.reduce((sum, o) => sum + o.ticketCount, 0);

  return {
    repId: rep.repId,
    name: rep.name,
    commissionPct: rep.commissionPct,
    orderCount: rep.orders.length,
    ticketCount,
    grossKobo,
    commissionKobo: commissionKobo(grossKobo, rep.commissionPct),
  };
}

/**
 * Leaderboard ranking: highest gross sales first, ties broken by ticket count,
 * then by name for a stable deterministic order. Rank is 1-based.
 */
export function repLeaderboard(reps: readonly RepInput[]): RankedRepStanding[] {
  const standings = reps.map(summariseRep);

  standings.sort((a, b) => {
    if (b.grossKobo !== a.grossKobo) return b.grossKobo - a.grossKobo;
    if (b.ticketCount !== a.ticketCount) return b.ticketCount - a.ticketCount;
    return a.name.localeCompare(b.name);
  });

  return standings.map((standing, index) => ({ ...standing, rank: index + 1 }));
}

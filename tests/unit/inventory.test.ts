import { describe, expect, it } from 'vitest';
import { canSell, remainingStock } from '../../src/lib/inventory.js';

describe('remainingStock', () => {
  it('returns the unsold count', () => {
    expect(remainingStock({ quantityTotal: 100, quantitySold: 30 })).toBe(70);
  });

  it('never goes negative even if oversold somehow', () => {
    expect(remainingStock({ quantityTotal: 10, quantitySold: 15 })).toBe(0);
  });

  it('handles a sold-out tier', () => {
    expect(remainingStock({ quantityTotal: 50, quantitySold: 50 })).toBe(0);
  });
});

describe('canSell', () => {
  const tier = { quantityTotal: 10, quantitySold: 7 };

  it('allows a sale within remaining stock and reports the new remaining', () => {
    expect(canSell(tier, 2)).toEqual({ ok: true, remaining: 1, shortBy: 0 });
  });

  it('allows selling exactly the remaining stock', () => {
    expect(canSell(tier, 3)).toEqual({ ok: true, remaining: 0, shortBy: 0 });
  });

  it('prevents oversell and reports how short we are', () => {
    expect(canSell(tier, 5)).toEqual({ ok: false, remaining: 3, shortBy: 2 });
  });

  it('rejects a sale against a sold-out tier', () => {
    expect(canSell({ quantityTotal: 10, quantitySold: 10 }, 1)).toEqual({
      ok: false,
      remaining: 0,
      shortBy: 1,
    });
  });

  it('rejects zero, negative, and non-integer quantities', () => {
    expect(canSell(tier, 0).ok).toBe(false);
    expect(canSell(tier, -1).ok).toBe(false);
    expect(canSell(tier, 1.5).ok).toBe(false);
    expect(canSell(tier, Number.NaN).ok).toBe(false);
  });
});

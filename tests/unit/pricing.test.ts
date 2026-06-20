import { describe, expect, it } from 'vitest';
import { orderTotalKobo, PricingError } from '../../src/lib/pricing.js';

describe('orderTotalKobo', () => {
  it('sums unit price times quantity across lines', () => {
    const total = orderTotalKobo([
      { unitPriceKobo: 5_000_00, quantity: 2 },
      { unitPriceKobo: 15_000_00, quantity: 1 },
    ]);
    expect(total).toBe(25_000_00);
  });

  it('handles a single free item (price 0)', () => {
    expect(orderTotalKobo([{ unitPriceKobo: 0, quantity: 3 }])).toBe(0);
  });

  it('rejects an empty order', () => {
    expect(() => orderTotalKobo([])).toThrow(PricingError);
  });

  it('rejects a non-positive quantity', () => {
    expect(() => orderTotalKobo([{ unitPriceKobo: 100, quantity: 0 }])).toThrow(PricingError);
    expect(() => orderTotalKobo([{ unitPriceKobo: 100, quantity: -2 }])).toThrow(PricingError);
  });

  it('rejects a fractional quantity', () => {
    expect(() => orderTotalKobo([{ unitPriceKobo: 100, quantity: 1.5 }])).toThrow(PricingError);
  });

  it('rejects a negative or fractional unit price', () => {
    expect(() => orderTotalKobo([{ unitPriceKobo: -100, quantity: 1 }])).toThrow(PricingError);
    expect(() => orderTotalKobo([{ unitPriceKobo: 99.9, quantity: 1 }])).toThrow(PricingError);
  });
});

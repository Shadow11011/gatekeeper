/**
 * Order pricing. All amounts are integer kobo to dodge floating-point money
 * bugs entirely.
 */

export interface PricedItem {
  unitPriceKobo: number;
  quantity: number;
}

export class PricingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PricingError';
  }
}

/**
 * Total cost of an order in kobo. Every line must have a positive integer
 * quantity and a non-negative integer unit price; an empty order is rejected.
 */
export function orderTotalKobo(items: readonly PricedItem[]): number {
  if (items.length === 0) {
    throw new PricingError('An order must contain at least one item');
  }

  let total = 0;
  for (const item of items) {
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
      throw new PricingError('Item quantity must be a positive integer');
    }
    if (!Number.isInteger(item.unitPriceKobo) || item.unitPriceKobo < 0) {
      throw new PricingError('Unit price must be a non-negative integer (kobo)');
    }
    total += item.unitPriceKobo * item.quantity;
  }

  return total;
}

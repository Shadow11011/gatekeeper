/**
 * Inventory math for a single ticket type. Pure, side-effect free, so the
 * oversell guard can be exercised exhaustively without a database.
 */

export interface InventorySnapshot {
  quantityTotal: number;
  quantitySold: number;
}

export interface SellCheck {
  ok: boolean;
  remaining: number;
  /** How many were requested but cannot be fulfilled (0 when ok). */
  shortBy: number;
}

/** How many units of this ticket type are still available. Never negative. */
export function remainingStock({ quantityTotal, quantitySold }: InventorySnapshot): number {
  return Math.max(0, quantityTotal - quantitySold);
}

/**
 * Can we sell `quantity` units? A request is valid only for a positive integer
 * quantity that does not exceed remaining stock. Returns the post-sale
 * remaining count so callers can surface "only N left".
 */
export function canSell(snapshot: InventorySnapshot, quantity: number): SellCheck {
  const remaining = remainingStock(snapshot);

  if (!Number.isInteger(quantity) || quantity <= 0) {
    return { ok: false, remaining, shortBy: 0 };
  }

  if (quantity > remaining) {
    return { ok: false, remaining, shortBy: quantity - remaining };
  }

  return { ok: true, remaining: remaining - quantity, shortBy: 0 };
}

/**
 * The door check-in decision, modelled as a pure state transition so it can be
 * reasoned about and tested without a database or HTTP layer.
 *
 * A ticket arrives at the door in one of three states. The decision is
 * idempotent: scanning an already-admitted ticket a second time never counts
 * as a fresh admission, so a guest cannot be double-counted and bouncers get a
 * clear, repeatable answer.
 */

export type TicketState = 'VALID' | 'CHECKED_IN' | 'VOID';

export type CheckInOutcome = 'ADMITTED' | 'ALREADY_CHECKED_IN' | 'REJECTED_VOID';

export interface CheckInDecision {
  outcome: CheckInOutcome;
  /** The state the ticket should hold after this attempt. */
  nextState: TicketState;
  /** True only on the transition that should record a check-in timestamp. */
  shouldRecord: boolean;
}

export function decideCheckIn(current: TicketState): CheckInDecision {
  switch (current) {
    case 'VALID':
      return { outcome: 'ADMITTED', nextState: 'CHECKED_IN', shouldRecord: true };
    case 'CHECKED_IN':
      return { outcome: 'ALREADY_CHECKED_IN', nextState: 'CHECKED_IN', shouldRecord: false };
    case 'VOID':
      return { outcome: 'REJECTED_VOID', nextState: 'VOID', shouldRecord: false };
    default: {
      // Exhaustiveness guard: a new TicketState must be handled explicitly.
      const exhaustive: never = current;
      throw new Error(`Unhandled ticket state: ${String(exhaustive)}`);
    }
  }
}

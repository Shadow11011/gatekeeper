import { describe, expect, it } from 'vitest';
import { decideCheckIn } from '../../src/lib/checkin.js';

describe('decideCheckIn', () => {
  it('admits a valid ticket and records the check-in', () => {
    expect(decideCheckIn('VALID')).toEqual({
      outcome: 'ADMITTED',
      nextState: 'CHECKED_IN',
      shouldRecord: true,
    });
  });

  it('treats a repeat scan as already checked in and does not record again', () => {
    expect(decideCheckIn('CHECKED_IN')).toEqual({
      outcome: 'ALREADY_CHECKED_IN',
      nextState: 'CHECKED_IN',
      shouldRecord: false,
    });
  });

  it('rejects a void ticket without recording anything', () => {
    expect(decideCheckIn('VOID')).toEqual({
      outcome: 'REJECTED_VOID',
      nextState: 'VOID',
      shouldRecord: false,
    });
  });

  it('is idempotent: only the first scan of a valid ticket records', () => {
    const first = decideCheckIn('VALID');
    const second = decideCheckIn(first.nextState);
    expect(first.shouldRecord).toBe(true);
    expect(second.shouldRecord).toBe(false);
    expect(second.outcome).toBe('ALREADY_CHECKED_IN');
  });
});

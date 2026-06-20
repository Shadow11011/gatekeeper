import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { QrError, signTicket, verifyTicket } from '../../src/lib/qr.js';

const SECRET = 'test-secret-test-secret';
const payload = { ticketId: 'tkt_123', orderId: 'ord_456' };

describe('signTicket / verifyTicket', () => {
  it('round-trips a payload', () => {
    const code = signTicket(payload, SECRET);
    expect(verifyTicket(code, SECRET)).toEqual(payload);
  });

  it('produces an opaque two-segment code', () => {
    const code = signTicket(payload, SECRET);
    expect(code.split('.')).toHaveLength(2);
    // The raw ids must not be plainly readable in the code string.
    expect(code).not.toContain('tkt_123');
  });

  it('requires both ids to sign', () => {
    expect(() => signTicket({ ticketId: '', orderId: 'x' }, SECRET)).toThrow(QrError);
    expect(() => signTicket({ ticketId: 'x', orderId: '' }, SECRET)).toThrow(QrError);
  });

  it('rejects a code signed under a different secret (forgery)', () => {
    const code = signTicket(payload, SECRET);
    expect(() => verifyTicket(code, 'a-totally-different-secret')).toThrow(QrError);
  });

  it('rejects a tampered payload segment', () => {
    const code = signTicket(payload, SECRET);
    const [, sig] = code.split('.');
    const forgedPayload = Buffer.from(JSON.stringify({ ticketId: 'tkt_999', orderId: 'ord_456' })).toString(
      'base64url',
    );
    expect(() => verifyTicket(`${forgedPayload}.${sig}`, SECRET)).toThrow(QrError);
  });

  it('rejects a tampered signature segment', () => {
    const code = signTicket(payload, SECRET);
    const [body] = code.split('.');
    expect(() => verifyTicket(`${body}.deadbeef`, SECRET)).toThrow(QrError);
  });

  it('rejects malformed and empty codes', () => {
    expect(() => verifyTicket('', SECRET)).toThrow(QrError);
    expect(() => verifyTicket('no-dot-here', SECRET)).toThrow(QrError);
    expect(() => verifyTicket('a.b.c', SECRET)).toThrow(QrError);
  });

  it('rejects a validly-signed but non-ticket payload', () => {
    // Sign arbitrary JSON correctly, then confirm the shape check still fails.
    const body = Buffer.from(JSON.stringify({ hello: 'world' })).toString('base64url');
    const sig = createHmac('sha256', SECRET).update(body).digest('base64url');
    expect(() => verifyTicket(`${body}.${sig}`, SECRET)).toThrow(QrError);
  });
});

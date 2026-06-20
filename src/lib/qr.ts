import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Tamper-proof ticket codes.
 *
 * A ticket "code" is the QR payload printed on the guest's ticket. We do not
 * want to hit the database just to know whether a code is even genuine, and we
 * certainly do not want someone editing a ticket id and walking in. So a code
 * is the base64url payload joined to an HMAC-SHA256 signature of that payload
 * under a server secret:
 *
 *     <base64url(JSON payload)>.<base64url(HMAC-SHA256(payload))>
 *
 * `verify` recomputes the signature and compares it in constant time. Any edit
 * to the payload, a forged signature, or a code minted under a different
 * secret is rejected before a single row is read. This is what makes door
 * scanning safe even on a flaky venue network.
 */

export interface TicketPayload {
  ticketId: string;
  orderId: string;
}

export class QrError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'QrError';
  }
}

function base64urlEncode(input: Buffer): string {
  return input.toString('base64url');
}

function sign(payloadSegment: string, secret: string): string {
  return createHmac('sha256', secret).update(payloadSegment).digest('base64url');
}

/** Produce the opaque, signed code for a ticket. */
export function signTicket(payload: TicketPayload, secret: string): string {
  if (!payload.ticketId || !payload.orderId) {
    throw new QrError('ticketId and orderId are required to sign a ticket');
  }
  const payloadSegment = base64urlEncode(Buffer.from(JSON.stringify(payload)));
  const signature = sign(payloadSegment, secret);
  return `${payloadSegment}.${signature}`;
}

/**
 * Verify a code and recover its payload. Throws `QrError` if the code is
 * malformed, tampered with, or signed under a different secret.
 */
export function verifyTicket(code: string, secret: string): TicketPayload {
  if (typeof code !== 'string' || code.length === 0) {
    throw new QrError('Code is empty');
  }

  const parts = code.split('.');
  if (parts.length !== 2) {
    throw new QrError('Code is malformed');
  }
  const [payloadSegment, signature] = parts as [string, string];

  const expected = sign(payloadSegment, secret);
  const provided = Buffer.from(signature);
  const expectedBuf = Buffer.from(expected);

  // Length check first: timingSafeEqual throws on length mismatch.
  if (
    provided.length !== expectedBuf.length ||
    !timingSafeEqual(provided, expectedBuf)
  ) {
    throw new QrError('Signature mismatch');
  }

  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(payloadSegment, 'base64url').toString('utf8'));
  } catch {
    throw new QrError('Payload is not valid JSON');
  }

  if (
    typeof payload !== 'object' ||
    payload === null ||
    typeof (payload as TicketPayload).ticketId !== 'string' ||
    typeof (payload as TicketPayload).orderId !== 'string'
  ) {
    throw new QrError('Payload is missing required fields');
  }

  const { ticketId, orderId } = payload as TicketPayload;
  return { ticketId, orderId };
}

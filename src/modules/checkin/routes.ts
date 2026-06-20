import { Router } from 'express';
import { Role } from '@prisma/client';
import { requireRole, verifyJwt } from '../../middleware/auth.js';
import { asyncHandler, validateBody } from '../../middleware/validate.js';
import { checkInSchema } from './schema.js';
import * as service from './service.js';

export const checkinRouter = Router();

checkinRouter.use(verifyJwt, requireRole(Role.DOOR_STAFF));

// Map the pure outcome to the HTTP status the door app reacts to:
//   ADMITTED            -> 200 (green, let them in)
//   ALREADY_CHECKED_IN  -> 409 (amber, already inside)
//   REJECTED_VOID       -> 422 (red, refunded/voided ticket)
const STATUS_BY_OUTCOME = {
  ADMITTED: 200,
  ALREADY_CHECKED_IN: 409,
  REJECTED_VOID: 422,
} as const;

checkinRouter.post(
  '/',
  validateBody(checkInSchema),
  asyncHandler(async (req, res) => {
    const result = await service.checkIn(req.body.code, req.user!.sub);
    res.status(STATUS_BY_OUTCOME[result.outcome]).json(result);
  }),
);

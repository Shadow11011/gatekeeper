import { Router } from 'express';
import { Role } from '@prisma/client';
import { requireRole, verifyJwt } from '../../middleware/auth.js';
import { asyncHandler, validateBody } from '../../middleware/validate.js';
import { createRepSchema } from './schema.js';
import * as service from './service.js';

export const repsRouter = Router();

repsRouter.use(verifyJwt, requireRole(Role.ORGANIZER));

repsRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    res.json({ reps: await service.listReps() });
  }),
);

repsRouter.post(
  '/',
  validateBody(createRepSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(await service.createRep(req.body));
  }),
);

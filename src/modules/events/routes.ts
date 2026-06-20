import { Router } from 'express';
import { Role } from '@prisma/client';
import { requireRole, verifyJwt } from '../../middleware/auth.js';
import { asyncHandler, param, validateBody, validateParams } from '../../middleware/validate.js';
import {
  createEventSchema,
  eventIdParam,
  ticketTypeSchema,
  updateEventSchema,
} from './schema.js';
import * as service from './service.js';

export const eventsRouter = Router();

// Listing events is public so buyers can browse what's on.
eventsRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    res.json({ events: await service.listEvents() });
  }),
);

eventsRouter.get(
  '/:id',
  validateParams(eventIdParam),
  asyncHandler(async (req, res) => {
    res.json(await service.getEventOrThrow(param(req, 'id')));
  }),
);

// Analytics and leaderboard are public read models for the organizer dashboard.
eventsRouter.get(
  '/:id/analytics',
  validateParams(eventIdParam),
  asyncHandler(async (req, res) => {
    res.json(await service.eventAnalytics(param(req, 'id')));
  }),
);

eventsRouter.get(
  '/:id/reps/leaderboard',
  validateParams(eventIdParam),
  asyncHandler(async (req, res) => {
    res.json(await service.repsLeaderboard(param(req, 'id')));
  }),
);

// Everything below mutates and is organizer-only.
eventsRouter.use(verifyJwt, requireRole(Role.ORGANIZER));

eventsRouter.post(
  '/',
  validateBody(createEventSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(await service.createEvent(req.body));
  }),
);

eventsRouter.patch(
  '/:id',
  validateParams(eventIdParam),
  validateBody(updateEventSchema),
  asyncHandler(async (req, res) => {
    res.json(await service.setEventStatus(param(req, 'id'), req.body.status));
  }),
);

eventsRouter.post(
  '/:id/ticket-types',
  validateParams(eventIdParam),
  validateBody(ticketTypeSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(await service.addTicketType(param(req, 'id'), req.body));
  }),
);

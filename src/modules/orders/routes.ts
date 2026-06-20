import { Router } from 'express';
import { asyncHandler, param, validateBody, validateParams } from '../../middleware/validate.js';
import { createOrderSchema, orderIdParam } from './schema.js';
import * as service from './service.js';

export const ordersRouter = Router();

// Buyer-facing: place an order. Public so a guest checkout needs no account.
ordersRouter.post(
  '/',
  validateBody(createOrderSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(await service.createOrder(req.body));
  }),
);

ordersRouter.get(
  '/:id',
  validateParams(orderIdParam),
  asyncHandler(async (req, res) => {
    res.json(await service.getOrderOrThrow(param(req, 'id')));
  }),
);

// Payment confirmation. In production this is where a Paystack webhook lands
// after a successful charge; it is left unauthenticated for that reason and a
// real deployment would verify the PSP signature here instead of a JWT.
ordersRouter.post(
  '/:id/pay',
  validateParams(orderIdParam),
  asyncHandler(async (req, res) => {
    const result = await service.payOrder(param(req, 'id'));
    res.status(200).json({
      order: { id: result.order.id, status: result.order.status, totalKobo: result.order.totalKobo },
      tickets: result.tickets,
      alreadyPaid: result.alreadyPaid,
    });
  }),
);

import { Router } from 'express';
import { asyncHandler, validateBody } from '../../middleware/validate.js';
import { loginSchema, registerSchema } from './schema.js';
import * as service from './service.js';

export const authRouter = Router();

authRouter.post(
  '/register',
  validateBody(registerSchema),
  asyncHandler(async (req, res) => {
    const result = await service.register(req.body);
    res.status(201).json(result);
  }),
);

authRouter.post(
  '/login',
  validateBody(loginSchema),
  asyncHandler(async (req, res) => {
    const result = await service.login(req.body);
    res.status(200).json(result);
  }),
);

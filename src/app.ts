import express, { type Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { pinoHttp } from 'pino-http';
import { logger } from './logger.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';
import { authRouter } from './modules/auth/routes.js';
import { eventsRouter } from './modules/events/routes.js';
import { repsRouter } from './modules/reps/routes.js';
import { ordersRouter } from './modules/orders/routes.js';
import { checkinRouter } from './modules/checkin/routes.js';

/**
 * Assemble the Express application. Kept free of `listen()` so tests can mount
 * it with supertest and the bootstrap in index.ts can own the lifecycle.
 */
export function createApp(): Express {
  const app = express();

  app.use(helmet());
  app.use(cors());
  app.use(express.json({ limit: '100kb' }));
  app.use(pinoHttp({ logger, autoLogging: process.env.NODE_ENV !== 'test' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'gatekeeper', time: new Date().toISOString() });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/events', eventsRouter);
  app.use('/api/reps', repsRouter);
  app.use('/api/orders', ordersRouter);
  app.use('/api/checkin', checkinRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

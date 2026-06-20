import pino from 'pino';

const isProduction = process.env.NODE_ENV === 'production';

export const logger = pino({
  level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === 'test' ? 'silent' : 'info'),
  // Pretty transport is intentionally omitted to keep the dependency list lean;
  // pipe through `pino-pretty` in development if you want colourised logs.
  base: undefined,
  ...(isProduction ? {} : { timestamp: pino.stdTimeFunctions.isoTime }),
});

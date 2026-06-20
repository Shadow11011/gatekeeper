import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { ZodTypeAny, z } from 'zod';

/**
 * Build a middleware that validates and *replaces* part of the request with the
 * parsed, typed result. Downstream handlers read from `req.body` / `req.query`
 * / `req.params` already coerced and trusted. A ZodError thrown here is caught
 * by the global error handler and rendered as a 400 with field details.
 */
export function validateBody<T extends ZodTypeAny>(schema: T): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    req.body = schema.parse(req.body) as z.infer<T>;
    next();
  };
}

export function validateQuery<T extends ZodTypeAny>(schema: T): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    // req.query is a getter-only property on newer Express typings, so assign
    // the parsed result onto the existing object rather than replacing it.
    Object.assign(req.query, schema.parse(req.query));
    next();
  };
}

export function validateParams<T extends ZodTypeAny>(schema: T): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    Object.assign(req.params, schema.parse(req.params));
    next();
  };
}

/**
 * Read a route parameter that a preceding `validateParams` has already proven
 * present. Express types `req.params[x]` as possibly-undefined; this narrows it
 * and fails loudly if a route is wired up without its validator.
 */
export function param(req: Request, name: string): string {
  const value = req.params[name];
  if (value === undefined) {
    throw new Error(`Route parameter "${name}" is missing`);
  }
  return value;
}

/**
 * Wrap an async route handler so rejected promises reach Express's error
 * handler. Express 4 does not await handlers, so without this an async throw
 * would become an unhandled rejection.
 */
export function asyncHandler(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
): RequestHandler {
  return (req, res, next) => {
    handler(req, res, next).catch(next);
  };
}

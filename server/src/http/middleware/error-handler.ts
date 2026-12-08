import type { ErrorRequestHandler, RequestHandler } from 'express';
import { z, ZodError } from 'zod';
import { AppError } from '../errors.ts';
import { logger } from '../../config/logger.ts';

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(AppError.notFound(`Route ${req.method} ${req.path} does not exist`));
};

// Express 5 forwards rejected promises from async handlers automatically, so
// this catches both thrown errors and rejected promises.
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ZodError) {
    const { formErrors, fieldErrors } = z.flattenError(err);
    res.status(400).json({
      error: { code: 'validation_error', message: 'Request validation failed', formErrors, fieldErrors },
    });
    return;
  }

  if (err instanceof AppError) {
    res.status(err.status).json({
      error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) },
    });
    return;
  }

  logger.error('Unhandled error', { error: err instanceof Error ? err.message : String(err) });
  res.status(500).json({
    error: { code: 'internal_error', message: 'An unexpected error occurred' },
  });
};

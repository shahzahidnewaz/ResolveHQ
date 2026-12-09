import type { ErrorRequestHandler, RequestHandler } from 'express';
import { z, ZodError } from 'zod';
import { APIError } from 'better-auth';
import { AppError } from '../errors.ts';
import { logger } from '../../config/logger.ts';

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(AppError.notFound(`Route ${req.method} ${req.path} does not exist`));
};

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({
      error: { code: 'validation_error', message: 'The request body is not valid JSON' },
    });
    return;
  }

  if (err instanceof ZodError) {
    const { formErrors, fieldErrors } = z.flattenError(err);
    res.status(400).json({
      error: {
        code: 'validation_error',
        message: 'Request validation failed',
        formErrors,
        fieldErrors,
      },
    });
    return;
  }

  if (err instanceof AppError) {
    res.status(err.status).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    });
    return;
  }

  if (err instanceof APIError) {
    const body = err.body as { code?: string; message?: string } | undefined;
    res.status(err.statusCode).json({
      error: { code: body?.code ?? 'auth_error', message: body?.message ?? err.message },
    });
    return;
  }

  logger.error('Unhandled error', { error: err instanceof Error ? err.message : String(err) });
  res.status(500).json({
    error: { code: 'internal_error', message: 'An unexpected error occurred' },
  });
};

import type { ErrorRequestHandler, RequestHandler } from 'express';
import { z, ZodError } from 'zod';
import { APIError } from 'better-auth';
import { AppError } from '../errors.ts';
import { logger } from '../../config/logger.ts';
import { describeError } from '../../config/describe-error.ts';

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(AppError.notFound(`Route ${req.method} ${req.path} does not exist`));
};

const DATABASE_UNREACHABLE = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EHOSTUNREACH',
  'P1001',
  'P1002',
  'P1008',
  'P1017',
  'P2024',
]);

type Mapped = {
  status: number;
  code: string;
  message: string;
  extra?: Record<string, unknown>;
};

/** Turns an expected failure into a response. Returns null for anything that is a bug. */
function mapError(err: unknown): Mapped | null {
  if (err instanceof SyntaxError && 'body' in err) {
    return { status: 400, code: 'validation_error', message: 'The request body is not valid JSON' };
  }

  if (err instanceof ZodError) {
    const { formErrors, fieldErrors } = z.flattenError(err);
    return {
      status: 400,
      code: 'validation_error',
      message: 'Request validation failed',
      extra: { formErrors, fieldErrors },
    };
  }

  if (err instanceof AppError) {
    return {
      status: err.status,
      code: err.code,
      message: err.message,
      ...(err.details ? { extra: { details: err.details } } : {}),
    };
  }

  if (err instanceof APIError) {
    if (err.statusCode >= 500) return null;
    const body = err.body as { code?: string; message?: string } | undefined;
    return {
      status: err.statusCode,
      code: body?.code ?? 'auth_error',
      message: body?.message ?? err.message,
    };
  }

  const { code, type, status } = (err ?? {}) as {
    code?: unknown;
    type?: unknown;
    status?: unknown;
  };

  // body-parser rejects a request with a `type` and a 4xx status.
  if (typeof type === 'string' && typeof status === 'number' && status >= 400 && status < 500) {
    return status === 413
      ? { status, code: 'payload_too_large', message: 'The request body is too large' }
      : { status, code: 'bad_request', message: 'The request could not be read' };
  }

  if (typeof code === 'string') {
    // The record changed between being read and being written.
    if (code === 'P2025') {
      return { status: 404, code: 'not_found', message: 'Resource not found' };
    }
    if (code === 'P2002') {
      return { status: 409, code: 'conflict', message: 'A record with these details already exists' };
    }
    if (DATABASE_UNREACHABLE.has(code)) {
      return {
        status: 503,
        code: 'service_unavailable',
        message: 'The service is temporarily unavailable',
      };
    }
  }

  return null;
}

export const errorHandler: ErrorRequestHandler = (err, req, res, next) => {
  // Part of the response has gone out, so all that is left is to drop the connection.
  if (res.headersSent) {
    next(err);
    return;
  }

  const requestId = res.locals.requestId as string | undefined;
  const mapped = mapError(err) ?? {
    status: 500,
    code: 'internal_error',
    message: 'An unexpected error occurred',
  };

  if (mapped.status >= 500) {
    logger.error(mapped.status === 500 ? 'Unhandled error' : 'Request failed', {
      requestId,
      method: req.method,
      path: req.path,
      status: mapped.status,
      ...describeError(err),
    });
  }

  res.status(mapped.status).json({
    error: { code: mapped.code, message: mapped.message, ...mapped.extra, requestId },
  });
};

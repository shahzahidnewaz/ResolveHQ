import type { RequestHandler } from 'express';
import { fromNodeHeaders } from 'better-auth/node';
import { auth } from './auth.ts';
import { AppError } from '../http/errors.ts';

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  role: string;
};

// Attaches `req.user` when a valid session cookie is present.
export const requireAuth: RequestHandler = async (req, _res, next) => {
  try {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });

    if (!session?.user) {
      next(AppError.unauthorized());
      return;
    }

    req.user = {
      id: session.user.id,
      email: session.user.email,
      name: session.user.name,
      role: session.user.role ?? 'agent',
    };

    next();
  } catch (error) {
    next(error);
  }
};

// Must be mounted after `requireAuth`.
export function requireRole(...roles: string[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) {
      next(AppError.unauthorized());
      return;
    }

    if (!roles.includes(req.user.role)) {
      next(AppError.forbidden());
      return;
    }

    next();
  };
}

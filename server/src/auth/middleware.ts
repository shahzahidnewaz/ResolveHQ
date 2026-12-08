import type { RequestHandler } from 'express';
import { fromNodeHeaders } from 'better-auth/node';
import { auth } from './auth.ts';
import { isRole, type Role } from './roles.ts';
import { AppError } from '../http/errors.ts';

export type SessionUser = {
  id: string;
  email: string;
  name: string;

  role?: Role;
};

export const requireAuth: RequestHandler = async (req, _res, next) => {
  try {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });

    if (!session?.user) {
      next(AppError.unauthorized());
      return;
    }

    const role = session.user.role;

    req.user = {
      id: session.user.id,
      email: session.user.email,
      name: session.user.name,
      ...(isRole(role) ? { role } : {}),
    };

    next();
  } catch (error) {
    next(error);
  }
};

export function requireRole(...roles: Role[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) {
      next(AppError.unauthorized());
      return;
    }

    if (!req.user.role || !roles.includes(req.user.role)) {
      next(AppError.forbidden());
      return;
    }

    next();
  };
}

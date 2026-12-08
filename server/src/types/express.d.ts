import type { SessionUser } from '../auth/middleware.ts';

declare global {
  namespace Express {
    interface Request {
      user?: SessionUser;
    }
  }
}

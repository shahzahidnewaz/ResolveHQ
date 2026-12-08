import type { SessionUser } from '../auth/middleware.ts';

// Declaration merging so `req.user` is typed on Express's Request.
declare global {
  namespace Express {
    interface Request {
      user?: SessionUser;
    }
  }
}

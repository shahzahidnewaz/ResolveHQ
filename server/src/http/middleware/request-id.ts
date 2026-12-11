import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';

// A proxy may supply its own ID. Anything else is replaced, since it ends up in the logs.
const SAFE_ID = /^[A-Za-z0-9-]{8,64}$/;

export const requestId: RequestHandler = (req, res, next) => {
  const incoming = req.get('x-request-id');
  const id = incoming && SAFE_ID.test(incoming) ? incoming : randomUUID();

  res.locals.requestId = id;
  res.setHeader('X-Request-Id', id);
  next();
};

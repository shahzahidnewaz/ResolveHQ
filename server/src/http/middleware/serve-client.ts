import { existsSync } from 'node:fs';
import path from 'node:path';
import express, { type RequestHandler } from 'express';
import { logger } from '../../config/logger.ts';

export function serveClient(clientDistPath: string): RequestHandler {
  const indexPath = path.join(clientDistPath, 'index.html');

  if (!existsSync(indexPath)) {
    logger.warn('the client build was not found, so only the API will be served', {
      path: clientDistPath,
    });
    return (_req, _res, next) => next();
  }

  const staticFiles = express.static(clientDistPath, { index: false, maxAge: '1h' });

  return (req, res, next) => {
    if (req.path.startsWith('/api')) {
      next();
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      next();
      return;
    }

    staticFiles(req, res, (error?: unknown) => {
      if (error) {
        next(error);
        return;
      }

      res.sendFile(indexPath, (sendError?: unknown) => {
        if (sendError) {
          next(sendError);
        }
      });
    });
  };
}

import { timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');

  if (left.length !== right.length) {
    timingSafeEqual(left, left);
    return false;
  }

  return timingSafeEqual(left, right);
}

function parseBasicAuth(header: string | undefined): {
  username: string;
  password: string;
} | null {
  if (!header) return null;

  const [scheme, encoded] = header.split(' ');
  if (!encoded || scheme?.toLowerCase() !== 'basic') return null;

  let decoded: string;
  try {
    decoded = Buffer.from(encoded, 'base64').toString('utf8');
  } catch {
    return null;
  }

  const separator = decoded.indexOf(':');
  if (separator === -1) return null;

  return {
    username: decoded.slice(0, separator),
    password: decoded.slice(separator + 1),
  };
}

export function createBasicAuthGuard(username: string, password: string): RequestHandler {
  if (!username || !password) {
    return (_req, res) => {
      res.status(503).json({
        error: {
          code: 'webhook_not_configured',
          message: 'The inbound webhook is not configured',
        },
      });
    };
  }

  return (req, res, next) => {
    const credentials = parseBasicAuth(req.headers.authorization);

    if (
      !credentials ||
      !safeEqual(credentials.username, username) ||
      !safeEqual(credentials.password, password)
    ) {
      res.setHeader('WWW-Authenticate', 'Basic realm="ResolveHQ Inbound", charset="UTF-8"');
      res.status(401).json({
        error: { code: 'unauthorized', message: 'Invalid inbound webhook credentials' },
      });
      return;
    }

    next();
  };
}

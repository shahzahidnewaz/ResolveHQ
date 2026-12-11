import { createAuthClient } from 'better-auth/react';
import { toResponseError, toTransportError } from './errors.ts';

export const authClient = createAuthClient();

const ROLES = ['admin', 'agent'] as const;
type Role = (typeof ROLES)[number];

function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  role: Role | null;
};

const SESSION_TIMEOUT_MS = 15_000;

/**
 * Returns null only when the server says nobody is signed in. A server that
 * cannot be reached or is failing throws, so an outage never looks like a sign-out.
 */
export async function getSessionUser(): Promise<SessionUser | null> {
  let result: Awaited<ReturnType<typeof authClient.getSession>>;

  try {
    result = await authClient.getSession({
      fetchOptions: { signal: AbortSignal.timeout(SESSION_TIMEOUT_MS) },
    });
  } catch (cause) {
    throw toTransportError(cause);
  }

  const { data, error } = result;
  if (error && error.status !== 401) throw toResponseError(error.status, { error });
  if (!data?.user) return null;
  const { id, name, email, role } = data.user as {
    id: string;
    name: string;
    email: string;
    role?: unknown;
  };
  return { id, name, email, role: isRole(role) ? role : null };
}

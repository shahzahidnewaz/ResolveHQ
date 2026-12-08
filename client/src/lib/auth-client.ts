import { createAuthClient } from 'better-auth/react';

export const authClient = createAuthClient();

export const ROLES = ['admin', 'agent'] as const;
export type Role = (typeof ROLES)[number];

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  role: Role | null;
};

export async function getSessionUser(): Promise<SessionUser | null> {
  const { data } = await authClient.getSession();
  if (!data?.user) return null;
  const { id, name, email, role } = data.user as {
    id: string;
    name: string;
    email: string;
    role?: unknown;
  };
  return { id, name, email, role: isRole(role) ? role : null };
}

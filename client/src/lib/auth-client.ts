import { createAuthClient } from 'better-auth/react';

// Same origin: Vite proxies /api to the server, so the session cookie stays first-party.
export const authClient = createAuthClient();

export type SessionUser = {
  id: string;
  name: string;
  email: string;
};

export async function getSessionUser(): Promise<SessionUser | null> {
  const { data } = await authClient.getSession();
  if (!data?.user) return null;
  const { id, name, email } = data.user;
  return { id, name, email };
}

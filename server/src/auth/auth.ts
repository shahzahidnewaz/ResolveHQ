import { betterAuth } from 'better-auth';
import { admin } from 'better-auth/plugins';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { prisma } from '../db/prisma.ts';
import { env } from '../config/env.ts';

// Public sign-up is disabled: the admin account is seeded from the
// environment and admins create agent accounts via the admin API.
export const auth = betterAuth({
  appName: 'ResolveHQ',
  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.BETTER_AUTH_URL,

  database: prismaAdapter(prisma, {
    provider: 'postgresql',
  }),

  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
  },

  plugins: [
    admin({
      defaultRole: 'agent',
      adminRoles: ['admin'],
    }),
  ],
});

export type Auth = typeof auth;

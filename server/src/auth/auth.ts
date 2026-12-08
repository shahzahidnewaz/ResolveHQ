import { betterAuth } from 'better-auth';
import { admin } from 'better-auth/plugins';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { prisma } from '../db/prisma.ts';
import { env } from '../config/env.ts';
import { allowedOrigins } from '../config/origins.ts';
import { pluginRoles } from './roles.ts';

export const auth = betterAuth({
  appName: 'ResolveHQ',
  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.BETTER_AUTH_URL,

  trustedOrigins: allowedOrigins,

  database: prismaAdapter(prisma, {
    provider: 'postgresql',
  }),

  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
  },

  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 days
    updateAge: 60 * 60 * 24, // extend the expiry at most once a day
    // Every request reads the session row from Postgres, so revoking or banning takes effect immediately.
    cookieCache: { enabled: false },
  },

  advanced: {
    disableOriginCheck: env.BETTER_AUTH_FORCE_ORIGIN_CHECK
      ? false
      : undefined,
  },

  plugins: [
    admin({
      defaultRole: 'agent',
      adminRoles: ['admin'],
      roles: pluginRoles,
    }),
  ],
});

export type Auth = typeof auth;

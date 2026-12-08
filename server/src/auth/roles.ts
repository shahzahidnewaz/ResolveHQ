import { defaultAc } from 'better-auth/plugins/admin/access';

export const ROLES = ['admin', 'agent'] as const;

export type Role = (typeof ROLES)[number];

export function isRole(value: string | null | undefined): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

export const adminRole = defaultAc.newRole({
  user: [
    'create',
    'list',
    'set-role',
    'ban',
    'impersonate',
    'delete',
    'set-password',
    'set-email',
    'set-phone',
    'get',
    'update',
  ],
  session: ['list', 'revoke', 'delete'],
});

export const agentRole = defaultAc.newRole({
  user: ['list', 'get', 'update'],
  session: ['list'],
});

export const pluginRoles = {
  admin: adminRole,
  agent: agentRole,
};

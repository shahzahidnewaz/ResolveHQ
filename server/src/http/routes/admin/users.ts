import { Router } from 'express';
import { z } from 'zod';
import { fromNodeHeaders } from 'better-auth/node';
import { auth } from '../../../auth/auth.ts';
import { requireAuth, requireRole } from '../../../auth/middleware.ts';
import { isRole, ROLES, type Role } from '../../../auth/roles.ts';
import { AppError } from '../../errors.ts';

export const adminUsersRouter: Router = Router();

adminUsersRouter.use(requireAuth, requireRole('admin'));

const listQuerySchema = z.object({
  search: z.string().trim().min(1).max(200).optional(),
  limit: z.coerce.number().int().positive().max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

const createBodySchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.email(),
  password: z.string().min(8).max(200),
  role: z.enum(ROLES).default('agent'),
});

const updateBodySchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    role: z.enum(ROLES).optional(),
  })
  .refine((body) => body.name !== undefined || body.role !== undefined, {
    message: 'Provide a name or a role to update',
  });

const userIdSchema = z.object({ userId: z.string().trim().min(1) });

const deactivateBodySchema = z.object({
  banReason: z.string().trim().max(300).optional(),
});

type ManagedUser = {
  id: string;
  name: string;
  email: string;
  role: string | null;
  banned: boolean | null;
  banReason: string | null;
  banExpires: Date | null;
  createdAt: Date;
};

type RawUser = Record<string, unknown>;

function toManagedUser(user: RawUser): ManagedUser {
  return {
    id: String(user.id),
    name: String(user.name ?? ''),
    email: String(user.email ?? ''),
    role: typeof user.role === 'string' ? user.role : null,
    banned: typeof user.banned === 'boolean' ? user.banned : false,
    banReason: typeof user.banReason === 'string' ? user.banReason : null,
    banExpires: user.banExpires instanceof Date ? user.banExpires : null,
    createdAt: user.createdAt instanceof Date ? user.createdAt : new Date(0),
  };
}

adminUsersRouter.get('/users', async (req, res, next) => {
  try {
    const query = listQuerySchema.parse(req.query);

    const result = await auth.api.listUsers({
      headers: fromNodeHeaders(req.headers),
      query: {
        ...(query.search ? { searchValue: query.search, searchField: 'email' as const } : {}),
        limit: query.limit,
        offset: query.offset,
        sortBy: 'createdAt',
        sortDirection: 'desc' as const,
      },
    });

    const users = (result.users ?? []).map((user) => toManagedUser(user as unknown as RawUser));

    res.json({
      users,
      total: result.total ?? users.length,
      limit: query.limit,
      offset: query.offset,
    });
  } catch (error) {
    next(error);
  }
});

adminUsersRouter.post('/users', async (req, res, next) => {
  try {
    const body = createBodySchema.parse(req.body);

    const created = await auth.api.createUser({
      body: {
        email: body.email,
        password: body.password,
        name: body.name,
        role: body.role,
      },
      headers: fromNodeHeaders(req.headers),
    });

    res.status(201).json({ user: toManagedUser(created.user as unknown as RawUser) });
  } catch (error) {
    next(error);
  }
});

adminUsersRouter.patch('/users/:userId', async (req, res, next) => {
  try {
    const { userId } = userIdSchema.parse(req.params);
    const body = updateBodySchema.parse(req.body);

    if (req.user && userId === req.user.id && body.role !== undefined && body.role !== 'admin') {
      throw AppError.badRequest('You cannot remove your own admin role');
    }

    const data: Record<string, unknown> = {};
    if (body.name !== undefined) data.name = body.name;
    if (body.role !== undefined) data.role = body.role;

    const updated = await auth.api.adminUpdateUser({
      body: { userId, data },
      headers: fromNodeHeaders(req.headers),
    });

    const merged = {
      ...(updated as unknown as RawUser),
      ...(body.role !== undefined ? { role: body.role } : {}),
    };

    res.json({ user: toManagedUser(merged) });
  } catch (error) {
    next(error);
  }
});

adminUsersRouter.post('/users/:userId/deactivate', async (req, res, next) => {
  try {
    const { userId } = userIdSchema.parse(req.params);
    const body = deactivateBodySchema.parse(req.body);

    if (req.user && userId === req.user.id) {
      throw AppError.badRequest('You cannot deactivate your own account');
    }

    await auth.api.banUser({
      body: {
        userId,
        ...(body.banReason ? { banReason: body.banReason } : {}),
      },
      headers: fromNodeHeaders(req.headers),
    });

    res.json({ userId, deactivated: true });
  } catch (error) {
    next(error);
  }
});

adminUsersRouter.post('/users/:userId/reactivate', async (req, res, next) => {
  try {
    const { userId } = userIdSchema.parse(req.params);

    await auth.api.unbanUser({
      body: { userId },
      headers: fromNodeHeaders(req.headers),
    });

    res.json({ userId, deactivated: false });
  } catch (error) {
    next(error);
  }
});

export function isAdminRole(role: string | null | undefined): role is Role {
  return isRole(role) && role === 'admin';
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fieldErrors?: Record<string, string[]>;

  constructor(
    status: number,
    code: string,
    message: string,
    fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...init?.headers,
    },
    ...init,
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    const error = (payload as { error?: { code?: string; message?: string; fieldErrors?: Record<string, string[]> } })
      ?.error;

    throw new ApiError(
      response.status,
      error?.code ?? 'unknown_error',
      error?.message ?? `Request failed with status ${response.status}`,
      error?.fieldErrors,
    );
  }

  return payload as T;
}

export type HealthResponse = {
  status: 'ok' | 'degraded';
  database: 'up' | 'down';
  durationMs: number;
  uptimeSeconds: number;
};

export const api = {
  health: () => request<HealthResponse>('/api/health'),
};

export type ManagedUser = {
  id: string;
  name: string;
  email: string;
  role: string | null;
  banned: boolean;
  banReason: string | null;
  banExpires: string | null;
  createdAt: string;
};

export type ManagedUserList = {
  users: ManagedUser[];
  total: number;
  limit: number;
  offset: number;
};

export const adminApi = {
  listUsers: (params?: { search?: string; limit?: number; offset?: number }) => {
    const query = new URLSearchParams();
    if (params?.search) query.set('search', params.search);
    if (params?.limit !== undefined) query.set('limit', String(params.limit));
    if (params?.offset !== undefined) query.set('offset', String(params.offset));
    const suffix = query.toString();
    return request<ManagedUserList>(`/api/admin/users${suffix ? `?${suffix}` : ''}`);
  },

  createUser: (body: { name: string; email: string; password: string; role?: 'admin' | 'agent' }) =>
    request<{ user: ManagedUser }>('/api/admin/users', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateUser: (userId: string, body: { name?: string; role?: 'admin' | 'agent' }) =>
    request<{ user: ManagedUser }>(`/api/admin/users/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  deactivateUser: (userId: string, banReason?: string) =>
    request<{ userId: string; deactivated: boolean }>(
      `/api/admin/users/${encodeURIComponent(userId)}/deactivate`,
      {
        method: 'POST',
        body: JSON.stringify(banReason ? { banReason } : {}),
      },
    ),

  reactivateUser: (userId: string) =>
    request<{ userId: string; deactivated: boolean }>(
      `/api/admin/users/${encodeURIComponent(userId)}/reactivate`,
      { method: 'POST', body: JSON.stringify({}) },
    ),
};

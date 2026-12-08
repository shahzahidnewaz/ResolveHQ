// All requests go to `/api/*` on the same origin; the Vite dev server proxies
// that prefix to the Express backend, so no CORS preflight is needed in
// development and no base URL is baked into the bundle.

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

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
    const error = (
      payload as {
        error?: { code?: string; message?: string; fieldErrors?: Record<string, string[]> };
      }
    )?.error;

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

export const TICKET_STATUSES = ['Open', 'Resolved', 'Closed'] as const;
export const TICKET_CATEGORIES = ['GeneralQuestion', 'TechnicalQuestion', 'RefundRequest'] as const;

export type TicketStatus = (typeof TICKET_STATUSES)[number];
export type TicketCategory = (typeof TICKET_CATEGORIES)[number];

export const AI_STATUSES = ['pending', 'failed', 'complete'] as const;
export type AiStatus = (typeof AI_STATUSES)[number];

export type TicketSummary = {
  id: string;
  subject: string;
  status: TicketStatus;
  assignedCategory: TicketCategory | null;
  aiCategory: TicketCategory | null;
  categoryStatus: AiStatus;
  assignedToId: string | null;
  assignedToName: string | null;
  studentEmail: string;
  studentName: string | null;
  createdAt: string;
  updatedAt: string;
};

export type TicketMessage = {
  id: string;
  direction: 'inbound' | 'outbound';
  body: string;
  author: string | null;
  createdAt: string;
};

export type TicketEvent = {
  id: string;
  type: string;
  actorId: string | null;
  createdAt: string;
};

export type TicketDetail = TicketSummary & {
  aiSummary: string | null;
  summaryStatus: AiStatus;
  messages: TicketMessage[];
  events: TicketEvent[];
};

export type TicketListParams = {
  status?: TicketStatus;
  category?: TicketCategory;
  search?: string;
  assignedTo?: string;
  unassigned?: boolean;
  sortBy?: 'createdAt' | 'updatedAt' | 'subject';
  sortDirection?: 'asc' | 'desc';
  limit?: number;
  offset?: number;
};

export type TicketListResponse = {
  tickets: TicketSummary[];
  total: number;
  limit: number;
  offset: number;
  sortBy: string;
  sortDirection: string;
};

export const ticketsApi = {
  list: (params: TicketListParams = {}) => {
    const query = new URLSearchParams();
    if (params.status) query.set('status', params.status);
    if (params.category) query.set('category', params.category);
    if (params.search) query.set('search', params.search);
    if (params.assignedTo) query.set('assignedTo', params.assignedTo);
    if (params.unassigned) query.set('unassigned', 'true');
    if (params.sortBy) query.set('sortBy', params.sortBy);
    if (params.sortDirection) query.set('sortDirection', params.sortDirection);
    if (params.limit !== undefined) query.set('limit', String(params.limit));
    if (params.offset !== undefined) query.set('offset', String(params.offset));
    const suffix = query.toString();
    return request<TicketListResponse>(`/api/tickets${suffix ? `?${suffix}` : ''}`);
  },

  get: (ticketId: string) =>
    request<{ ticket: TicketDetail }>(`/api/tickets/${encodeURIComponent(ticketId)}`),

  update: (
    ticketId: string,
    body: { status?: TicketStatus; category?: TicketCategory; assignedToId?: string | null },
  ) =>
    request<{ ticket: TicketSummary }>(`/api/tickets/${encodeURIComponent(ticketId)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  reply: (ticketId: string, body: { body: string; status?: TicketStatus }) =>
    request<{ messageId: string; status: string }>(
      `/api/tickets/${encodeURIComponent(ticketId)}/reply`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    ),

  reclassify: (ticketId: string) =>
    request<{ ticketId: string; status: string }>(
      `/api/tickets/${encodeURIComponent(ticketId)}/reclassify`,
      { method: 'POST', body: JSON.stringify({}) },
    ),
};

export type SuggestionStatus = 'pending' | 'edited' | 'sent' | 'discarded';

export type ReplySuggestion = {
  id: string;
  ticketId: string;
  body: string;
  status: SuggestionStatus;
  answerable: boolean;
  citedArticleIds: string[];
  createdAt: string;
  updatedAt: string;
};

export const suggestionsApi = {
  list: (ticketId: string) =>
    request<{ suggestions: ReplySuggestion[] }>(
      `/api/tickets/${encodeURIComponent(ticketId)}/suggestions`,
    ),

  generate: (ticketId: string) =>
    request<{ suggestion: ReplySuggestion }>(
      `/api/tickets/${encodeURIComponent(ticketId)}/suggestions`,
      { method: 'POST', body: JSON.stringify({}) },
    ),

  edit: (suggestionId: string, body: { body: string }) =>
    request<{ suggestion: ReplySuggestion }>(
      `/api/suggestions/${encodeURIComponent(suggestionId)}`,
      { method: 'PATCH', body: JSON.stringify(body) },
    ),

  send: (suggestionId: string, body: { body: string }) =>
    request<{ suggestion: ReplySuggestion; messageId: string; status: string }>(
      `/api/suggestions/${encodeURIComponent(suggestionId)}/send`,
      { method: 'POST', body: JSON.stringify(body) },
    ),

  discard: (suggestionId: string) =>
    request<{ suggestion: ReplySuggestion }>(
      `/api/suggestions/${encodeURIComponent(suggestionId)}/discard`,
      { method: 'POST', body: JSON.stringify({}) },
    ),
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

export type KnowledgeArticle = {
  id: string;
  title: string;
  slug: string;
  content: string;
  createdAt: string;
  updatedAt: string;
};

export type KnowledgeArticleList = {
  articles: KnowledgeArticle[];
  total: number;
  limit: number;
  offset: number;
};

export const knowledgeApi = {
  list: (params?: { search?: string; limit?: number; offset?: number }) => {
    const query = new URLSearchParams();
    if (params?.search) query.set('search', params.search);
    if (params?.limit !== undefined) query.set('limit', String(params.limit));
    if (params?.offset !== undefined) query.set('offset', String(params.offset));
    const suffix = query.toString();
    return request<KnowledgeArticleList>(`/api/admin/articles${suffix ? `?${suffix}` : ''}`);
  },

  get: (articleId: string) =>
    request<{ article: KnowledgeArticle }>(`/api/admin/articles/${encodeURIComponent(articleId)}`),

  create: (body: { title: string; slug: string; content: string }) =>
    request<{ article: KnowledgeArticle }>('/api/admin/articles', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  update: (articleId: string, body: { title?: string; slug?: string; content?: string }) =>
    request<{ article: KnowledgeArticle }>(`/api/admin/articles/${encodeURIComponent(articleId)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  remove: (articleId: string) =>
    request<void>(`/api/admin/articles/${encodeURIComponent(articleId)}`, { method: 'DELETE' }),
};

export type DashboardStats = {
  range: { days: number; since: string };
  total: number;
  statuses: Array<{ status: TicketStatus; count: number }>;
  categories: Array<{ category: TicketCategory; count: number; unclassified: number }>;
  responseTime: {
    averageHours: number | null;
    medianHours: number | null;
    resolvedCount: number;
  };
  suggestions: {
    total: number;
    sent: number;
    discarded: number;
    edited: number;
    pending: number;
    sentUnchanged: number;
    sentEdited: number;
    answerable: number;
    unanswered: number;
  };
};

export const dashboardApi = {
  stats: (days = 30) => request<DashboardStats>(`/api/dashboard/stats?days=${days}`),
};

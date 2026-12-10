import type {
  AgentExecutionLog,
  FoundReport,
  LostReport,
  NotificationRecord,
  PlatformStats,
  PotentialMatch,
  RecoveryRecord,
  SystemCapabilities,
  UserProfile,
  VerificationSessionPublic,
} from '../shared/types';

let inMemoryBearerToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryBearerToken = token;
}

async function apiRequest<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'XMLHttpRequest');

  if (inMemoryBearerToken) {
    headers.set('Authorization', `Bearer ${inMemoryBearerToken}`);
  }

  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  if (!isFormData && options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed with status ${res.status}`);
  }
  return data as T;
}

export const api = {
  getCapabilities: () => apiRequest<SystemCapabilities>('/api/capabilities'),
  getStats: () => apiRequest<PlatformStats>('/api/stats'),
  getMe: () => apiRequest<{ user: UserProfile | null }>('/api/auth/me'),

  signup: async (payload: {
    email: string;
    password: string;
    full_name: string;
    role: 'student' | 'staff';
    campus_id?: string;
    department?: string;
  }) => {
    const res = await apiRequest<{ user: UserProfile; token: string }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setAuthToken(res.token);
    return res;
  },

  login: async (payload: { email: string; password: string }) => {
    const res = await apiRequest<{ user: UserProfile; token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setAuthToken(res.token);
    return res;
  },

  demoLogin: async (email: string) => {
    const res = await apiRequest<{ user: UserProfile; token: string }>('/api/auth/demo-login', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
    setAuthToken(res.token);
    return res;
  },

  logout: async () => {
    setAuthToken(null);
    return apiRequest<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
  },

  getItems: () => apiRequest<{ lost: LostReport[]; found: FoundReport[] }>('/api/items'),
  getItemDetail: (type: 'lost' | 'found', id: string) =>
    apiRequest<{ type: 'lost' | 'found'; item: LostReport | FoundReport }>(`/api/items/${type}/${id}`),

  reportLost: (formData: FormData) =>
    apiRequest<{ report: LostReport; matches: PotentialMatch[] }>('/api/reports/lost', {
      method: 'POST',
      body: formData,
    }),

  reportFound: (formData: FormData) =>
    apiRequest<{ report: FoundReport; matches: PotentialMatch[] }>('/api/reports/found', {
      method: 'POST',
      body: formData,
    }),

  markLostRecovered: (lostId: string, notes?: string) =>
    apiRequest<{ status: string; report: LostReport }>(`/api/reports/lost/${lostId}/recover`, {
      method: 'POST',
      body: JSON.stringify({ notes: notes || '' }),
    }),

  getMatches: () => apiRequest<{ matches: PotentialMatch[] }>('/api/matches'),

  claimFoundItem: (lostReportId: string, foundReportId: string) =>
    apiRequest<{ match: PotentialMatch; session: VerificationSessionPublic }>('/api/matches/claim', {
      method: 'POST',
      body: JSON.stringify({ lost_report_id: lostReportId, found_report_id: foundReportId }),
    }),

  initiateVerification: (matchId: string) =>
    apiRequest<{ session: VerificationSessionPublic }>(`/api/matches/${matchId}/verify`, {
      method: 'POST',
    }),

  submitVerificationAnswers: (
    sessionId: string,
    answers: Array<{ question_id: string; answer_text: string }>
  ) =>
    apiRequest<{ session: VerificationSessionPublic }>(`/api/verification/${sessionId}/submit`, {
      method: 'POST',
      body: JSON.stringify({ answers }),
    }),

  getNotifications: () => apiRequest<{ notifications: NotificationRecord[] }>('/api/notifications'),
  markNotificationRead: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/notifications/${id}/read`, { method: 'POST' }),
  markAllNotificationsRead: () =>
    apiRequest<{ ok: boolean }>('/api/notifications/read-all', { method: 'POST' }),

  getAgentLogs: () => apiRequest<{ logs: AgentExecutionLog[] }>('/api/agents/logs'),

  getAdminOverview: () =>
    apiRequest<{
      stats: PlatformStats;
      users: UserProfile[];
      lost_reports: LostReport[];
      found_reports: FoundReport[];
      matches: PotentialMatch[];
      sessions: Array<
        VerificationSessionPublic & {
          item_name: string;
          storage_location: string;
          owner_private_details: string;
        }
      >;
      recovery_records: RecoveryRecord[];
      logs: AgentExecutionLog[];
    }>('/api/admin/overview'),

  submitAdminDecision: (
    sessionId: string,
    decision: 'approve_recovery' | 'flag_dispute' | 'reject',
    notes: string
  ) =>
    apiRequest<{ status: string }>(`/api/admin/verification/${sessionId}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision, notes }),
    }),

  updateUserRole: (userId: string, role: 'student' | 'staff' | 'admin') =>
    apiRequest<{ user: UserProfile }>(`/api/admin/users/${userId}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    }),
};

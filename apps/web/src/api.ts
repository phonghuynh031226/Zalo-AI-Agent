export type BotAccount = {
  ownId: string;
  displayName: string;
  zaloName: string;
  avatar: string;
  phoneNumber: string;
};

export type DashboardSummary = {
  customers: number;
  notes: number;
  scheduledJobs: number;
  sentJobs: number;
  groupBindings: number;
  botContacts: number;
  groupJoinBreakerOpen: boolean;
  zaloActionBreakerOpen: boolean;
};

export type BotStatusResponse = {
  status: 'online' | 'offline' | 'connecting' | 'needs_login' | 'conflict' | string;
  account: BotAccount | null;
  summary: DashboardSummary | null;
  hasQr: boolean;
};

export type Friend = {
  uid: string;
  displayName: string;
  zaloName: string;
  avatar: string;
  phoneNumber: string;
  gender: number;
  status: string;
  authorized?: { customerId: string; customerName: string; role: string } | null;
  existingCustomer?: { customerId: string; customerName: string; role: string; status: string } | null;
};

export type ZaloGroup = {
  groupId: string;
  name: string;
  avatar: string;
  totalMember: number;
  adminIds: string[];
  creatorId: string;
  type: number;
};

export type GroupBinding = {
  id: string;
  customerId: string;
  customerName: string;
  groupId: string;
  name: string;
  number: number;
};

export type GroupMember = {
  uid: string;
  name: string;
  avatar: string;
};

export type NoteItem = {
  id: string;
  customerId: string;
  customerName: string;
  content: string;
  createdAt: number;
  reportedAt: number | null;
};

export type JobItem = {
  id: string;
  customerId: string;
  customerName: string;
  kind: string;
  content: string | null;
  runAt: number;
  status: string;
  createdAt: number;
};

export type GroupScheduleItem = {
  id: string;
  customerId: string;
  customerName: string;
  payload: {
    groupId: string;
    number: number;
    text: string;
    tagAll: boolean;
    weekly?: { weekday: number; hour: number; minute: number };
  };
  status: string;
  runAt: number;
  createdAt: number;
};

export type CustomerItem = {
  id: string;
  displayName: string;
  status: string;
  createdAt: number;
  ownersCount: number;
  owners?: Array<{ uid: string; role: string; status: string }>;
};

export class UnauthorizedError extends Error {
  constructor(message = 'Chưa đăng nhập hoặc phiên đã hết hạn') {
    super(message);
    this.name = 'UnauthorizedError';
  }
}

let onUnauthorizedHandler: (() => void) | null = null;
export function setOnUnauthorized(handler: (() => void) | null) {
  onUnauthorizedHandler = handler;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    credentials: 'same-origin',
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    if (!path.startsWith('/api/auth/')) {
      onUnauthorizedHandler?.();
    }
    throw new UnauthorizedError((data as { error?: string }).error || 'Phiên đăng nhập đã hết hạn');
  }
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Lỗi HTTP ${res.status}`);
  }
  return data as T;
}

export const api = {
  me: () => request<{ authenticated: boolean }>('/api/auth/me'),
  login: (password: string) =>
    request<{ ok: boolean }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  getStatus: () => request<BotStatusResponse>('/api/status'),
  resetBreakers: () => request<{ ok: boolean }>('/api/breakers/reset', { method: 'POST' }),
  getFriends: () => request<{ friends: Friend[] }>('/api/friends'),
  lookupPhone: (phone: string) =>
    request<{ status: 'found'; uid: string; displayName: string; zaloName: string; avatar: string } | { status: 'not_found' }>(
      '/api/friends/lookup',
      { method: 'POST', body: JSON.stringify({ phone }) },
    ),
  sendFriendRequest: (uid: string, message?: string) =>
    request<{ ok: boolean; status: string }>('/api/friends/request', {
      method: 'POST',
      body: JSON.stringify({ uid, message }),
    }),
  removeFriend: (uid: string) => request<{ ok: boolean }>(`/api/friends/${uid}`, { method: 'DELETE' }),
  revokeFriendAccess: (uid: string) => request<{ ok: boolean }>(`/api/friends/${uid}/revoke`, { method: 'POST' }),
  sendDirectMessage: (uid: string, text: string) =>
    request<{ status: string; remoteMessageId?: string; code?: string }>('/api/messages/send', {
      method: 'POST',
      body: JSON.stringify({ uid, text }),
    }),
  getGroups: () => request<{ groups: ZaloGroup[]; bindings: GroupBinding[] }>('/api/groups'),
  getGroupMembers: (groupId: string) =>
    request<{ status: 'ready'; totalMember: number; members: GroupMember[] } | { status: 'unavailable' }>(
      `/api/groups/${groupId}/members`,
    ),
  sendGroupMessage: (groupId: string, text: string, tagAll = false, mentions: Array<{ uid: string; name: string }> = []) =>
    request<{ status: string; remoteMessageId?: string; code?: string }>(`/api/groups/${groupId}/send`, {
      method: 'POST',
      body: JSON.stringify({ text, tagAll, mentions }),
    }),
  joinGroup: (link: string) =>
    request<{ ok: boolean; status: string }>('/api/groups/join', {
      method: 'POST',
      body: JSON.stringify({ link }),
    }),
  leaveGroup: (groupId: string) => request<{ ok: boolean }>(`/api/groups/${groupId}/leave`, { method: 'POST' }),
  getNotes: () => request<{ notes: NoteItem[] }>('/api/notes'),
  deleteNote: (id: string) => request<{ ok: boolean }>(`/api/notes/${id}`, { method: 'DELETE' }),
  toggleNoteDone: (id: string, done = true) =>
    request<{ ok: boolean }>(`/api/notes/${id}/done`, {
      method: 'POST',
      body: JSON.stringify({ done }),
    }),
  getGroupSchedules: () => request<{ schedules: GroupScheduleItem[] }>('/api/group-schedules'),
  cancelGroupSchedule: (id: string) =>
    request<{ ok: boolean }>(`/api/group-schedules/${id}/cancel`, { method: 'POST' }),
  getJobs: () => request<{ jobs: JobItem[] }>('/api/jobs'),
  cancelJob: (id: string) => request<{ ok: boolean }>(`/api/jobs/${id}/cancel`, { method: 'POST' }),
  getCustomers: () => request<{ customers: CustomerItem[] }>('/api/customers'),
  createCustomer: (customerId: string, displayName: string, uid: string, role: 'owner' | 'store_manager' = 'owner') =>
    request<{ ok: boolean }>('/api/customers', {
      method: 'POST',
      body: JSON.stringify({ customerId, displayName, uid, role }),
    }),
  assignGroup: (groupId: string, customerId: string, name: string) =>
    request<{ ok: boolean; number: number; customerName: string }>(`/api/groups/${groupId}/assign`, {
      method: 'POST',
      body: JSON.stringify({ customerId, name }),
    }),
  unassignGroup: (groupId: string) =>
    request<{ ok: boolean }>(`/api/groups/${groupId}/binding`, { method: 'DELETE' }),
};

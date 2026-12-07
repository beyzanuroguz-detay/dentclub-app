import { ROLE_PERMISSIONS } from '@dentclub/shared';
import { type Api, ApiError, type SessionUser } from './types';

const BASE = import.meta.env.VITE_API_URL ?? '/api';
const KEY = 'dentclub.token';

const store = {
  get: () => {
    try {
      return sessionStorage.getItem(KEY);
    } catch {
      return null;
    }
  },
  set: (t: string | null) => {
    try {
      if (t) sessionStorage.setItem(KEY, t);
      else sessionStorage.removeItem(KEY);
    } catch {
      /* depolama kapalıysa oturum bellekte kalır */
    }
  },
};

let token = store.get();

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(BASE + path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  });
  const body = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && token) {
      token = null;
      store.set(null);
    }
    const msg = typeof body?.message === 'string' ? body.message : 'Bir hata oluştu.';
    throw new ApiError(res.status, msg, body?.fields ?? [], body?.existing);
  }
  return body as T;
}

const json = (method: string, data: unknown): RequestInit => ({ method, body: JSON.stringify(data) });

export const httpApi: Api = {
  async login(email, password) {
    const r = await call<{ token: string; user: Omit<SessionUser, 'permissions'> }>('/auth/login', json('POST', { email, password }));
    token = r.token;
    store.set(r.token);
    return { ...r.user, permissions: ROLE_PERMISSIONS[r.user.role] };
  },
  async restore() {
    if (!token) return null;
    try {
      return await call<SessionUser>('/auth/me');
    } catch {
      return null;
    }
  },
  logout() {
    token = null;
    store.set(null);
  },
  meta: () => call('/meta'),
  today: () => call('/dashboard/today'),
  listDay: (date) => call(`/appointments?date=${encodeURIComponent(date)}`),
  createAppointment: (input) => call('/appointments', json('POST', input)),
  changeStatus: (id, status, cancelReason) => call(`/appointments/${id}/status`, json('PATCH', { status, cancelReason })),
  searchPatients: (q) => call(`/patients?q=${encodeURIComponent(q)}`),
  quickPatient: (input) => call('/patients/quick', json('POST', input)),
  reports: (period) => call(`/reports/summary?period=${period}`),
  listPatients: ({ q, page, pageSize = 20, filter }) =>
    call(`/patients/list?q=${encodeURIComponent(q)}&page=${page}&pageSize=${pageSize}&filter=${filter}`),
  getPatient: (id) => call(`/patients/${id}`),
  createPatient: (input) => call('/patients', json('POST', input)),
  updatePatient: (id, input) => call(`/patients/${id}`, json('PUT', input)),
  kvkkConsent: (id, input) => call(`/patients/${id}/kvkk`, json('POST', input)),
  kvkkSignature: (id) => call(`/patients/${id}/kvkk/signature`),
  institutions: () => call('/institutions'),
  users: () => call('/users'),
  anamnesis: (id) => call(`/patients/${id}/anamnesis`),
  anamnesisVersion: (id, v) => call(`/patients/${id}/anamnesis/${v}`),
  saveAnamnesis: (id, data) => call(`/patients/${id}/anamnesis`, json('POST', data)),
  overrideAlert: (id, reason) => call(`/patients/${id}/alerts/override`, json('POST', { reason })),
  createUser: (input) => call('/users', json('POST', input)),
  updateUser: (id, { password: _p, ...input }) => call(`/users/${id}`, json('PUT', input)),
  resetPassword: (id, password) => call(`/users/${id}/password`, json('POST', { password })),
  saveInstitution: (input, id) => call(id ? `/institutions/${id}` : '/institutions', json(id ? 'PUT' : 'POST', input)),
};

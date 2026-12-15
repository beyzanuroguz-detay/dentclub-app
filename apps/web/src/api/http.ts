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
const PKEY = 'dentclub.hasta';
let ptoken: string | null = (() => { try { return localStorage.getItem(PKEY); } catch { return null; } })();
const setPtoken = (t: string | null) => {
  ptoken = t;
  try { if (t) localStorage.setItem(PKEY, t); else localStorage.removeItem(PKEY); } catch { /* bellekte kalır */ }
};

/** Hasta portalı istekleri hasta token'ı ile gider; 401'de oturum kapanır. */
async function pcall<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(BASE + path, { ...init, headers: { 'Content-Type': 'application/json', ...(ptoken ? { Authorization: `Bearer ${ptoken}` } : {}) } });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401) setPtoken(null);
    throw new ApiError(res.status, typeof body?.message === 'string' ? body.message : 'Bir hata oluştu.', body?.fields ?? []);
  }
  return body as T;
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(BASE + path, {
    ...init,
    headers: {
      ...(init.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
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
  listRange: (from, to) => call(`/appointments?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
  createAppointment: (input) => call('/appointments', json('POST', input)),
  moveAppointment: (id, input) => call(`/appointments/${id}`, json('PATCH', input)),
  changeStatus: (id, status, cancelReason) => call(`/appointments/${id}/status`, json('PATCH', { status, cancelReason })),
  searchPatients: (q) => call(`/patients?q=${encodeURIComponent(q)}`),
  quickPatient: (input) => call('/patients/quick', json('POST', input)),
  reports: (period) => call(`/reports/summary?period=${period}`),
  reportDetail: (from, to) => call(`/reports/detail?from=${from}&to=${to}`),
  listPatients: ({ q, page, pageSize = 20, filter }) =>
    call(`/patients/list?q=${encodeURIComponent(q)}&page=${page}&pageSize=${pageSize}&filter=${filter}`),
  getPatient: (id) => call(`/patients/${id}`),
  createPatient: (input) => call('/patients', json('POST', input)),
  updatePatient: (id, input) => call(`/patients/${id}`, json('PUT', input)),
  kvkkConsent: (id, input) => call(`/patients/${id}/kvkk`, json('POST', input)),
  kvkkSignature: (id) => call(`/patients/${id}/kvkk/signature`),
  institutions: () => call('/institutions'),
  users: () => call('/users'),
  chart: (id) => call(`/patients/${id}/chart`),
  toothHistory: (id, tooth) => call(`/patients/${id}/teeth/${tooth}`),
  createExamination: (id, input) => call(`/patients/${id}/examinations`, json('POST', input)),
  examination: (id) => call(`/examinations/${id}`),
  addToothRecord: (id, input) => call(`/patients/${id}/tooth-records`, json('POST', input)),
  closeToothRecord: (id) => call(`/tooth-records/${id}/close`, { method: 'POST' }),
  images: (id, tooth) => call(`/patients/${id}/images${tooth ? `?tooth=${tooth}` : ''}`),
  async uploadImage(id, file, meta) {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('kind', meta.kind);
    fd.append('source', meta.source);
    fd.append('teeth', meta.teeth.join(','));
    fd.append('takenAt', meta.takenAt);
    if (meta.note) fd.append('note', meta.note);
    // Content-Type'ı tarayıcı (multipart sınırıyla) koyar
    return call(`/patients/${id}/images`, { method: 'POST', body: fd });
  },
  async imageBlob(id) {
    const res = await fetch(`${BASE}/images/${id}/file`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) throw new ApiError(res.status, 'Görüntü açılamadı.');
    return res.blob();
  },
  anamnesis: (id) => call(`/patients/${id}/anamnesis`),
  anamnesisVersion: (id, v) => call(`/patients/${id}/anamnesis/${v}`),
  saveAnamnesis: (id, data) => call(`/patients/${id}/anamnesis`, json('POST', data)),
  overrideAlert: (id, reason) => call(`/patients/${id}/alerts/override`, json('POST', { reason })),
  createUser: (input) => call('/users', json('POST', input)),
  updateUser: (id, { password: _p, ...input }) => call(`/users/${id}`, json('PUT', input)),
  resetPassword: (id, password) => call(`/users/${id}/password`, json('POST', { password })),
  priceList: (all) => call(`/price-items${all ? '?all=1' : ''}`),
  savePriceItem: (input, id) => call(id ? `/price-items/${id}` : '/price-items', json(id ? 'PUT' : 'POST', input)),
  patientPlans: (id) => call(`/patients/${id}/plans`),
  plans: (status) => call(`/plans${status ? `?status=${status}` : ''}`),
  campaignPlans: () => call('/plans/campaign'),
  plan: (id) => call(`/plans/${id}`),
  createPlan: (pid, input) => call(`/patients/${pid}/plans`, json('POST', input)),
  updatePlan: (id, input) => call(`/plans/${id}`, json('PUT', input)),
  offerPlan: (id) => call(`/plans/${id}/offer`, { method: 'POST' }),
  approvePlan: (id, optionId) => call(`/plans/${id}/approve`, json('POST', { optionId })),
  rejectPlan: (id, reason, note) => call(`/plans/${id}/reject`, json('POST', { reason, note })),
  consentTemplates: (all) => call(`/consent-templates${all ? '?all=1' : ''}`),
  saveConsentTemplate: (input, id) => call(id ? `/consent-templates/${id}` : '/consent-templates', json(id ? 'PUT' : 'POST', input)),
  consents: (pid) => call(`/patients/${pid}/consents`),
  consentStatus: (pid) => call(`/patients/${pid}/consent-status`),
  signConsent: (pid, input) => call(`/patients/${pid}/consents`, json('POST', input)),
  consentSignature: (id) => call(`/consents/${id}/signature`),
  sessions: (pid) => call(`/patients/${pid}/sessions`),
  createSession: (pid, input) => call(`/patients/${pid}/sessions`, json('POST', input)),
  approveSession: (id, satisfactionNote) => call(`/sessions/${id}/approve`, json('POST', { satisfactionNote })),
  progress: (pid) => call(`/patients/${pid}/progress`),
  delayedTreatments: () => call('/sessions/delayed'),
  saveInstitution: (input, id) => call(id ? `/institutions/${id}` : '/institutions', json(id ? 'PUT' : 'POST', input)),
  accessLogs: (q) => {
    const p = new URLSearchParams(Object.entries(q).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)]));
    return call(`/access-logs?${p}`);
  },
  messageTemplates: () => call('/message-templates'),
  saveMessageTemplate: (input, id) => call(id ? `/message-templates/${id}` : '/message-templates', json(id ? 'PUT' : 'POST', input)),
  channels: () => call('/settings/channels'),
  saveChannels: (input) => call('/settings/channels', json('PUT', input)),
  importRows: (kind, rows, dryRun) => call(`/import/${kind}`, json('POST', { rows, dryRun })),
  backupStatus: () => call('/backup'),
  backupNow: () => call('/backup', { method: 'POST' }),
  notifications: () => call('/notifications'),
  readNotifications: (ids) => call('/notifications/read', json('POST', { ids })),
  pushKey: () => call('/push/key'),
  pushSubscribe: (sub) => call('/push/subscribe', json('POST', sub)),
  stockOverview: () => call('/stock/overview'),
  stockItems: (all) => call(`/stock/items${all ? '?all=1' : ''}`),
  saveStockItem: (input, id) => call(id ? `/stock/items/${id}` : '/stock/items', json(id ? 'PATCH' : 'POST', input)),
  receiveStock: (id, input) => call(`/stock/items/${id}/receive`, json('POST', input)),
  adjustStock: (id, input) => call(`/stock/items/${id}/adjust`, json('POST', input)),
  toggleOrdered: (id) => call(`/stock/items/${id}/ordered`, { method: 'POST' }),
  stockOrders: () => call('/stock/orders'),
  stockMoves: (q) => call(`/stock/moves?${new URLSearchParams(Object.entries(q).filter(([, v]) => v) as [string, string][])}`),
  stockLots: () => call('/stock/lots'),
  devices: () => call('/devices'),
  saveDevice: (input, id) => call(id ? `/devices/${id}` : '/devices', json(id ? 'PATCH' : 'POST', input)),
  addDeviceEvent: (id, input) => call(`/devices/${id}/events`, json('POST', input)),
  autoclaveCycles: (q) => call(`/autoclave?${new URLSearchParams(Object.entries(q).filter(([, v]) => v) as [string, string][])}`),
  async addAutoclaveCycle(input, receipt) {
    const fd = new FormData();
    for (const [k, v] of Object.entries(input)) if (v != null && v !== '') fd.append(k, String(v));
    if (receipt) fd.append('receipt', receipt);
    return call('/autoclave', { method: 'POST', body: fd });
  },
  async receiptBlob(id) {
    const res = await fetch(`${BASE}/autoclave/${id}/receipt`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) throw new ApiError(res.status, 'Fiş açılamadı.');
    return res.blob();
  },
  labs: (all) => call(`/labs${all ? '?all=1' : ''}`),
  saveLab: (input, id) => call(id ? `/labs/${id}` : '/labs', json(id ? 'PATCH' : 'POST', input)),
  labOrders: (q) => call(`/lab/orders?${new URLSearchParams(Object.entries(q).filter(([, v]) => v) as [string, string][])}`),
  labOrder: (id) => call(`/lab/orders/${id}`),
  labAlerts: () => call('/lab/alerts'),
  account: (pid) => call(`/patients/${pid}/account`),
  addPayment: (pid, input) => call(`/patients/${pid}/payments`, json('POST', input)),
  allocatePayment: (id, allocations) => call(`/payments/${id}/allocations`, json('POST', { allocations })),
  cancelPayment: (id, reason) => call(`/payments/${id}/cancel`, json('POST', { reason })),
  savePaymentPlan: (planId, input) => call(`/plans/${planId}/payment-plan`, json('PUT', input)),
  paymentOverview: (day) => call(`/payments/overview${day ? `?day=${day}` : ''}`),
  closeCashDay: (input) => call('/cash/close', json('POST', input)),
  earnings: (month) => call(`/earnings?month=${month}`),
  lockEarnings: (month) => call(`/earnings/${month}/lock`, json('POST', {})),
  remindInstallment: (id) => call(`/installments/${id}/remind`, json('POST', {})),
  recall: () => call('/recall'),
  sendRecall: (kind, patientIds) => call('/recall/send', json('POST', { kind, patientIds })),
  publicReminder: (token) => call(`/public/reminders/${encodeURIComponent(token)}`),
  answerReminder: (token, reply) => call(`/public/reminders/${encodeURIComponent(token)}`, json('POST', { reply })),
  createLabOrder: (input) => call('/lab/orders', json('POST', input)),
  updateLabOrder: (id, input) => call(`/lab/orders/${id}`, json('PATCH', input)),
  setLabStatus: (id, input) => call(`/lab/orders/${id}/status`, json('POST', input)),
  rxTemplates: (all) => call(`/rx/templates${all ? '?all=1' : ''}`),
  saveRxTemplate: (input, id) => call(id ? `/rx/templates/${id}` : '/rx/templates', json(id ? 'PATCH' : 'POST', input)),
  prescriptions: (pid) => call(`/patients/${pid}/prescriptions`),
  createPrescription: (pid, input) => call(`/patients/${pid}/prescriptions`, json('POST', input)),
  sendPrescriptionSms: (id) => call(`/prescriptions/${id}/sms`, json('POST', {})),
  portalRequestCode: (phone) => pcall('/portal/auth/code', json('POST', { phone })),
  async portalVerify(phone, code, patientId) {
    const r = await pcall<{ token?: string; choices?: { id: string; name: string }[] }>('/portal/auth/verify', json('POST', { phone, code, patientId }));
    if (r.token) setPtoken(r.token);
    return { choices: r.choices };
  },
  portalSignedIn: () => !!ptoken,
  portalLogout: () => setPtoken(null),
  portalHome: () => pcall('/portal/me'),
  portalReply: (id, reply) => pcall(`/portal/appointments/${id}/reply`, json('POST', { reply })),
  portalRequest: (input) => pcall('/portal/requests', json('POST', input)),
  publicRequest: (input) => pcall('/public/appointment-requests', json('POST', input)),
  portalPlans: () => pcall('/portal/plans'),
  portalAnamnesis: () => pcall('/portal/anamnesis'),
  portalSaveAnamnesis: (d) => pcall('/portal/anamnesis', json('PUT', d)),
  portalConsents: () => pcall('/portal/consents'),
  portalSignConsent: (input) => pcall('/portal/consents', json('POST', input)),
  portalAftercare: () => pcall('/portal/aftercare'),
  appointmentRequests: (status) => call(`/appointment-requests${status ? `?status=${status}` : ''}`),
  closeAppointmentRequest: (id, status) => call(`/appointment-requests/${id}/close`, json('POST', { status })),
  perioExams: (id) => call(`/patients/${id}/perio`),
  createPerioExam: (id, input) => call(`/patients/${id}/perio`, json('POST', input)),
  loyalty: (id) => call(`/patients/${id}/loyalty`),
  addLoyaltyMove: (id, input) => call(`/patients/${id}/loyalty/moves`, json('POST', input)),
  addLoyaltyOffer: (id, input) => call(`/patients/${id}/loyalty/offers`, json('POST', input)),
  closeLoyaltyOffer: (id, status) => call(`/loyalty-offers/${id}/close`, json('POST', { status })),
};

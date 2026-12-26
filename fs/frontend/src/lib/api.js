import axios from 'axios';

// Same-origin HttpOnly JWT cookie client per TECHNICAL_BLUEPRINT.md Contract 4
export const apiClient = axios.create({
  baseURL: '/api/v1',
  withCredentials: true,
  timeout: 8000,
  headers: {
    'Content-Type': 'application/json',
  },
});

export function normalizePhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  return digits;
}

export function extractApiError(error, fallback = 'Terjadi gangguan saat menghubungi server.') {
  if (error?.response?.data?.error?.message) {
    return error.response.data.error.message;
  }
  // Axios describes transport failures in English. Only our own errors carry text meant for users.
  if (axios.isAxiosError(error)) {
    return error.response ? fallback : 'Tidak bisa terhubung. Periksa koneksi internetmu dan coba lagi.';
  }
  return error?.message || fallback;
}

// Signing in and the session check answer 401 by design. Anywhere else it means the session has ended.
export function onSessionExpired(callback) {
  const id = apiClient.interceptors.response.use(undefined, (error) => {
    if (error.response?.status === 401 && !error.config?.url?.startsWith('/auth/')) callback();
    return Promise.reject(error);
  });
  return () => apiClient.interceptors.response.eject(id);
}

// Public & Health
export const api = {
  getHealth: () => apiClient.get('/health'),
  getPackages: (signal) => apiClient.get('/packages', { signal }),

  // Auth
  googleConfig: (signal) => apiClient.get('/auth/google/config', { signal }),
  googleLogin: (credential, signal) => apiClient.post('/auth/google', { credential }, { signal }),
  googleStatus: (signal) => apiClient.get('/auth/google/status', { signal }),
  googleOtp: (phone, signal) =>
    apiClient.post('/auth/google/otp', phone ? { phone: normalizePhone(phone) } : {}, { signal }),
  googleVerify: (otp_code, signal) => apiClient.post('/auth/google/verify', { otp_code }, { signal }),
  requestOtp: (payload) =>
    apiClient.post('/auth/otp/request', { ...payload, phone: normalizePhone(payload.phone) }),
  register: (payload) =>
    apiClient.post('/auth/register', { ...payload, phone: normalizePhone(payload.phone) }),
  resetPassword: (payload) =>
    apiClient.post('/auth/reset-password', { ...payload, phone: normalizePhone(payload.phone) }),
  login: (payload) =>
    apiClient.post('/auth/login', { ...payload, phone: normalizePhone(payload.phone) }),
  logout: () => apiClient.post('/auth/logout'),
  getMe: () => apiClient.get('/auth/me'),

  // Student Portal
  getStudentDashboard: () => apiClient.get('/student/dashboard'),
  createStudentSubscription: (payload) => apiClient.post('/student/subscriptions', payload),
  getStudentCheckout: (id, signal) => apiClient.get(`/student/subscriptions/${id}/checkout`, { signal }),
  updateStudentCheckout: (id, payload) => apiClient.patch(`/student/subscriptions/${id}/checkout`, payload),
  uploadPaymentProof: (id, blob, contentType, signal) =>
    apiClient.put(`/student/subscriptions/${id}/proof`, blob, {
      timeout: 25000,
      signal,
      headers: { 'Content-Type': contentType },
      transformRequest: [(data) => data],
    }),
  cancelStudentSubscription: (id) => apiClient.delete(`/student/subscriptions/${id}`),
  createStudentSkip: (payload) => apiClient.post('/student/skips', payload),
  cancelStudentSkip: (deliveryId) => apiClient.delete(`/student/skips/${deliveryId}`),
  updateStudentProfile: (payload) => apiClient.patch('/student/profile', payload),

  // Admin HITL
  getHitlQueue: () => apiClient.get('/admin/hitl'),
  approveHitlDraft: (id, payload) => apiClient.post(`/admin/hitl/${id}/approve`, payload),
  rejectHitlDraft: (id) => apiClient.post(`/admin/hitl/${id}/reject`),
  resumeHitlBot: (id, payload) => apiClient.post(`/admin/hitl/${id}/resume-bot`, payload),
  linkHitlCustomer: (id, payload) =>
    apiClient.post(`/admin/hitl/${id}/link-customer`, {
      ...payload,
      phone: payload.phone ? normalizePhone(payload.phone) : undefined,
    }),

  // Admin Manifest, Subscriptions, Customers & Audit Log
  getManifest: (date) => apiClient.get('/admin/manifest', { params: { date } }),
  updateDeliveryStatus: (id, payload) => apiClient.patch(`/admin/deliveries/${id}`, payload),
  finalizeSession: (payload) => apiClient.post('/admin/deliveries/finalize-session', payload),
  getSubscriptions: () => apiClient.get('/admin/subscriptions'),
  approveSubscription: (id) => apiClient.post(`/admin/subscriptions/${id}/approve`),
  rejectSubscription: (id, decision) => apiClient.post(`/admin/subscriptions/${id}/reject`, decision),
  getCustomers: () => apiClient.get('/admin/customers'),
  createCustomer: (payload) =>
    apiClient.post('/admin/customers', { ...payload, phone: normalizePhone(payload.phone) }),
  updateCustomer: (id, payload) => apiClient.patch(`/admin/customers/${id}`, payload),
  getAuditLogs: (limit = 50) => apiClient.get('/admin/audit-logs', { params: { limit } }),

  // Admin Menu Catalog & Weekly Schedule
  getAdminMenus: (includeInactive = false) =>
    apiClient.get('/admin/menus', { params: includeInactive ? { include_inactive: 'true' } : {} }),
  createAdminMenu: (payload) => apiClient.post('/admin/menus', payload),
  updateAdminMenu: (id, payload) => apiClient.patch(`/admin/menus/${id}`, payload),
  uploadMenuPhoto: (id, blob, contentType, signal) =>
    apiClient.put(`/admin/menus/${id}/photo`, blob, {
      timeout: 25000,
      signal,
      headers: { 'Content-Type': contentType },
      transformRequest: [(data) => data],
    }),
  deleteMenuPhoto: (id) => apiClient.delete(`/admin/menus/${id}/photo`),
  getMenuSchedule: (from, to) => apiClient.get('/admin/menu-schedule', { params: { from, to } }),
  putMenuSchedule: (payload) => apiClient.put('/admin/menu-schedule', payload),
  copyMenuWeek: (payload) => apiClient.post('/admin/menu-schedule/copy-week', payload),

  // Admin WA & Config
  getConfig: () => apiClient.get('/admin/config'),
  previewFaq: (payload) => apiClient.post('/admin/config/faq-preview', payload, { timeout: 40000 }),
  updateConfig: (payload) => apiClient.put('/admin/config', payload),
  requestWaPairCode: (phoneNumber) =>
    apiClient.post('/admin/wa/pair-code', { phone_number: normalizePhone(phoneNumber) }),
  getWaQr: () => apiClient.get('/admin/wa/qr'),
  getWaStatus: () => apiClient.get('/admin/wa/status'),
  logoutWa: () => apiClient.post('/admin/wa/logout'),

  // Admin DS Analytics
  getDemandForecast: (params = {}) => apiClient.get('/admin/analytics/forecast', { params }),
  getForecastEditions: () => apiClient.get('/admin/analytics/forecast/editions'),
  getForecastJob: () => apiClient.get('/admin/analytics/forecast/jobs/latest'),
  getForecastEvaluation: (id) => apiClient.get(`/admin/analytics/forecast/editions/${id}/evaluation`),
  triggerForecast: (payload) => apiClient.post('/admin/analytics/forecast/jobs', payload),
  getSkipMetrics: (params = {}) => apiClient.get('/admin/analytics/skips', { params }),
};

// Realtime SSE subscription with bounded exponential backoff reconnect + 5s polling fallback
export function subscribeAdminStream({ onEvent, onStatus, onPollFallback }) {
  let source = null;
  let pollTimer = null;
  let reconnectTimer = null;
  let retryCount = 0;
  let closed = false;

  const RETRY_DELAYS = [2000, 4000, 8000];

  const stopPolling = () => {
    if (pollTimer) {
      window.clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  const startPolling = () => {
    if (pollTimer || closed) return;
    onStatus?.('polling');
    pollTimer = window.setInterval(() => {
      onPollFallback?.();
    }, 5000);
  };

  const connect = () => {
    if (closed) return;
    if (typeof window === 'undefined' || typeof window.EventSource === 'undefined') {
      startPolling();
      return;
    }
    try {
      source = new window.EventSource('/api/v1/admin/stream', { withCredentials: true });
      source.onopen = () => {
        // Events are not replayed, so anything published while disconnected must be fetched.
        if (retryCount > 0) onPollFallback?.();
        retryCount = 0;
        stopPolling();
        onStatus?.('connected');
      };
      ['hitl.updated', 'manifest.updated', 'wa.status'].forEach((type) => {
        source.addEventListener(type, (event) => {
          try {
            onEvent?.(type, JSON.parse(event.data));
          } catch {
            onEvent?.(type, {});
          }
        });
      });
      source.onerror = () => {
        source?.close();
        source = null;
        startPolling();
        if (!closed) {
          const delay = RETRY_DELAYS[Math.min(retryCount, RETRY_DELAYS.length - 1)];
          retryCount += 1;
          reconnectTimer = window.setTimeout(connect, delay);
        }
      };
    } catch {
      startPolling();
    }
  };

  connect();

  return () => {
    closed = true;
    source?.close();
    stopPolling();
    if (reconnectTimer) window.clearTimeout(reconnectTimer);
  };
}

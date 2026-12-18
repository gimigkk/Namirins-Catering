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
  if (error?.message) return error.message;
  return fallback;
}

// Public & Health
export const api = {
  getHealth: () => apiClient.get('/health'),
  getPackages: () => apiClient.get('/packages'),

  // Auth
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
  createStudentSkip: (payload) => apiClient.post('/student/skips', payload),
  cancelStudentSkip: (deliveryId) => apiClient.delete(`/student/skips/${deliveryId}`),
  updateStudentProfile: (payload) => apiClient.patch('/student/profile', payload),

  // Admin HITL
  getHitlQueue: () => apiClient.get('/admin/hitl'),
  approveHitlDraft: (id, payload) => apiClient.post(`/admin/hitl/${id}/approve`, payload),
  rejectHitlDraft: (id) => apiClient.post(`/admin/hitl/${id}/reject`),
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
  rejectSubscription: (id) => apiClient.post(`/admin/subscriptions/${id}/reject`),
  getCustomers: () => apiClient.get('/admin/customers'),
  createCustomer: (payload) =>
    apiClient.post('/admin/customers', { ...payload, phone: normalizePhone(payload.phone) }),
  updateCustomer: (id, payload) => apiClient.patch(`/admin/customers/${id}`, payload),
  getAuditLogs: (limit = 50) => apiClient.get('/admin/audit-logs', { params: { limit } }),

  // Admin WA & Config
  getConfig: () => apiClient.get('/admin/config'),
  updateConfig: (payload) => apiClient.put('/admin/config', payload),
  requestWaPairCode: (phoneNumber) =>
    apiClient.post('/admin/wa/pair-code', { phone_number: normalizePhone(phoneNumber) }),
  getWaQr: () => apiClient.get('/admin/wa/qr'),
  getWaStatus: () => apiClient.get('/admin/wa/status'),

  // Admin DS Analytics
  getDemandForecast: (days = 7) => apiClient.get('/admin/analytics/forecast', { params: { days } }),
  getSkipMetrics: () => apiClient.get('/admin/analytics/skips'),
};

// Realtime SSE subscription with 5s polling fallback per TECHNICAL_BLUEPRINT.md Contract 4
export function subscribeAdminStream({ onEvent, onStatus, onPollFallback }) {
  let source = null;
  let pollTimer = null;
  let closed = false;

  const startPolling = () => {
    if (pollTimer || closed) return;
    onStatus?.('polling');
    pollTimer = window.setInterval(() => {
      onPollFallback?.();
    }, 5000);
  };

  if (typeof window !== 'undefined' && typeof window.EventSource !== 'undefined') {
    try {
      source = new window.EventSource('/api/v1/admin/stream', { withCredentials: true });
      source.onopen = () => onStatus?.('connected');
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
      };
    } catch {
      startPolling();
    }
  } else {
    startPolling();
  }

  return () => {
    closed = true;
    source?.close();
    if (pollTimer) window.clearInterval(pollTimer);
  };
}

import { todayWibIso } from '../lib/wib.js';
import { mockAdminData, mockDrafts } from './mockAdminData.js';

export const MOCK_MODE = import.meta.env.DEV && import.meta.env.MODE === 'mock';

const localModules = import.meta.glob('./excelSource.local.json', { eager: true });
const excel = MOCK_MODE ? mockAdminData : localModules['./excelSource.local.json']?.default || null;

export const CANONICAL_ALLERGENS = [
  'udang',
  'telur',
  'kacang',
  'susu',
  'ikan',
  'cumi',
  'kepiting',
  'seafood',
  'gluten',
  'kedelai',
];

export const INITIAL_PREVIEW_DATE = excel?.today_iso || '2026-12-19';

export const INITIAL_TODAY_STATS = excel?.today_stats || {
  morning: 0,
  afternoon: 0,
  skipsApproved: 0,
};

export const INITIAL_PACKAGES = excel?.packages || [];

export const INITIAL_CUSTOMERS = excel?.customers || [];

export const INITIAL_WEEKLY_LOAD = excel?.weekly_load || [];

export const INITIAL_ANALYTICS_OVERVIEW = MOCK_MODE ? mockAdminData.analytics_overview : null;

export const INITIAL_HITL_DRAFTS = MOCK_MODE ? mockDrafts : [];

export const INITIAL_MANIFEST_DELIVERIES = excel?.deliveries || [];

export const INITIAL_PENDING_SUBS = [];

export const INITIAL_CONFIG = {
  bot_mode_override: 'PASSIVE',
  bot_schedule: MOCK_MODE ? mockAdminData.schedule : [],
  today_menu: {
    morning: '',
    afternoon: '',
  },
  sop_faq:
    'Batas waktu skip: Makan Pagi sebelum 00:00 WIB (H-1), Makan Sore sebelum 12:00 WIB.',
  wa_status: {
    status: 'STOPPED',
    me_phone: null,
  },
};

export const INITIAL_AUDIT_LOGS = [];

const firstCustomer =
  INITIAL_CUSTOMERS.find((c) => c.remaining_quota > 0) || INITIAL_CUSTOMERS[0] || null;

// Keep mock meals actionable as the fixture ages. Whole weeks preserve kitchen weekdays.
const weekMs = 7 * 86400000;
const mockOffset = MOCK_MODE
  ? Math.ceil((Date.parse(todayWibIso()) - Date.parse(INITIAL_PREVIEW_DATE)) / weekMs) * weekMs
  : 0;
const studentDate = iso => mockOffset ? new Date(Date.parse(iso) + mockOffset).toISOString().slice(0, 10) : iso;

export const INITIAL_STUDENT_DASHBOARD = {
  profile: firstCustomer
    ? {
        id: firstCustomer.id,
        full_name: firstCustomer.full_name,
        phone: firstCustomer.phone || '',
        dorm_cluster: firstCustomer.dorm_cluster,
        room_detail: firstCustomer.room_detail,
        dietary_notes: firstCustomer.dietary_notes || '',
        allergens: firstCustomer.allergens || [],
      }
    : {
        id: '',
        full_name: 'Pelanggan',
        phone: '',
        dorm_cluster: 'A1',
        room_detail: '',
        dietary_notes: '',
        allergens: [],
      },
  subscription: firstCustomer
    ? {
        id: `sub-${firstCustomer.id}`,
        package_name: firstCustomer.package_name,
        status: 'ACTIVE',
        total_meals: INITIAL_PACKAGES.find((p) => p.name === firstCustomer.package_name)?.meals_included
          ?? firstCustomer.remaining_quota,
        start_date: studentDate(INITIAL_PREVIEW_DATE),
      }
    : null,
  deliveries: firstCustomer
    ? INITIAL_MANIFEST_DELIVERIES.filter(
        (d) => d.customer_id === firstCustomer.id && d.delivery_date >= INITIAL_PREVIEW_DATE,
      ).map(d => ({ ...d, delivery_date: studentDate(d.delivery_date) }))
    : [],
};

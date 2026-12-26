import { todayWibIso } from '../lib/wib.js';
import { DEFAULT_SKIP_CUTOFFS } from '../student/skip-cutoff.mjs';
import { mockAdminData, mockDrafts, mockHeldDrafts } from './mockAdminData.js';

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

export const INITIAL_HELD_DRAFTS = MOCK_MODE ? mockHeldDrafts : [];

export const INITIAL_MANIFEST_DELIVERIES = excel?.deliveries || [];

export const INITIAL_PENDING_SUBS = [];

export const INITIAL_MENU_ITEMS = MOCK_MODE ? mockAdminData.menu_items : [];

export const INITIAL_MENU_SCHEDULE = MOCK_MODE ? mockAdminData.menu_schedule : [];

export const INITIAL_CONFIG = {
  bot_faqs: MOCK_MODE ? { revision: 0, items: [
    {
      title: 'Penggantian lauk', enabled: true,
      question: 'Apakah ada lauk pengganti untuk alergi atau kalau kurang suka? Kapan konfirmasinya?',
      answer: 'Untuk katering harian, pilihan lauk pengganti mengikuti menu hari itu, baik karena alergi maupun kurang suka. Bisa konfirmasi H-1 (sehari sebelumnya).',
    },
    {
      title: 'Jam pengiriman', enabled: true,
      question: 'Jam berapa pengiriman makan pagi dan sore?',
      answer: 'Pengiriman makan pagi pukul 06.00-07.00 WIB, dan makan sore pukul 17.00-18.00 WIB.',
    },
    {
      title: 'Pengambilan di asrama', enabled: true,
      question: 'Apakah bisa antar ke asrama IPB dan di mana ambilnya?',
      answer: 'Bisa, kami sudah memiliki loker pengantaran di asrama IPB.',
    },
    {
      title: 'Ongkir luar asrama', enabled: true,
      question: 'Apakah pengantaran ke kos atau luar IPB dikenakan ongkir?',
      answer: 'Ya, lokasi di luar asrama IPB dikenakan ongkir sesuai jarak dan jumlah pesanan. Hubungi admin untuk cek tarif.',
    },
    {
      title: 'Perubahan menu mingguan', enabled: true,
      question: 'Apakah menu makanan berubah setiap hari?',
      answer: 'Menu berbeda setiap hari dan diinformasikan setiap minggu.',
    },
  ] } : null,
  bot_mode_override: 'PASSIVE',
  bot_schedule: MOCK_MODE ? mockAdminData.schedule : [],
  skip_cutoffs: { ...DEFAULT_SKIP_CUTOFFS },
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
      ).map((d, idx) => {
        const mappedDate = studentDate(d.delivery_date);
        const menuItem = INITIAL_MENU_ITEMS.length
          ? INITIAL_MENU_ITEMS[(idx + (d.session === 'afternoon' ? 2 : 0)) % INITIAL_MENU_ITEMS.length]
          : null;
        return { ...d, delivery_date: mappedDate, menu_item: menuItem };
      })
    : [],
  menu_options: INITIAL_MENU_ITEMS.map((item) => ({
    id: item.code || item.id,
    menu_id: item.id,
    title: item.name,
    category: item.category,
    meta: item.description,
    slotId: item.default_photo_slot,
    photo_url: item.photo_url,
    has_photo: item.has_photo,
    allergens: item.allergens,
  })),
  skip_cutoffs: { ...DEFAULT_SKIP_CUTOFFS },
};

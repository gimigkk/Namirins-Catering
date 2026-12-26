import { expandedSlots } from '../lib/hitlActions.js';
// Fictional data for the local mock preview.
export const mockDate = '2026-12-19';
const names = ['Alya Putri', 'Raka Pratama', 'Nadia Sari', 'Dimas Saputra', 'Intan Maharani', 'Fajar Wijaya'];
const clusters = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const dateAt = (offset) => new Date(Date.UTC(2026, 11, 19 + offset)).toISOString().slice(0, 10);

const packages = [{ id: 'pkg-1', sessions_allowed: ['morning', 'afternoon'], delivery_days: [1, 2, 3, 4, 5, 6, 7], name: 'Paket Reguler', meals_included: 20, price_idr: 300000 }];

const mockMenuItems = [
  { id: 'mi-1', code: 'menu-katsu-mentai', name: 'Chicken Katsu Saus Mentai', category: 'Bento', description: '1 Porsi Bento, Selada & Timun Segar, Saus Sachet', allergens: [], default_photo_slot: 'hero-1', has_photo: false, photo_url: null, is_active: true },
  { id: 'mi-2', code: 'menu-ayam-kecap-mie', name: 'Rice Bowl Ayam Kecap & Mie Pokcoy', category: 'Rice Bowl', description: '1 Porsi Bowl Hangat, Ayam Glaze, Mie & Sayur Pokcoy', allergens: [], default_photo_slot: 'hero-2', has_photo: false, photo_url: null, is_active: true },
  { id: 'mi-3', code: 'menu-teriyaki-bowl', name: 'Rice Bowl Ayam Teriyaki Mix Sayur', category: 'Rice Bowl', description: 'Jagung, Wortel & Bakso, Taburan Bawang Goreng Renyah', allergens: [], default_photo_slot: 'hero-3', has_photo: false, photo_url: null, is_active: true },
  { id: 'mi-4', code: 'menu-bento-asam-manis', name: 'Bento Ayam Saus Asam Manis & Buncis', category: 'Bento', description: 'Nasi Bawang Goreng, Ayam Crispy, Saus Terpisah', allergens: [], default_photo_slot: 'hero-4', has_photo: false, photo_url: null, is_active: true },
  { id: 'mi-5', code: 'menu-ceker-mayo', name: 'Bento Ceker Kecap & Salad Mayo', category: 'Bento', description: 'Ceker Empuk Bumbu Kecap, Selada & Salad Wortel Mayo', allergens: ['telur'], default_photo_slot: 'menu-5', has_photo: false, photo_url: null, is_active: true },
  { id: 'mi-6', code: 'menu-kuah-tahu', name: 'Nasi Kuah Kari & Tahu Goreng Tepung', category: 'Bento & Bowl', description: 'Kuah Dikemas Terpisah Anti Tumpah, Tahu Goreng Crispy', allergens: ['kedelai'], default_photo_slot: 'menu-6', has_photo: false, photo_url: null, is_active: true },
];

const mockMenuSchedule = Array.from({ length: 21 }, (_, idx) => {
  const menuDate = dateAt(idx - 7);
  return [
    { menu_date: menuDate, session: 'morning', menu_item_id: mockMenuItems[idx % mockMenuItems.length].id, menu_item: mockMenuItems[idx % mockMenuItems.length] },
    { menu_date: menuDate, session: 'afternoon', menu_item_id: mockMenuItems[(idx + 2) % mockMenuItems.length].id, menu_item: mockMenuItems[(idx + 2) % mockMenuItems.length] },
  ];
}).flat();
const customers = names.map((name, i) => ({
  id: 'cust-' + i, full_name: name, phone: '62000000000' + i,
  dorm_cluster: clusters[i], room_detail: clusters[i] + ' / ' + (101 + i),
  package_name: 'Paket Reguler', remaining_quota: 12 - i,
  allergens: i === 2 ? ['udang'] : [], dietary_notes: '',
}));
const deliveries = customers.flatMap((c, i) => ['morning', 'afternoon'].map(session => ({
  ...c, id: 'delivery-' + i + session, customer_id: c.id,
  delivery_date: mockDate, session, status: i === 4 && session === 'morning' ? 'SKIPPED' : 'SCHEDULED',
})));
for (const [i, customer] of customers.entries()) {
  let count = deliveries.filter(d => d.customer_id === customer.id && d.status === 'SCHEDULED').length;
  for (let offset = 2; count < customer.remaining_quota; offset++) {
    for (const session of ['morning', 'afternoon']) {
      if (count === customer.remaining_quota) break;
      deliveries.push({ ...customer, customer_id: customer.id, id: 'future-' + i + '-' + count++,
        delivery_date: dateAt(offset), session, status: 'SCHEDULED' });
    }
  }
}
// A reversible skip with a scheduled replacement at the end of Alya's plan.
deliveries.find(row => row.customer_id === customers[0].id &&
  row.delivery_date === dateAt(4) && row.session === 'morning').status = 'SKIPPED';
deliveries.push({ ...customers[0], customer_id: customers[0].id, id: 'alya-replacement',
  delivery_date: dateAt(7), session: 'morning', status: 'SCHEDULED' });

const drafts = [
  {
    id: 'draft-0',
    customer_id: customers[0].id,
    chat_key: customers[0].phone,
    ai_action: 'APPLY_SKIP',
    group: 'decision',
    status: 'DRAFT_PENDING',
    owner_takeover: false,
    approved_actions: [],
    version: 1,
    last_turn_id: 4,
    action_title: 'Skip makan sore',
    summary_line: 'Senin, 21 Desember, 1 porsi',
    title: 'Skip makan sore',
    subtitle: 'Minta skip Senin sore dan tambah catatan tanpa bawang serta alergi telur.',
    received_time: '09:16',
    date_label: '19 Des 2026',
    tags: [],
    package_id: 'pkg-1',
    dietary_notes: 'Tolong tanpa bawang. Tambahkan telur ke daftar alergi saya juga.',
    allergens: ['telur'],
    target_slots: [{ date: dateAt(2), session: 'afternoon' }],
    messages: [
      { id: 1, sender_role: 'user', body: 'Pagi, Kak.', time: '09:12' },
      { id: 2, sender_role: 'bot', body: 'Pagi, kakk! Ada yang bisa dibantu?', time: '09:13' },
      { id: 3, sender_role: 'user', body: 'Senin sore saya izin skip makan ya, Kak.', time: '09:15' },
      { id: 4, sender_role: 'user', body: 'Tolong tanpa bawang. Tambahkan telur ke daftar alergi saya juga.', time: '09:16' },
    ],
  },
  {
    id: 'draft-2',
    customer_id: customers[2].id,
    chat_key: customers[2].phone,
    ai_action: 'ESCALATE_OWNER',
    group: 'urgent',
    status: 'DRAFT_PENDING',
    owner_takeover: true,
    approved_actions: [],
    version: 1,
    last_turn_id: 4,
    action_title: 'Laporan pelanggan',
    summary_line: 'Dugaan alergen udang',
    title: 'Dugaan alergen pada makanan',
    subtitle: 'Nadia melaporkan ada udang dalam makanannya. Periksa pesanan dan hubungi Nadia.',
    received_time: '09:16',
    date_label: '19 Des 2026',
    tags: [],
    package_id: 'pkg-1',
    dietary_notes: 'Saya alergi udang. Tolong pisahkan wadah saya.',
    allergens: ['udang'],
    target_slots: [],
    messages: [
      { id: 1, sender_role: 'user', body: 'Pagi, Kak.', time: '09:12' },
      { id: 2, sender_role: 'admin', body: 'Pagi! Ada yang bisa dibantu?', time: '09:13' },
      { id: 3, sender_role: 'user', body: 'Ada udang di makanan pagi ini, Kak. Saya alergi udang. Tolong pisahkan wadah saya. Bisa diganti porsinya?', time: '09:15' },
      { id: 4, sender_role: 'user', body: 'Senin pagi saya juga mau skip, ada kelas di luar kampus.', time: '09:16' },
    ],
  },
  {
    id: 'draft-3',
    customer_id: customers[3].id,
    chat_key: customers[3].phone,
    ai_action: 'APPLY_SKIP',
    group: 'decision',
    status: 'DRAFT_PENDING',
    owner_takeover: false,
    approved_actions: [],
    version: 1,
    last_turn_id: 3,
    action_title: 'Skip makan sore',
    summary_line: 'Senin, 21 Desember, 1 porsi',
    title: 'Skip makan sore',
    subtitle: 'Dimas izin skip karena ada praktikum sampai malam.',
    received_time: '09:05',
    date_label: '19 Des 2026',
    tags: [],
    package_id: 'pkg-1',
    dietary_notes: null,
    allergens: [],
    target_slots: [{ date: dateAt(2), session: 'afternoon' }],
    messages: [
      { id: 1, sender_role: 'user', body: 'Min, buat Senin sore besok aku skip ya.', time: '09:04' },
      { id: 2, sender_role: 'bot', body: '[_chat ini dialihkan ke admin, mohon ditunggu_]', time: '09:04' },
      { id: 3, sender_role: 'user', body: 'Ada praktikum sampai malam di lab, makasih kak.', time: '09:05' },
    ],
  },
  {
    id: 'draft-unreg',
    customer_id: null,
    chat_key: '6281298765432',
    ai_action: 'DEGRADED_MANUAL',
    group: 'followup',
    status: 'PROCESSING_DEGRADED',
    owner_takeover: false,
    approved_actions: [],
    version: 1,
    last_turn_id: 2,
    action_title: 'Tanya paket & ongkir',
    summary_line: 'Nomor belum terdaftar',
    title: 'Nomor belum terdaftar',
    subtitle: 'Calon pelanggan menanyakan ongkir ke kos luar asrama.',
    received_time: '08:51',
    date_label: '19 Des 2026',
    tags: [],
    package_id: null,
    dietary_notes: null,
    allergens: [],
    target_slots: [],
    messages: [
      { id: 1, sender_role: 'user', body: 'Halo kak, kalau kosnya di Babakan Raya nambah ongkir berapa ya?', time: '08:50' },
      { id: 2, sender_role: 'user', body: 'Rencana mau coba paket mingguan dulu mulai Senin.', time: '08:51' },
    ],
  },
];

const mockHeldDrafts = [
  {
    id: 'draft-held-4',
    customer_id: customers[4].id,
    customer_name: customers[4].full_name,
    chat_key: customers[4].phone,
    ai_action: 'ESCALATE_OWNER',
    group: 'urgent',
    status: 'APPROVED',
    owner_takeover: true,
    chat_held: true,
    approved_actions: [],
    version: 2,
    last_turn_id: 9,
    hold_last_turn_id: 9,
    action_title: 'Laporan pelanggan',
    summary_line: 'Bot dijeda setelah eskalasi',
    title: 'Pengantaran terlambat',
    subtitle: 'Kasus sudah ditangani admin, bot masih dijeda.',
    received_time: '07:42',
    date_label: '19 Des 2026',
    tags: [],
    package_id: 'pkg-1',
    target_slots: [],
    messages: [],
  },
];
export const mockAdminData = {
  today_iso: mockDate, packages, customers, deliveries,
  menu_items: mockMenuItems,
  menu_schedule: mockMenuSchedule,
  today_stats: { morning: 5, afternoon: 6, skipsApproved: 1 },
  schedule: [
    { id: 'night', label: 'Shift malam', start: '21:00', end: '08:00', enabled: true,
      days: ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'] },
    { id: 'lunch', label: 'Istirahat siang', start: '12:00', end: '14:00', enabled: true,
      days: ['MON', 'TUE', 'WED', 'THU', 'FRI'] },
  ],
  weekly_load: [7, 14, 21, 28, 35].map((start) => ({
    weekLabel: new Intl.DateTimeFormat('id-ID', {
      day: 'numeric', month: 'short', timeZone: 'Asia/Jakarta',
    }).format(new Date(dateAt(start - 19))),
    days: Array.from({ length: 7 }, (_, d) => {
      const date = dateAt(start + d - 19);
      const total = date === mockDate ? 11 : d === 6 ? 0 : start === 28 && d === 2 ? 92 : 18 + ((d * 13 + start) % 65);
      const morning = Math.floor(total / 2);
      const label = new Intl.DateTimeFormat('id-ID', {
        day: 'numeric', month: 'long', timeZone: 'Asia/Jakarta',
      }).format(new Date(date));
      return { date, label, total, morning, afternoon: total - morning };
    }),
  })),
  analytics_overview: {
    forecast: {
      state: 'ready',
      edition: { source: 'operational', cycle_start: '2026-12-20', cycle_end: '2026-12-26' },
      rows: [
        { forecast_date: '2026-12-20', morning: 0, afternoon: 0 },
        { forecast_date: '2026-12-21', morning: 44, afternoon: 48 },
        { forecast_date: '2026-12-22', morning: 40, afternoon: 46 },
        { forecast_date: '2026-12-23', morning: 42, afternoon: 45 },
        { forecast_date: '2026-12-24', morning: 36, afternoon: 40 },
        { forecast_date: '2026-12-25', morning: 28, afternoon: 32 },
        { forecast_date: '2026-12-26', morning: 34, afternoon: 36 },
      ],
    },
    job: { operational_history_days: 84, next_automatic_at: '2026-12-27T19:00:00.000Z' },
    skips: {
      source: 'operational',
      effective_period: { from: '2026-12-13', to: '2026-12-19' },
      coverage: { complete_days: 7, expected_days: 7, missing_dates: [] },
      totals: { scheduled_count: 140, skipped_count: 14, skip_rate: 0.1 },
      trend: [],
      breakdown: [
        { dorm_cluster: 'C1', session: 'afternoon', scheduled_count: 30, skipped_count: 6, skip_rate: 0.2 },
      ],
      recommendation_eligible: true,
    },
  },
};
export { drafts as mockDrafts, mockHeldDrafts };

// Stage all changes on copies. A failed review leaves the preview untouched.
export function applyMockReview(actions, customer, deliveries, packages) {
  const rows = deliveries.map(row => ({ ...row }));
  const profile = { ...customer };
  const mine = () => rows.filter(row => row.customer_id === profile.id && row.status !== 'CANCELLED');
  const slotKey = row => row.delivery_date + (row.session === 'morning' ? '0' : '1');
  const ordered = ['ESCALATE_OWNER', 'CANCEL_SKIP', 'APPLY_SKIP', 'UPDATE_DIETARY', 'RENEW_PACKAGE'];
  const batch = [...actions].sort((a, b) => ordered.indexOf(a.action) - ordered.indexOf(b.action));
  const targets = new Map();
  for (const item of batch) {
    for (const slot of expandedSlots(item)) {
      const row = mine().find(d => d.delivery_date === slot.date && d.session === slot.session);
      if (row?.status !== (item.action === 'CANCEL_SKIP' ? 'SKIPPED' : 'SCHEDULED') || targets.has(row)) {
        throw new Error('Porsi tidak tersedia. Periksa kembali tanggal dan sesi.');
      }
      targets.set(row, item);
    }
  }
  function append(count) {
    while (count-- > 0) {
      const last = rows.filter(row => row.customer_id === profile.id && (row.status !== 'CANCELLED' || targets.has(row))).sort((a, b) => slotKey(a).localeCompare(slotKey(b))).at(-1);
      const date = new Date(last?.delivery_date ?? mockDate);
      const sameDay = last?.session === 'morning';
      if (!sameDay) date.setUTCDate(date.getUTCDate() + 1);
      rows.push({ ...profile, id: crypto.randomUUID(), customer_id: profile.id,
        delivery_date: date.toISOString().slice(0, 10), session: sameDay ? 'afternoon' : 'morning', status: 'SCHEDULED' });
    }
  }
  for (const [row, item] of targets) {
    if (item.action === 'CANCEL_SKIP') {
      const tail = mine().filter(d => d.status === 'SCHEDULED').sort((a, b) => slotKey(a).localeCompare(slotKey(b))).at(-1);
      if (!tail || targets.has(tail) || slotKey(tail) <= slotKey(row)) throw new Error('Porsi pengganti tidak tersedia.');
      rows.splice(rows.indexOf(tail), 1);
      row.status = 'SCHEDULED';
    } else {
      row.status = item.action === 'APPLY_SKIP' ? 'SKIPPED' : 'CANCELLED';
      append(item.action === 'APPLY_SKIP' ? 1 : item.compensation_quota ?? 0);
    }
  }
  for (const item of batch) {
    if (item.action === 'UPDATE_DIETARY') {
      profile.allergens = item.allergens;
      profile.dietary_notes = item.dietary_notes;
    }
    if (item.action === 'RENEW_PACKAGE') {
      const pack = packages.find(p => p.id === item.package_id);
      profile.package_name = pack.name;
      append(pack.meals_included);
    }
  }
  profile.remaining_quota = mine().filter(d => d.status === 'SCHEDULED').length;
  for (const row of mine()) Object.assign(row, { ...profile, id: row.id });
  return { profile, rows };
}

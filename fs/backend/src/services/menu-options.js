// Canonical verified Namirims Catering menu options (mirrored 1:1 with landingData.js MENU_SHOWCASE_ITEMS).
export const MENU_OPTIONS = Object.freeze([
  Object.freeze({
    id: 'menu-katsu-mentai',
    title: 'Chicken Katsu Saus Mentai',
    category: 'Bento',
    meta: '1 Porsi Bento, Selada & Timun Segar, Saus Sachet',
    slotId: 'hero-1',
  }),
  Object.freeze({
    id: 'menu-ayam-kecap-mie',
    title: 'Rice Bowl Ayam Kecap & Mie Pokcoy',
    category: 'Rice Bowl',
    meta: '1 Porsi Bowl Hangat, Ayam Glaze, Mie & Sayur Pokcoy',
    slotId: 'hero-2',
  }),
  Object.freeze({
    id: 'menu-teriyaki-bowl',
    title: 'Rice Bowl Ayam Teriyaki Mix Sayur',
    category: 'Rice Bowl',
    meta: 'Jagung, Wortel & Bakso, Taburan Bawang Goreng Renyah',
    slotId: 'hero-3',
  }),
  Object.freeze({
    id: 'menu-bento-asam-manis',
    title: 'Bento Ayam Saus Asam Manis & Buncis',
    category: 'Bento',
    meta: 'Nasi Bawang Goreng, Ayam Crispy, Saus Terpisah',
    slotId: 'hero-4',
  }),
  Object.freeze({
    id: 'menu-ceker-mayo',
    title: 'Bento Ceker Kecap & Salad Mayo',
    category: 'Bento',
    meta: 'Ceker Empuk Bumbu Kecap, Selada & Salad Wortel Mayo',
    slotId: 'menu-5',
  }),
  Object.freeze({
    id: 'menu-kuah-tahu',
    title: 'Nasi Kuah Kari & Tahu Goreng Tepung',
    category: 'Bento & Bowl',
    meta: 'Kuah Dikemas Terpisah Anti Tumpah, Tahu Goreng Crispy',
    slotId: 'menu-6',
  }),
]);

export const MENU_OPTION_IDS = MENU_OPTIONS.map((item) => item.id);
const MENU_TITLE_BY_ID = new Map(MENU_OPTIONS.map((item) => [item.id, item.title]));

export function resolveMenuLabels(ids) {
  if (!Array.isArray(ids)) return [];
  return ids.map((id) => MENU_TITLE_BY_ID.get(id)).filter(Boolean);
}

export async function loadTodayMenu(db) {
  try {
    const { rows } = await db.query("SELECT value FROM app_config WHERE key = 'today_menu'");
    const val = rows[0]?.value;
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      return {
        morning: typeof val.morning === 'string' ? val.morning.trim() : '',
        afternoon: typeof val.afternoon === 'string' ? val.afternoon.trim() : '',
      };
    }
  } catch {
    // Fall back to empty menu if app_config is unavailable in narrow unit mocks.
  }
  return { morning: '', afternoon: '' };
}

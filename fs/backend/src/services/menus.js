import { isCalendarDate } from './wib.js';

export const MENU_ITEM_SELECT = `
  id, code, name, category, description, allergens, default_photo_slot,
  (photo_bytes IS NOT NULL) AS has_photo,
  photo_updated_at, is_active, created_at, updated_at
`;

export function addDaysIso(isoDate, delta) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

export function formatMenuItem(row) {
  if (!row) return null;
  const hasPhoto = Boolean(row.has_photo);
  const version = row.photo_updated_at ? new Date(row.photo_updated_at).getTime() : null;
  return {
    id: row.id,
    code: row.code ?? null,
    name: row.name,
    category: row.category || 'Bento',
    description: row.description || '',
    allergens: Array.isArray(row.allergens) ? row.allergens : [],
    default_photo_slot: row.default_photo_slot ?? null,
    has_photo: hasPhoto,
    photo_url: hasPhoto && version ? `/api/v1/menus/${row.id}/photo?v=${version}` : null,
    is_active: row.is_active !== false,
    updated_at: row.updated_at ?? null,
  };
}

export async function listMenuItems(db, { includeInactive = false } = {}) {
  const where = includeInactive ? '' : 'WHERE is_active = TRUE';
  const { rows } = await db.query(
    `SELECT ${MENU_ITEM_SELECT} FROM menu_items ${where} ORDER BY is_active DESC, name ASC`,
  );
  return rows.map(formatMenuItem);
}

export async function loadMenuOptionsForShowcase(db) {
  const items = await listMenuItems(db, { includeInactive: false });
  return items.map((item) => ({
    id: item.code || item.id,
    menu_id: item.id,
    title: item.name,
    category: item.category,
    meta: item.description,
    slotId: item.default_photo_slot,
    photo_url: item.photo_url,
    has_photo: item.has_photo,
    allergens: item.allergens,
  }));
}

export async function loadMenuLabelMap(db) {
  try {
    const { rows } = await db.query('SELECT code, name FROM menu_items WHERE code IS NOT NULL');
    return new Map(rows.map((r) => [r.code, r.name]));
  } catch {
    return new Map();
  }
}

export function resolveLabelsFromMap(ids, labelMap) {
  if (!Array.isArray(ids)) return [];
  return ids.map((id) => labelMap.get(id)).filter(Boolean);
}

export function formatScheduleRow(row) {
  return {
    menu_date: row.menu_date,
    session: row.session,
    menu_item_id: row.menu_item_id,
    menu_item: formatMenuItem({
      id: row.menu_item_id,
      code: row.code,
      name: row.name,
      category: row.category,
      description: row.description,
      allergens: row.allergens,
      default_photo_slot: row.default_photo_slot,
      has_photo: row.has_photo,
      photo_updated_at: row.photo_updated_at,
      is_active: row.is_active,
      updated_at: row.updated_at,
    }),
  };
}

export async function loadMenuScheduleRange(db, fromDate, toDate) {
  if (!isCalendarDate(fromDate) || !isCalendarDate(toDate)) return [];
  const { rows } = await db.query(
    `SELECT ms.menu_date::text AS menu_date, ms.session, ms.menu_item_id,
            mi.code, mi.name, mi.category, mi.description, mi.allergens,
            mi.default_photo_slot, (mi.photo_bytes IS NOT NULL) AS has_photo,
            mi.photo_updated_at, mi.is_active, mi.updated_at
       FROM menu_schedule ms
       JOIN menu_items mi ON mi.id = ms.menu_item_id
      WHERE ms.menu_date BETWEEN $1::date AND $2::date
      ORDER BY ms.menu_date ASC, CASE ms.session WHEN 'morning' THEN 0 ELSE 1 END ASC`,
    [fromDate, toDate],
  );
  return rows.map(formatScheduleRow);
}

export async function loadScheduledMenusForDate(db, dateIso) {
  const slots = await loadMenuScheduleRange(db, dateIso, dateIso);
  const morning = slots.find((s) => s.session === 'morning')?.menu_item ?? null;
  const afternoon = slots.find((s) => s.session === 'afternoon')?.menu_item ?? null;
  return { morning, afternoon };
}

export async function loadTodayAndUpcomingMenus(db, todayIso, days = 7) {
  const empty = {
    today_menu: { morning: '', afternoon: '' },
    upcoming_menus: [],
  };
  if (!isCalendarDate(todayIso)) return empty;
  try {
    const endIso = addDaysIso(todayIso, Math.max(0, days - 1));
    const slots = await loadMenuScheduleRange(db, todayIso, endIso);
    const byDate = new Map();
    for (let i = 0; i < days; i += 1) {
      byDate.set(addDaysIso(todayIso, i), { date: addDaysIso(todayIso, i), morning: '', afternoon: '' });
    }
    for (const slot of slots) {
      const entry = byDate.get(slot.menu_date);
      if (entry && slot.menu_item?.name) {
        entry[slot.session] = slot.menu_item.name;
      }
    }
    const today = byDate.get(todayIso) ?? { morning: '', afternoon: '' };
    return {
      today_menu: { morning: today.morning, afternoon: today.afternoon },
      upcoming_menus: Array.from(byDate.values()),
    };
  } catch {
    return empty;
  }
}

export async function copyWeekMenuSchedule(client, targetWeekStart, adminId, { overwrite = false } = {}) {
  const sourceStart = addDaysIso(targetWeekStart, -7);
  const sourceEnd = addDaysIso(targetWeekStart, -1);
  const conflictClause = overwrite
    ? 'DO UPDATE SET menu_item_id = EXCLUDED.menu_item_id, updated_by = EXCLUDED.updated_by, updated_at = NOW()'
    : 'DO NOTHING';

  const { rowCount } = await client.query(
    `INSERT INTO menu_schedule (menu_date, session, menu_item_id, updated_by, updated_at)
     SELECT (ms.menu_date + 7)::date, ms.session, ms.menu_item_id, $3, NOW()
       FROM menu_schedule ms
       JOIN menu_items mi ON mi.id = ms.menu_item_id AND mi.is_active = TRUE
      WHERE ms.menu_date BETWEEN $1::date AND $2::date
     ON CONFLICT (menu_date, session) ${conflictClause}`,
    [sourceStart, sourceEnd, adminId ?? null],
  );
  const targetEnd = addDaysIso(targetWeekStart, 6);
  const slots = await loadMenuScheduleRange(client, targetWeekStart, targetEnd);
  return { copied: rowCount ?? 0, slots };
}

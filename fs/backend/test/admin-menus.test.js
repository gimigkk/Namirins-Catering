import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { createAdminMenusRouter } from '../src/routes/admin-menus.js';
import { createPublicRouter } from '../src/routes/public.js';
import { errorHandler } from '../src/middleware/errors.js';

const MENU_UUID = '11111111-1111-4111-8111-111111111111';
const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);

const guards = {
  requireAuth(req, _res, next) {
    req.user = { id: 'admin-1', role: 'ADMIN' };
    next();
  },
  requireAdmin(_req, _res, next) { next(); },
};

async function serve(t, router, prefix = '/api/v1/admin') {
  const app = express();
  app.use(express.json());
  app.use(prefix, router);
  app.use(errorHandler);
  const server = app.listen(0);
  t.after(() => server.close());
  return `http://127.0.0.1:${server.address().port}${prefix}`;
}

function makeFakeDb() {
  const items = new Map([
    [MENU_UUID, {
      id: MENU_UUID, code: 'menu-katsu-mentai', name: 'Chicken Katsu Mentai',
      category: 'Bento', description: 'Crisp katsu', allergens: [], default_photo_slot: 'hero-1',
      photo_mime: null, photo_bytes: null, photo_size: null, photo_updated_at: null,
      is_active: true, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
    }],
  ]);
  const schedule = new Map();
  const format = (row) => ({ ...row, has_photo: row.photo_bytes !== null });

  async function query(sql, params = []) {
    const q = sql.replace(/\s+/g, ' ').trim();
    if (q === 'BEGIN' || q === 'COMMIT' || q === 'ROLLBACK') return { rows: [], rowCount: 0 };
    if (q.startsWith('SELECT') && q.includes('FROM menu_items') && q.includes('WHERE id = $1 AND is_active = TRUE')) {
      const r = items.get(params[0]);
      return { rows: r && r.is_active ? [format(r)] : [], rowCount: r && r.is_active ? 1 : 0 };
    }
    if (q.startsWith('SELECT photo_mime, photo_bytes FROM menu_items WHERE id = $1')) {
      const r = items.get(params[0]);
      return { rows: r ? [{ photo_mime: r.photo_mime, photo_bytes: r.photo_bytes }] : [], rowCount: r ? 1 : 0 };
    }
    if (q.startsWith('SELECT') && q.includes('FROM menu_items')) {
      const includeInactive = !q.includes('WHERE is_active = TRUE');
      const rows = Array.from(items.values()).filter((r) => includeInactive || r.is_active).map(format);
      return { rows, rowCount: rows.length };
    }
    if (q.startsWith('INSERT INTO menu_items')) {
      const id = '22222222-2222-4222-8222-222222222222';
      const row = {
        id, code: null, name: params[0], category: params[1], description: params[2], allergens: params[3],
        default_photo_slot: null, photo_mime: null, photo_bytes: null, photo_size: null, photo_updated_at: null,
        is_active: true, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
      };
      items.set(id, row);
      return { rows: [format(row)], rowCount: 1 };
    }
    if (q.startsWith('UPDATE menu_items SET photo_mime = $2')) {
      const r = items.get(params[0]);
      if (!r) return { rows: [], rowCount: 0 };
      Object.assign(r, { photo_mime: params[1], photo_bytes: params[2], photo_size: params[3], photo_updated_at: '2026-12-26T12:00:00Z' });
      return { rows: [format(r)], rowCount: 1 };
    }
    if (q.startsWith('UPDATE menu_items SET photo_mime = NULL')) {
      const r = items.get(params[0]);
      if (!r) return { rows: [], rowCount: 0 };
      Object.assign(r, { photo_mime: null, photo_bytes: null, photo_size: null, photo_updated_at: null });
      return { rows: [format(r)], rowCount: 1 };
    }
    if (q.startsWith('UPDATE menu_items SET')) {
      const r = items.get(params[0]);
      if (!r) return { rows: [], rowCount: 0 };
      if (q.includes('is_active = $2')) r.is_active = params[1];
      if (q.includes('name = $2')) r.name = params[1];
      return { rows: [format(r)], rowCount: 1 };
    }
    if (q.startsWith('INSERT INTO menu_schedule')) {
      if (q.includes('SELECT (ms.menu_date + 7)::date')) {
        let copied = 0;
        for (const [, row] of Array.from(schedule.entries())) {
          if (row.menu_date >= params[0] && row.menu_date <= params[1]) {
            const d = new Date(`${row.menu_date}T00:00:00Z`);
            d.setUTCDate(d.getUTCDate() + 7);
            const nextDate = d.toISOString().slice(0, 10);
            const nextKey = `${nextDate}|${row.session}`;
            if (!schedule.has(nextKey) || q.includes('DO UPDATE')) {
              schedule.set(nextKey, { menu_date: nextDate, session: row.session, menu_item_id: row.menu_item_id });
              copied += 1;
            }
          }
        }
        return { rows: [], rowCount: copied };
      }
      schedule.set(`${params[0]}|${params[1]}`, { menu_date: params[0], session: params[1], menu_item_id: params[2] });
      return { rows: [], rowCount: 1 };
    }
    if (q.startsWith('DELETE FROM menu_schedule')) {
      schedule.delete(`${params[0]}|${params[1]}`);
      return { rows: [], rowCount: 1 };
    }
    if (q.includes('FROM menu_schedule ms JOIN menu_items mi')) {
      const rows = Array.from(schedule.values())
        .filter((s) => s.menu_date >= params[0] && s.menu_date <= params[1])
        .map((s) => ({ ...s, ...format(items.get(s.menu_item_id)) }));
      return { rows, rowCount: rows.length };
    }
    return { rows: [], rowCount: 0 };
  }

  return {
    items, schedule, query,
    async connect() { return { query, release() {} }; },
  };
}

test('admin menus CRUD, soft-archive, photo validation, and immutable public photo endpoint', async (t) => {
  const db = makeFakeDb();
  const sse = { events: [], publish(type) { this.events.push(type); } };
  const adminBase = await serve(t, createAdminMenusRouter({ db, guards, sse }), '/api/v1/admin');
  const pubBase = await serve(t, createPublicRouter({ db }), '/api/v1');

  // Create
  const created = await fetch(`${adminBase}/menus`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Ayam Bakar Madu', category: 'Bento', description: 'Manis gurih', allergens: ['kedelai'] }),
  });
  assert.equal(created.status, 201);
  const createdItem = (await created.json()).item;
  assert.equal(createdItem.name, 'Ayam Bakar Madu');

  // Reject bad magic bytes
  const bad = await fetch(`${adminBase}/menus/${MENU_UUID}/photo`, {
    method: 'PUT', headers: { 'Content-Type': 'image/png' },
    body: Buffer.from('not-a-real-png'),
  });
  assert.equal(bad.status, 415);

  // Upload real PNG bytes
  const up = await fetch(`${adminBase}/menus/${MENU_UUID}/photo`, {
    method: 'PUT', headers: { 'Content-Type': 'image/png' },
    body: PNG_BYTES,
  });
  assert.equal(up.status, 200);
  const upItem = (await up.json()).item;
  assert.equal(upItem.has_photo, true);
  assert.match(upItem.photo_url, /^\/api\/v1\/menus\/.+\/photo\?v=/);

  // Public photo route returns immutable cache when versioned
  const photoRes = await fetch(`${pubBase}/menus/${MENU_UUID}/photo?v=123`);
  assert.equal(photoRes.status, 200);
  assert.equal(photoRes.headers.get('content-type'), 'image/png');
  assert.match(photoRes.headers.get('cache-control'), /immutable/);

  // Soft-archive hides from active catalog
  const arch = await fetch(`${adminBase}/menus/${MENU_UUID}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ is_active: false }),
  });
  assert.equal(arch.status, 200);
  const activeList = await (await fetch(`${adminBase}/menus`)).json();
  assert.equal(activeList.items.some((it) => it.id === MENU_UUID), false);
  const allList = await (await fetch(`${adminBase}/menus?include_inactive=true`)).json();
  assert.equal(allList.items.some((it) => it.id === MENU_UUID), true);

  // Delete photo clears triplet cleanly
  const del = await fetch(`${adminBase}/menus/${MENU_UUID}/photo`, { method: 'DELETE' });
  assert.equal(del.status, 200);
  assert.equal((await del.json()).item.has_photo, false);
});

test('menu schedule upsert, clear, and copy-week fill blank slots safely', async (t) => {
  const db = makeFakeDb();
  const base = await serve(t, createAdminMenusRouter({ db, guards, sse: {} }), '/api/v1/admin');

  // Assign prev week Mon morning
  const put1 = await fetch(`${base}/menu-schedule`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ menu_date: '2026-12-21', session: 'morning', menu_item_id: MENU_UUID }),
  });
  assert.equal(put1.status, 200);

  // Copy into next week Mon (blank)
  const copy = await fetch(`${base}/menu-schedule/copy-week`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ target_week_start: '2026-12-28', overwrite: false }),
  });
  assert.equal(copy.status, 200);
  const copyBody = await copy.json();
  assert.equal(copyBody.copied, 1);
  assert.equal(copyBody.slots[0].menu_date, '2026-12-28');

  // Clear slot
  const cleared = await fetch(`${base}/menu-schedule`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ menu_date: '2026-12-28', session: 'morning', menu_item_id: null }),
  });
  assert.equal(cleared.status, 200);
  assert.equal((await cleared.json()).slot.menu_item_id, null);

  // Reject oversized range
  const badRange = await fetch(`${base}/menu-schedule?from=2026-12-01&to=2027-02-01`);
  assert.equal(badRange.status, 400);
});

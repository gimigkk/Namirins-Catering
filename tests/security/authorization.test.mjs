// Every route in fs/backend/src/routes, called through Caddy as every role. A new route cannot ship without appearing here
// (the list is read from the source) and in docs/TESTING_STRATEGY.md.
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { INTERNAL_KEY, ROOT, startStack } from '../integration/stack.mjs';

const MOUNTS = { public: '/api/v1', auth: '/api/v1/auth', google: '/api/v1/auth/google', student: '/api/v1/student', internal: '/internal', 'admin-hitl': '/api/v1/admin/hitl' };
const PUBLIC = new Set(['GET /api/v1/health', 'GET /api/v1/packages', 'GET /api/v1/menus', 'GET /api/v1/menus/:id/photo', 'POST /api/v1/auth/otp/request', 'POST /api/v1/auth/register', 'POST /api/v1/auth/reset-password',
  'POST /api/v1/auth/login', 'POST /api/v1/auth/logout', 'GET /api/v1/auth/google/config', 'POST /api/v1/auth/google', 'GET /api/v1/auth/google/status', 'POST /api/v1/auth/google/otp', 'POST /api/v1/auth/google/verify']);

async function sourceRoutes() {
  const directory = path.join(ROOT, 'fs/backend/src/routes');
  const routes = ['GET /api/v1/health'];
  for (const file of await readdir(directory)) {
    const name = path.basename(file, '.js');
    const mount = MOUNTS[name] ?? (name.startsWith('admin-') ? '/api/v1/admin' : undefined);
    assert.ok(mount, `new router ${file}: add its mount path here`);
    const source = await readFile(path.join(directory, file), 'utf8');
    for (const [, method, route] of source.matchAll(/router\.(get|post|put|patch|delete)\(\s*'([^']+)'/g)) {
      routes.push(`${method.toUpperCase()} ${mount}${route === '/' ? '' : route}`);
    }
  }
  return routes;
}
const concrete = (route) => route.replace(':date', '2026-12-01').replace(':session', 'morning').replace(':deliveryId', '1').replace(/:\w+/g, '00000000-0000-4000-8000-000000000000');

test('authorisation', async (t) => {
  const routes = await sourceRoutes();
  const stack = await startStack({ withAe: false });
  t.after(() => stack.close());
  const [admin, { user: student }, { user: inactive }] = [await stack.admin(), await stack.student('6281500000001'), await stack.student('6281500000002')];
  await stack.db.query('UPDATE users SET is_active = FALSE WHERE id = $1', [inactive.id]);
  const call = (route, options = {}) => {
    const [method, target] = concrete(route).split(' ');
    return stack.api(method, target, { body: method === 'GET' ? undefined : {}, ...options });
  };
  const denied = (response, status, message) => {
    assert.equal(response.status, status, `${message}: got ${response.status} ${response.text.slice(0, 200)}`);
    assert.equal(typeof response.json?.error?.code, 'string', `${message}: no error envelope`);
  };

  await t.test('the source, the mount table and the documented matrix list the same routes', async () => {
    assert.ok(routes.length >= 57, `only ${routes.length} routes found: the pattern no longer matches the source`);
    const documented = [...(await readFile(path.join(ROOT, 'docs/TESTING_STRATEGY.md'), 'utf8')).matchAll(/^\| `((?:GET|POST|PUT|PATCH|DELETE) \/(?:api|internal)\/[^`]+)` \| \d/gm)].map((match) => match[1]);
    assert.deepEqual(documented.toSorted(), routes.toSorted());
    // The path must reach a real handler, otherwise a 401 below would prove nothing.
    for (const route of routes) assert.notEqual((await call(route, { as: route.includes('/student/') ? student : admin, base: stack.fsUrl, headers: { 'X-Internal-Api-Key': INTERNAL_KEY } })).json?.error?.code, 'NOT_FOUND', route);
  });

  const admins = routes.filter((route) => route.includes('/api/v1/admin/'));
  const students = routes.filter((route) => route.includes('/api/v1/student/'));
  const internals = routes.filter((route) => route.includes(' /internal/'));

  await t.test(`${admins.length} admin routes: 401 anonymous, 403 student`, async () => {
    for (const route of admins) {
      denied(await call(route), 401, `anonymous ${route}`);
      denied(await call(route, { as: student }), 403, `student ${route}`);
      denied(await call(route, { as: inactive }), 401, `deactivated account ${route}`);
      denied(await call(route, { headers: { 'X-Internal-Api-Key': INTERNAL_KEY } }), 401, `internal key instead of a session ${route}`);
    }
  });

  await t.test(`${students.length} student routes: 401 anonymous, 403 admin`, async () => {
    for (const route of students) {
      denied(await call(route), 401, `anonymous ${route}`);
      denied(await call(route, { as: inactive }), 401, `deactivated account ${route}`);
      denied(await call(route, { as: admin }), 403, `admin ${route}`);
    }
  });

  await t.test(`${internals.length} internal routes: 404 at the edge, 401 on the private network without the exact key`, async () => {
    for (const route of internals) {
      assert.equal((await call(route, { as: admin, headers: { 'X-Internal-Api-Key': INTERNAL_KEY } })).status, 404, `edge ${route}`);
      for (const key of [undefined, '', ' ', 'x', INTERNAL_KEY.slice(0, -1), `${INTERNAL_KEY}x`, INTERNAL_KEY.toUpperCase(), 'undefined', 'null']) {
        denied(await call(route, { as: admin, base: stack.fsUrl, headers: key === undefined ? {} : { 'X-Internal-Api-Key': key } }), 401, `key ${JSON.stringify(key)} ${route}`);
      }
    }
  });

  await t.test('every other route is deliberately public or requires a session', async () => {
    const rest = routes.filter((route) => ![...admins, ...students, ...internals].includes(route));
    assert.deepEqual(rest.filter((route) => !PUBLIC.has(route)), ['GET /api/v1/auth/me']);
    denied(await call('GET /api/v1/auth/me'), 401, 'anonymous session lookup');
    for (const route of ['GET /api/v1/admin/unknown', 'GET /api/v1/admin/hitl/unknown', 'POST /api/v1/admin/config']) denied(await call(route), 401, `unknown admin path ${route}`);
  });

  await t.test('a student cannot read or change anything that belongs to another student', async () => {
    const { user: victim, sub } = await stack.student('6281500000003', [[2, 'morning'], [3, 'morning'], [4, 'morning']]);
    const { rows: [pack] } = await stack.db.query('SELECT id FROM packages LIMIT 1');
    const order = (await stack.api('POST', '/api/v1/student/subscriptions', { as: victim, body: { package_id: pack.id } })).json.subscription.id;
    const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(64)]);
    const upload = (as) => fetch(`${stack.base}/api/v1/student/subscriptions/${order}/proof`, { method: 'PUT', body: png, headers: { 'Content-Type': 'image/png', Cookie: stack.cookie(as) } });
    assert.equal((await upload(victim)).status, 200);
    const [meal, second] = await stack.meals(victim);
    assert.equal((await stack.api('POST', '/api/v1/student/skips', { as: victim, body: { delivery_id: second.id } })).status, 200);
    const state = async () => JSON.stringify((await stack.db.query(`SELECT (SELECT jsonb_agg(d ORDER BY id) FROM catering_deliveries d WHERE customer_id = $1) AS meals,
      (SELECT jsonb_agg(s ORDER BY id) FROM subscriptions s WHERE customer_id = $1) AS orders, (SELECT jsonb_agg(p) FROM subscription_payments p WHERE customer_id = $1) AS payments,
      (SELECT to_jsonb(u) FROM users u WHERE id = $1) AS profile`, [victim.id])).rows);
    const before = await state();
    for (const id of [order, sub.id]) {
      for (const [method, suffix, body] of [['GET', '/checkout'], ['PATCH', '/checkout', { customer_note: 'x' }], ['GET', '/proof'], ['DELETE', '']]) {
        denied(await stack.api(method, `/api/v1/student/subscriptions/${id}${suffix}`, { as: student, body }), 404, `${method} ${suffix} of another student`);
      }
    }
    assert.equal((await upload(student)).status, 404);
    denied(await stack.api('POST', '/api/v1/student/skips', { as: student, body: { delivery_id: meal.id } }), 404, 'skip of another student');
    denied(await stack.api('DELETE', `/api/v1/student/skips/${second.id}`, { as: student }), 404, 'undo of another student');
    const dashboard = await stack.api('GET', '/api/v1/student/dashboard', { as: student });
    for (const secret of [victim.id, victim.phone, order]) assert.ok(!dashboard.text.includes(secret), 'the dashboard leaks another student');
    assert.equal(await state(), before, 'another student changed the victim’s data');
  });

  await t.test('extra fields cannot raise a role, activate an order, change a price or grant meals', async () => {
    const evil = { role: 'ADMIN', status: 'ACTIVE', remaining_quota: 999, total_meals: 999, price_idr: 0, amount_idr: 0, customer_id: admin.id, id: admin.id, is_active: true, payment_status: 'VERIFIED', google_sub: 'x', password_hash: 'x' };
    const { rows: [pack] } = await stack.db.query('SELECT id, meals_included, price_idr FROM packages LIMIT 1');
    for (const [method, route, body] of [['PATCH', '/api/v1/student/profile', { full_name: 'Nama Baru' }], ['POST', '/api/v1/student/subscriptions', { package_id: pack.id }]]) {
      for (const [field, value] of Object.entries(evil)) denied(await stack.api(method, route, { as: student, body: { ...body, [field]: value } }), 400, `${field} in ${route}`);
    }
    const created = await stack.api('POST', '/api/v1/admin/customers', { as: admin, body: { full_name: 'Uji', phone: '6281500000009', ...evil } });
    assert.equal(created.json.customer.role, 'STUDENT', 'an admin form must not be able to create another admin');
    const { rows: [profile] } = await stack.db.query('SELECT role, is_active FROM users WHERE id = $1', [student.id]);
    assert.deepEqual(profile, { role: 'STUDENT', is_active: true });
    const polluted = await stack.api('PATCH', '/api/v1/student/profile', { as: student, headers: { 'Content-Type': 'application/json' }, body: JSON.parse('{"full_name":"A","__proto__":{"role":"ADMIN"},"constructor":{"prototype":{"role":"ADMIN"}}}') });
    assert.equal(polluted.status, 400);
    denied(await stack.api('GET', '/api/v1/admin/customers', { as: student }), 403, 'after prototype pollution');
  });
});

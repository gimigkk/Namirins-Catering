import { randomUUID } from 'node:crypto';
import { expect, noHorizontalOverflow, serviceDay, test } from './fixtures.js';

const nav = (page, name) => page.getByRole('navigation').getByRole('button', { name }).filter({ visible: true });

test('a crash in the page offers a reload that brings the portal back', async ({ page, customer, signIn, health }) => {
  health.allow(/^page error/, /^console error/);
  const { user } = await customer();
  await signIn(user);
  // An impossible answer: the portal expects a list of deliveries it can filter.
  await page.route('**/api/v1/student/dashboard', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), deliveries: 'corrupt' } });
  });
  await page.goto('/order');
  await expect(page.getByRole('heading', { name: 'Tampilan mengalami gangguan' })).toBeVisible();
  await page.unroute('**/api/v1/student/dashboard');
  await page.getByRole('button', { name: 'Muat ulang' }).click();
  await expect(page.getByRole('heading', { name: `Halo, ${user.full_name}!` })).toBeVisible();
});

test('a student offline gets a clear message in Indonesian and can retry once back online', async ({ page, context, customer, signIn }) => {
  const { user, current } = await customer({ meals: [[serviceDay(3), 'morning'], [serviceDay(5), 'morning']] });
  await signIn(user);
  await page.goto('/order');
  const skip = page.getByRole('button', { name: 'Skip Sesi' }).first();
  await expect(skip).toBeEnabled();
  await context.setOffline(true);
  await skip.click();
  await expect(page.getByRole('alert')).toHaveText('Tidak bisa terhubung. Periksa koneksi internetmu dan coba lagi.');
  await context.setOffline(false);
  await skip.click();
  await expect(page.getByRole('status')).toContainText('Sesi dilewati.');
  expect((await current()).map((d) => d.status)).toEqual(['SKIPPED', 'SCHEDULED', 'SCHEDULED']);
});

test('opening the portal while the API is unreachable can be retried without reloading', async ({ page, customer, signIn, health }) => {
  health.allow(/^502 /);
  const { user } = await customer();
  await signIn(user);
  await page.route('**/api/v1/**', (route) => route.fulfill({ status: 502, contentType: 'text/html', body: '<html>Bad Gateway</html>' }));
  await page.goto('/order');
  await expect(page.getByRole('alert')).toHaveText('Portal belum dapat dimuat. Periksa koneksimu.');
  await page.unroute('**/api/v1/**');
  await page.getByRole('button', { name: 'Coba lagi' }).click();
  await expect(page.getByRole('heading', { name: `Halo, ${user.full_name}!` })).toBeVisible();
});

test('on a slow connection the portal says it is checking the session instead of staying blank', async ({ page, customer, signIn }) => {
  const { user } = await customer();
  await signIn(user);
  let release;
  const held = new Promise((done) => { release = done; });
  await page.route('**/api/v1/auth/me', async (route) => { await held; await route.continue(); });
  await page.goto('/order');
  await expect(page.getByRole('status')).toHaveText('Memeriksa sesi…');
  release();
  await expect(page.getByRole('heading', { name: `Halo, ${user.full_name}!` })).toBeVisible();
});

test('a landing page without its catalogue explains the problem and recovers', async ({ page, health }) => {
  health.allow(/^503 GET \/api\/v1\/packages$/);
  await page.route('**/api/v1/packages', (route) => route.fulfill({ status: 503, body: '' }));
  await page.goto('/');
  await expect(page.getByText('Paket gagal dimuat. Periksa koneksimu.')).toBeVisible();
  await page.unroute('**/api/v1/packages');
  await page.getByRole('button', { name: 'Coba lagi' }).click();
  await expect(page.locator('#catalog article')).toHaveCount(3);
});

test('an API restart does not throw away what the admin is typing, and new drafts arrive again afterwards', async ({ page, admin, customer, internal, control, health }) => {
  health.allow(/^502 GET /, /ERR_/);
  const { user } = await customer({ meals: [[serviceDay(3), 'morning']] });
  const stream = page.waitForResponse('**/api/v1/admin/stream');
  await page.goto('/admin');
  await stream;
  await nav(page, 'Konfigurasi').click();
  await page.getByLabel('Menu Makan Sore').fill('Soto ayam, belum disimpan');

  const failedRefresh = page.waitForResponse((r) => r.url().endsWith('/api/v1/health') && r.status() === 502);
  await control('api', { up: false });
  await failedRefresh; // the polling fallback has now met a dead server
  await expect(page.getByLabel('Menu Makan Sore')).toHaveValue('Soto ayam, belum disimpan');
  await expect(page.getByText('Koneksi terputus. Menampilkan data terakhir.')).toBeVisible();

  const reconnected = page.waitForResponse((r) => r.url().endsWith('/api/v1/admin/stream') && r.status() === 200, { timeout: 30_000 });
  await control('api', { up: true });
  await reconnected;
  await expect(page.getByLabel('Menu Makan Sore')).toHaveValue('Soto ayam, belum disimpan');
  const turn = await internal('/chat/turns', {
    wamid: `e2e-${randomUUID()}`, chat_key: user.phone, wa_chat_id: `${user.phone}@c.us`, sender_role: 'user', body: 'Skip', sent_at: new Date().toISOString(),
  });
  await internal('/hitl/ingest', {
    chat_key: user.phone, wa_chat_id: `${user.phone}@c.us`, last_turn_id: turn.turn_id, mode: 'PASSIVE', model_name: 'e2e-stub', latency_ms: 1,
    decision: { action: 'APPLY_SKIP', target_slots: [{ date: serviceDay(3), session: 'morning' }] },
  });
  await nav(page, 'Antrean').click();
  await expect(page.getByRole('button', { name: user.full_name })).toBeVisible();
});

test('lists that never arrived are reported as missing, not as an empty kitchen, and load by themselves later', async ({ page, admin, customer, health }) => {
  health.allow(/^500 GET /);
  await customer({ meals: [[serviceDay(0), 'morning']] });
  const broken = /\/api\/v1\/admin\/(manifest|hitl)/;
  await page.route(broken, (route) => route.fulfill({ status: 500, json: { error: { code: 'INTERNAL_ERROR', message: 'x', details: {} } } }));
  await page.goto('/admin');
  const today = page.getByRole('region', { name: 'Total porsi disetujui hari ini' });
  await expect(today).toContainText('Gagal dimuat');
  await expect(today).not.toContainText('0 porsi');
  await expect(page.getByText('Antrean gagal dimuat')).toBeVisible();
  await expect(page.getByText('Antrean selesai')).toHaveCount(0);
  await expect(page.getByText('Sebagian data gagal dimuat dan mungkin belum terbaru.')).toBeVisible();
  await noHorizontalOverflow(page);
  await nav(page, 'Antrean').click();
  await expect(page.getByRole('alert')).toContainText('Antrean gagal dimuat');
  await expect(page.getByText('Semua antrean sudah beres')).toHaveCount(0);

  await page.unroute(broken);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByText('Sebagian data gagal dimuat dan mungkin belum terbaru.')).toHaveCount(0);
  await nav(page, 'Beranda').click();
  await expect(today).toContainText(/\d+ porsi/);
});

test('a server that hangs instead of answering is reported, and "Coba lagi" clears it', async ({ page, admin, health }) => {
  health.allow(/ERR_/);
  await page.route('**/api/v1/admin/stream', (route) => route.abort()); // so the portal polls every 5 s
  await page.goto('/admin');
  const today = page.getByRole('region', { name: 'Total porsi disetujui hari ini' });
  await expect(today).toContainText('porsi');
  await page.route('**/api/v1/health', () => {}); // never answered: the browser gives up after 8 s
  const lost = page.getByText('Koneksi terputus. Menampilkan data terakhir.');
  await expect(lost).toBeVisible({ timeout: 25_000 });
  await expect(today).toContainText('porsi');
  await page.unroute('**/api/v1/health');
  await page.getByRole('button', { name: 'Coba lagi' }).click();
  await expect(lost).toHaveCount(0, { timeout: 25_000 });
});

test('an admin whose session ended is sent to sign-in instead of seeing stale customer data', async ({ page, context, admin, customer, health }) => {
  health.allow(/^401 POST \/api\/v1\/admin\/customers$/, /^401 GET /);
  const { user } = await customer();
  await page.goto('/admin');
  await nav(page, 'Pelanggan').click();
  await expect(page.getByText(user.full_name)).toBeVisible();
  await context.clearCookies();
  await page.getByRole('button', { name: 'Tambah Pelanggan' }).click();
  await page.getByRole('dialog').getByLabel('Nama Lengkap').fill('Siapa Saja');
  await page.getByRole('dialog').getByLabel(/^Nomor WhatsApp/).fill('081234567890');
  await page.getByRole('dialog').getByRole('button', { name: 'Simpan Pelanggan' }).click();
  await expect(page.getByText('Sesimu berakhir. Silakan masuk lagi.')).toBeVisible();
  await expect(page.getByText(user.full_name)).toHaveCount(0);
});

test('public routes: crawler files, clean 404, and the private API stays unreachable', async ({ request, stack }) => {
  const robots = await request.get('/robots.txt');
  expect(robots.status()).toBe(200);
  expect(await robots.text()).toMatch(/Sitemap: https:\/\/.+\/sitemap\.xml/);
  const sitemap = await request.get('/sitemap.xml');
  expect([sitemap.status(), (await sitemap.text()).includes('<urlset')]).toEqual([200, true]);
  const missing = await request.get('/tidak-ada');
  expect([missing.status(), (await missing.text()).includes('<html')]).toEqual([404, true]);
  for (const path of ['/internal', '/internal/chat/turns', '/internal/hitl/ingest']) {
    const response = await request.get(path, { headers: { 'X-Internal-Api-Key': stack.internalApiKey } });
    expect(response.status(), path).toBe(404);
  }
});

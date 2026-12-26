import { addDays, expect, noHorizontalOverflow, serviceDay, test } from './fixtures.js';
import { todayWib } from '../../backend/src/services/wib.js';

// Finalizing touches every customer of a session, so each run of a test gets a far-away date of its own.
let nextDay = 60;
test.beforeAll(({}, info) => { nextDay = 60 + (info.project.name === 'desktop' ? 100 : 0); });
const ownDate = () => { nextDay += 2; return serviceDay(nextDay); };

const tab = (page, name) => page.getByRole('navigation').getByRole('button', { name, exact: true }).filter({ visible: true });
const dialog = (page) => page.getByRole('dialog');

async function openManifest(page, date, session = 'Pagi') {
  await page.goto('/admin');
  await tab(page, 'Daftar Masak').click();
  await page.getByRole('tab', { name: session }).click();
  await page.getByLabel('Pilih tanggal daftar masak').fill(date);
}

test('the home page counts today\'s meals exactly as the database has them', async ({ page, db, customer, admin }) => {
  const today = todayWib();
  await customer({ dorm_cluster: 'Asrama Cifor', meals: [[today, 'morning'], [today, 'afternoon']] });
  await customer({ meals: [[today, 'afternoon', 'SKIPPED'], [serviceDay(3), 'morning']] });
  const { rows: [expected] } = await db.query(`SELECT count(*) FILTER (WHERE status = 'SCHEDULED' AND session = 'morning')::int AS pagi,
    count(*) FILTER (WHERE status = 'SCHEDULED' AND session = 'afternoon')::int AS sore, count(*) FILTER (WHERE status = 'SKIPPED')::int AS skip
    FROM catering_deliveries WHERE delivery_date = $1`, [today]);
  await page.goto('/admin');
  const summary = page.getByRole('region', { name: 'Total porsi disetujui hari ini' });
  await expect(summary.getByText(`${expected.pagi + expected.sore} porsi`, { exact: true })).toBeVisible();
  await expect(summary.locator('dd')).toHaveText([expected.pagi, expected.sore, expected.skip].map(String));
  await page.getByRole('button', { name: 'Menu akun admin' }).click();
  await expect(page.getByRole('menu')).toContainText(admin.full_name);
  await noHorizontalOverflow(page);
});

test('the cooking list shows allergies, and finishing the session marks exactly that session as delivered', async ({ page, admin, customer }) => {
  const date = ownDate();
  const allergic = await customer({ allergens: ['udang'], dietary_notes: 'Tanpa bawang', meals: [[date, 'morning'], [date, 'afternoon']] });
  const only = await customer({ dorm_cluster: 'Kost', meals: [[date, 'morning']] });
  await openManifest(page, date);
  await expect(page.getByRole('region', { name: 'Ringkasan sesi Pagi' })).toContainText('2 porsi');
  await expect(page.getByRole('region', { name: 'Perhatian alergi dan pantangan' })).toContainText('Alergi: udang, Tanpa bawang');
  await noHorizontalOverflow(page);
  await page.getByRole('button', { name: 'Selesaikan' }).click();
  await expect(dialog(page).getByRole('heading')).toHaveText('Selesaikan 2 porsi?');
  await dialog(page).getByRole('button', { name: 'Ya, Selesaikan' }).click();
  await expect(page.getByRole('heading', { name: 'Sesi Pagi selesai' })).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
  expect((await allergic.current()).map((d) => d.status)).toEqual(['DELIVERED', 'SCHEDULED']);
  expect((await only.current()).map((d) => d.status)).toEqual(['DELIVERED']);
  await page.getByRole('tab', { name: 'Sore' }).click();
  await expect(page.getByRole('region', { name: 'Ringkasan sesi Sore' })).toContainText('1 porsi');
});

test('when finishing a session fails, the dialog says why and stays open', async ({ page, admin, customer, health }) => {
  health.allow(/^500 POST .*finalize-session$/);
  const date = ownDate();
  await customer({ meals: [[date, 'morning']] });
  await openManifest(page, date);
  await page.route('**/finalize-session', (route) => route.fulfill({ status: 500, json: { error: { code: 'INTERNAL_ERROR', message: 'Terjadi kesalahan pada server.', details: {} } } }));
  await page.getByRole('button', { name: 'Selesaikan' }).click();
  await dialog(page).getByRole('button', { name: 'Ya, Selesaikan' }).click();
  await expect(dialog(page).getByText('Terjadi kesalahan pada server.')).toBeVisible();
  await expect(dialog(page).getByRole('button', { name: 'Ya, Selesaikan' })).toBeEnabled();
});

test('one portion can be corrected by hand and shows where the last change came from', async ({ page, admin, customer }) => {
  const date = ownDate();
  const { user, current } = await customer({ meals: [[date, 'morning'], [date, 'afternoon', 'SKIPPED']] });
  await openManifest(page, date);
  await page.getByRole('button', { name: user.full_name }).click();
  await expect(dialog(page).getByText('Sumber terakhir: Sistem')).toBeVisible();
  await dialog(page).getByRole('radio', { name: /^Batal/ }).click();
  await dialog(page).getByRole('button', { name: 'Simpan Status' }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Tidak Dimasak 1 batal/ })).toBeVisible();
  expect((await current())[0].status).toBe('CANCELLED');
  await page.getByRole('button', { name: /TIDAK DIMASAK/i }).click();
  await page.getByRole('button', { name: user.full_name }).click();
  await expect(dialog(page).getByText('Sumber terakhir: Ubah manual Admin')).toBeVisible();
});

test('a day that cannot be loaded is reported, not shown as a day without cooking', async ({ page, admin, customer, health }) => {
  health.allow(/ERR_|^500 GET \/api\/v1\/admin\/manifest/);
  const date = ownDate();
  const { user } = await customer({ meals: [[date, 'morning']] });
  await page.goto('/admin');
  await tab(page, 'Daftar Masak').click();
  await page.getByRole('tab', { name: 'Pagi' }).click();
  await expect(page.getByLabel('Pilih tanggal daftar masak')).toHaveValue(todayWib());
  const broken = `**/api/v1/admin/manifest?date=${date}`;
  await page.route(broken, (route) => route.fulfill({ status: 500, json: { error: { code: 'INTERNAL_ERROR', message: 'x', details: {} } } }));
  await page.getByLabel('Pilih tanggal daftar masak').fill(date);
  await expect(page.getByRole('alert')).toContainText('Daftar masak gagal dimuat');
  await expect(page.getByText('Belum ada porsi sesi Pagi')).toHaveCount(0);
  await page.unroute(broken);
  await page.getByRole('button', { name: 'Muat Ulang' }).click();
  await expect(page.getByRole('button', { name: user.full_name })).toBeVisible();
});

test('browsing days quickly ends on the last chosen day even when an earlier answer arrives late', async ({ page, admin, customer }) => {
  const [slow, wanted] = [ownDate(), ownDate()];
  const early = await customer({ meals: [[slow, 'morning']] });
  const late = await customer({ meals: [[wanted, 'morning']] });
  await openManifest(page, addDays(slow, -1));
  let release;
  const held = new Promise((done) => { release = done; });
  await page.route(`**/api/v1/admin/manifest?date=${slow}`, async (route) => { await held; await route.continue(); });
  await page.getByLabel('Pilih tanggal daftar masak').fill(slow);
  await page.getByLabel('Pilih tanggal daftar masak').fill(wanted);
  await expect(page.getByRole('button', { name: late.user.full_name })).toBeVisible();
  const lateAnswer = page.waitForResponse(`**/api/v1/admin/manifest?date=${slow}`);
  release();
  await (await lateAnswer).finished();
  await page.evaluate(() => new Promise(requestAnimationFrame)); // let React apply whatever that answer changed
  await expect(page.getByRole('button', { name: late.user.full_name })).toBeVisible();
  await expect(page.getByRole('button', { name: early.user.full_name })).toHaveCount(0);
});

test('the shared list for the cooks names every portion with its allergy', async ({ page, context, admin, customer }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const date = ownDate();
  const { user } = await customer({ allergens: ['telur'], room_detail: 'A2-07', meals: [[date, 'morning']] });
  await openManifest(page, date);
  await page.getByRole('button', { name: 'Salin daftar masak' }).click();
  await expect(page.getByText('Teks daftar masak tersalin')).toBeVisible();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain(`1. ${user.full_name} (A2-07) — [ALERGI: telur]`);
  expect(text).toContain(`(${date})`);
});

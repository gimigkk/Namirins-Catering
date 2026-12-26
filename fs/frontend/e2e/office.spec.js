import { expect, makeSubscription, noHorizontalOverflow, selectManifestDate, serviceDay, test as base, uniqueName } from './fixtures.js';
import { nextPhone } from '../../backend/test-support/harness.js';

const dialog = (page) => page.getByRole('dialog');
async function setTime(page, label, value) {
  const [hh, mm] = value.split(':');
  for (const [part, v] of [['jam', hh], ['menit', mm]]) {
    await dialog(page).getByRole('combobox', { name: `${label} ${part}` }).click();
    await page.getByRole('option', { name: v, exact: true }).click();
  }
}
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

async function openCustomers(page, tab) {
  await page.goto('/admin');
  await page.getByRole('navigation').getByRole('button', { name: 'Pelanggan' }).filter({ visible: true }).click();
  if (tab) await page.getByRole('tab', { name: tab }).click();
}

const test = base.extend({
  /** An order whose proof was uploaded through the real student endpoint; the browser is then signed in as admin. */
  paidOrder: async ({ db, customer, context, signIn }, use) => {
    const { user } = await customer();
    const { rows: [pack] } = await db.query("SELECT * FROM packages WHERE code = 'E2E_PAGI'");
    const sub = await makeSubscription(db, { customer: user, pack });
    await signIn(user);
    const response = await context.request.put(`/api/v1/student/subscriptions/${sub.id}/proof`, { data: PIXEL, headers: { 'Content-Type': 'image/png' } });
    expect(response.status(), await response.text()).toBe(200);
    const { rows: [admin] } = await db.query("SELECT * FROM users WHERE role = 'ADMIN' LIMIT 1");
    await signIn(admin);
    const status = async () => (await db.query(`SELECT s.status, p.payment_status, p.reject_reason,
      (SELECT count(*)::int FROM catering_deliveries d WHERE d.subscription_id = s.id AND d.status = 'SCHEDULED') AS meals
      FROM subscriptions s JOIN subscription_payments p ON p.subscription_id = s.id WHERE s.id = $1`, [sub.id])).rows[0];
    await use({ user, sub, status });
  },
});

const orderCard = (page, sub) => page.locator(`#payment-${sub.id}`);

test('a payment proof is checked and approved, and the meals are scheduled', async ({ page, paidOrder: { sub, status } }) => {
  await openCustomers(page, /^Langganan/);
  await noHorizontalOverflow(page);
  await orderCard(page, sub).getByRole('button', { name: 'Periksa bukti transfer' }).click();
  const proof = dialog(page).getByAltText('Bukti pembayaran pelanggan');
  await expect.poll(() => proof.evaluate((img) => img.naturalWidth), { message: 'the proof image did not load' }).toBeGreaterThan(0);
  await dialog(page).getByRole('button', { name: 'Tutup dialog' }).click();
  await orderCard(page, sub).getByRole('button', { name: 'Aktifkan 6 Porsi' }).click();
  await dialog(page).getByRole('button', { name: 'Aktifkan 6 porsi' }).click();
  await expect(orderCard(page, sub)).toHaveCount(0);
  await expect(dialog(page)).toHaveCount(0);
  expect(await status()).toEqual({ status: 'ACTIVE', payment_status: 'VERIFIED', reject_reason: null, meals: 6 });
});

test('asking for a new proof needs a reason and keeps the order open; refusing closes it', async ({ page, paidOrder: { sub, status } }) => {
  await openCustomers(page, /^Langganan/);
  await orderCard(page, sub).getByRole('button', { name: 'Tolak' }).click();
  await expect(dialog(page).getByRole('button', { name: 'Minta bukti baru' })).toBeDisabled();
  await dialog(page).getByLabel(/^Alasan/).fill('Nominal tidak terbaca');
  await dialog(page).getByRole('button', { name: 'Minta bukti baru' }).click();
  await expect(orderCard(page, sub)).toContainText('Menunggu unggahan ulang');
  expect(await status()).toEqual({ status: 'PENDING_PAYMENT', payment_status: 'REJECTED', reject_reason: 'Nominal tidak terbaca', meals: 0 });
  await orderCard(page, sub).getByRole('button', { name: 'Tolak' }).click();
  await dialog(page).getByLabel('Izinkan unggah ulang').uncheck();
  await dialog(page).getByRole('button', { name: 'Ya, Tolak Pengajuan' }).click();
  await expect(orderCard(page, sub)).toHaveCount(0);
  expect((await status()).status).toBe('CANCELLED');
});

test('the WhatsApp alert link opens exactly that proof after signing in', async ({ page, paidOrder: { sub, user } }) => {
  await page.goto(`/admin#proof=${sub.id}`);
  await expect(dialog(page).getByRole('heading', { name: 'Bukti pembayaran' })).toBeVisible();
  await expect(dialog(page)).toContainText(user.full_name);
  await dialog(page).getByRole('button', { name: 'Tutup dialog' }).click();
  await expect(page).toHaveURL('/admin?tab=customers&sub=subscriptions');
  await expect(orderCard(page, sub)).toBeVisible();
  await page.reload();
  await expect(orderCard(page, sub)).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
});

test('a customer is added, found by search and edited; a duplicate number is explained in the form', async ({ page, db, admin, health }) => {
  health.allow(/^409 POST \/api\/v1\/admin\/customers$/);
  const [name, phone] = [uniqueName(), nextPhone()];
  await openCustomers(page);
  for (const expected of ['saved', 'duplicate']) {
    await page.getByRole('button', { name: 'Tambah Pelanggan' }).click();
    await dialog(page).getByLabel('Nama Lengkap').fill(name);
    await dialog(page).getByLabel(/^Nomor WhatsApp/).fill(`0${phone.slice(2)}`);
    await dialog(page).getByRole('button', { name: 'Simpan Pelanggan' }).click();
    if (expected === 'saved') await expect(dialog(page)).toHaveCount(0);
    else await expect(dialog(page).getByRole('alert')).toHaveText('Nomor WhatsApp sudah terdaftar.');
  }
  await dialog(page).getByRole('button', { name: 'Batal' }).click();
  await page.getByLabel(/^Cari nama/).fill(phone);
  await expect(page.getByRole('region', { name: 'Daftar pelanggan' }).getByRole('listitem')).toHaveCount(1);
  await page.getByRole('button', { name: `Edit ${name}` }).click();
  await dialog(page).getByLabel('Lorong / Kamar / Loker').fill('Lorong 2, Kamar 22');
  await dialog(page).getByRole('button', { name: 'Simpan Perubahan' }).click();
  await expect(dialog(page)).toHaveCount(0);
  const row = page.getByRole('region', { name: 'Daftar pelanggan' }).getByRole('listitem');
  await expect(row).toContainText(phone);
  await expect(row).toContainText('Lorong 2, Kamar 22');
  const { rows } = await db.query('SELECT full_name, room_detail FROM users WHERE phone = $1', [phone]);
  expect(rows).toEqual([{ full_name: name, room_detail: 'Lorong 2, Kamar 22' }]);
});

test('an allergy can be recorded for a customer with a long home address', async ({ page, db, admin, customer }) => {
  const address = 'Jl. Raya Dramaga No. 45, RT 02/RW 05, Kelurahan Babakan, Kecamatan Dramaga | Patokan: Pagar hitam';
  const { user } = await customer({ dorm_cluster: 'Perumahan Dramaga Asri', room_detail: address });
  await openCustomers(page);
  await page.getByRole('button', { name: `Edit ${user.full_name}` }).click();
  await dialog(page).getByLabel('Tambah alergi').click();
  await page.getByRole('option', { name: 'Kacang', exact: true }).click();
  await dialog(page).getByRole('button', { name: 'Simpan Perubahan' }).click();
  await expect(dialog(page)).toHaveCount(0);
  const { rows: [saved] } = await db.query('SELECT allergens, room_detail, dorm_cluster FROM users WHERE id = $1', [user.id]);
  expect(saved).toEqual({ allergens: ['kacang'], room_detail: address, dorm_cluster: 'Perumahan Dramaga Asri' });
});

test('forecast and skip charts draw the seeded data and are labelled as simulation', async ({ page, admin }) => {
  await openCustomers(page, 'Prediksi');
  const forecast = page.getByRole('region', { name: 'Perkiraan Porsi Masak' });
  await expect(forecast.getByText('Data Contoh (Simulasi)').first()).toBeVisible();
  // 7 seeded days with two bars; Sunday has none.
  await expect.poll(() => forecast.locator('.recharts-bar-rectangle').count(), { message: 'the forecast chart has no bars' }).toBeGreaterThanOrEqual(12);
  const total = forecast.getByText('Total periode').locator('xpath=ancestor::div[2]/p[1]');
  const all = await total.textContent();
  await forecast.getByLabel('Lokasi perkiraan').click();
  await page.getByRole('option', { name: 'Kost', exact: true }).click();
  await expect(total).not.toHaveText(all);
  const skips = page.locator('[aria-labelledby="ds-skip-title"]');
  await expect(skips.locator('.recharts-bar-rectangle').first()).toBeVisible();
  await expect(skips.getByText(/^10,70%$|^8,52%$|^\d+,\d\d%$/).first()).toBeVisible();
  await noHorizontalOverflow(page);
});

test.describe('bot settings', () => {
  const open = async (page) => {
    await page.goto('/admin');
    await page.getByRole('navigation').getByRole('button', { name: 'Pengaturan' }).filter({ visible: true }).click();
  };
  test.beforeEach(({ db }) => db.query("UPDATE app_config SET value = '[]' WHERE key = 'bot_schedule'"));

  test('FAQ draft preview, editing, disabling and removal survive settings reloads', async ({ page, admin, db }) => {
    await db.query("DELETE FROM app_config WHERE key = 'bot_faqs'");
    await open(page);
    const button = name => page.getByRole('button', { name, exact: true });
    const question = 'Bagaimana cara mengambil pesanan?';
    await button('Tambah FAQ').click();
    await page.getByLabel('Judul', { exact: true }).fill('Pengambilan');
    await page.getByLabel('Pertanyaan pelanggan').fill(question);
    await page.getByLabel('Jawaban atau kebijakan').fill('Ambil di loker.');
    await page.getByLabel('Uji jawaban bot').fill(question);
    await button('Uji jawaban').click();
    await expect(page.locator('.faq-result')).toContainText('Ambil di loker.');
    expect((await db.query("SELECT key FROM app_config WHERE key = 'bot_faqs'")).rowCount).toBe(0);
    await noHorizontalOverflow(page);
    await button('Simpan FAQ').click();
    await button('Ubah FAQ Pengambilan').click();
    await page.getByLabel('Jawaban atau kebijakan').fill('Ambil di meja depan.');
    await button('Simpan FAQ').click();
    const toggle = page.getByRole('switch', { name: 'Aktifkan FAQ Pengambilan', exact: true });
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await page.reload();
    await expect(page.getByText('Ambil di meja depan.')).toBeVisible();
    await expect(toggle).not.toBeChecked();
    await page.getByLabel('Uji jawaban bot').fill(question);
    await button('Uji jawaban').click();
    await expect(page.locator('.faq-result')).toContainText('Perlu bantuan admin');
    await button('Hapus FAQ Pengambilan').click();
    await button('Ya, hapus').click();
    await expect(toggle).toHaveCount(0);
    await page.reload();
    await expect(button('Ubah FAQ Penggantian lauk')).toBeVisible();
    await expect(toggle).toHaveCount(0);
    await noHorizontalOverflow(page);
  });

  test('a night shift is saved, drawn on the right days, edited and still there after a reload', async ({ page, admin }) => {
    await open(page);
    await page.getByRole('button', { name: 'Tambah Jadwal' }).click();
    await dialog(page).getByLabel('Nama Jadwal').fill('Shift malam');
    await setTime(page, 'Mulai (WIB)', '21:00');
    await setTime(page, 'Selesai (WIB)', '21:00');
    await dialog(page).getByRole('button', { name: 'Simpan Jadwal' }).click();
    await expect(dialog(page).getByRole('alert')).toHaveText('Jam mulai dan jam selesai tidak boleh sama.');
    await setTime(page, 'Selesai (WIB)', '08:00');
    for (const day of ['Senin', 'Selasa', 'Rabu', 'Kamis']) await dialog(page).locator(`button[title="${day}"]`).click();
    await dialog(page).getByRole('button', { name: 'Simpan Jadwal' }).dblclick();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByText('21.00 – 08.00 WIB'), 'a double click must not save the shift twice').toHaveCount(1);
    const weekly = page.locator('ul.sr-only');
    await expect(weekly.locator('li').filter({ hasText: 'Jumat' })).toContainText('21.00–24.00');
    await expect(weekly.locator('li').filter({ hasText: 'Sabtu' })).toContainText('00.00–08.00');
    await expect(weekly.locator('li').filter({ hasText: 'Jumat' })).not.toContainText('00.00–08.00');

    await page.getByRole('button', { name: 'Ubah jadwal Shift malam' }).click();
    await expect(dialog(page).getByRole('heading')).toHaveText('Ubah Jadwal Bot');
    await setTime(page, 'Selesai (WIB)', '07:00');
    await dialog(page).getByRole('button', { name: 'Simpan Jadwal' }).click();
    await page.getByRole('switch', { name: 'Aktifkan jadwal Shift malam' }).click();
    await expect(page.getByRole('switch', { name: 'Aktifkan jadwal Shift malam' })).not.toBeChecked();
    await noHorizontalOverflow(page);
    await open(page);
    await expect(page.getByText('21.00 – 07.00 WIB')).toBeVisible();
    await expect(page.getByRole('switch', { name: 'Aktifkan jadwal Shift malam' })).not.toBeChecked();
    await page.getByRole('button', { name: 'Ubah jadwal Shift malam' }).click();
    await dialog(page).getByRole('button', { name: 'Hapus Jadwal' }).click();
    await dialog(page).getByRole('button', { name: 'Ya, Hapus Jadwal' }).click();
    await expect(page.getByText('21.00 – 07.00 WIB')).toHaveCount(0);
  });

  test('skip cutoff and mode are saved, and a refused save is rolled back on screen', async ({ page, admin, db, health }) => {
    health.allow(/^500 PUT \/api\/v1\/admin\/config$/);
    const { rows: [prev] } = await db.query("SELECT value FROM app_config WHERE key = 'skip_cutoffs'");
    try {
      await open(page);
      await page.getByLabel('Jam Batas Makan Pagi (WIB)').fill('20:30');
      await page.getByRole('button', { name: 'Simpan Batas Waktu' }).click();
      await expect(page.getByText('Tersimpan', { exact: true }).last()).toBeVisible();
      await expect(page.getByRole('radio', { name: 'Manual' })).toBeChecked();
      await page.route('**/api/v1/admin/config', (route) => (route.request().method() === 'PUT'
        ? route.fulfill({ status: 500, json: { error: { code: 'X', message: 'Terjadi kesalahan pada server.', details: {} } } }) : route.fallback()));
      await page.getByRole('radio', { name: 'Selalu' }).click();
      await dialog(page).getByRole('button', { name: 'Ya, Aktifkan Selalu' }).click();
      await expect(dialog(page)).toHaveCount(0);
      await expect(page.getByRole('radio', { name: 'Manual' }), 'the bot is still manual, so the screen must say so').toBeChecked();
      await open(page);
      await expect(page.getByLabel('Jam Batas Makan Pagi (WIB)')).toHaveValue('20:30');
    } finally {
      if (prev) await db.query("UPDATE app_config SET value = $1 WHERE key = 'skip_cutoffs'", [JSON.stringify(prev.value)]);
      else await db.query("DELETE FROM app_config WHERE key = 'skip_cutoffs'");
    }
  });

  test('a connected WhatsApp shows its number, and a real QR code only when the server sent one', async ({ page, admin, control }) => {
    await open(page);
    const card = page.getByRole('region', { name: 'WhatsApp Dapur' });
    await expect(card.getByRole('img')).toHaveCount(0);
    await card.getByRole('button', { name: 'Cek status' }).click();
    await expect(card).toContainText('6281299990000');
    await control('whatsapp', { status: 'SCAN_QR_CODE', me_phone: null });
    try {
      await card.getByRole('button', { name: 'Cek status' }).click();
      await card.getByLabel(/^Nomor WhatsApp Dapur/).fill('081299990000');
      await card.getByRole('button', { name: 'Minta Kode Tautan' }).click();
      await expect(card.getByText('E2E1-CODE')).toBeVisible();
      await card.getByRole('tab', { name: 'Scan QR' }).click();
      await expect(card.getByAltText('Kode QR WhatsApp WAHA')).toBeVisible();
    } finally {
      await control('whatsapp', { status: 'WORKING', me_phone: '6281299990000' });
    }
  });
});

test('with the AI service down the kitchen keeps working by hand, and the WhatsApp card says it is unreachable', async ({ page, control, health, customer, paidOrder: { sub, status } }) => {
  health.allow(/^503 (GET|POST) \/api\/v1\/admin\/wa\//);
  const date = serviceDay(230);
  const eater = await customer({ meals: [[date, 'morning']] });
  await control('ae', { up: false });
  try {
    await openCustomers(page, /^Langganan/);
    await orderCard(page, sub).getByRole('button', { name: 'Aktifkan 6 Porsi' }).click();
    await dialog(page).getByRole('button', { name: 'Aktifkan 6 porsi' }).click();
    await expect(orderCard(page, sub)).toHaveCount(0);
    expect((await status()).meals).toBe(6);

    const nav = (name) => page.getByRole('navigation').getByRole('button', { name }).filter({ visible: true });
    await nav('Daftar Masak').click();
    await selectManifestDate(page, date);
    await page.getByRole('tab', { name: 'Pagi' }).click();
    await page.getByRole('button', { name: eater.user.full_name }).click();
    await dialog(page).getByRole('radio', { name: /^Skip/ }).click();
    await dialog(page).getByRole('button', { name: 'Simpan Status' }).click();
    await expect(dialog(page)).toHaveCount(0);
    expect((await eater.current())[0].status).toBe('SKIPPED');

    await nav('Pengaturan').click();
    const card = page.getByRole('region', { name: 'WhatsApp Dapur' });
    await card.getByRole('button', { name: 'Cek status' }).click();
    await expect(page.getByText('Layanan AE tidak tersedia.').first()).toBeVisible();
    await expect(page.getByText('Status WAHA diperbarui.')).toHaveCount(0);
    await expect(card.getByRole('img'), 'never show a QR code that cannot be scanned').toHaveCount(0);
    await card.getByLabel(/^Nomor WhatsApp Dapur/).fill('081299990000');
    await card.getByRole('button', { name: 'Minta Kode Tautan' }).click();
    await expect(card.getByRole('alert')).toHaveText('Layanan AE tidak tersedia.');
  } finally {
    await control('ae', { up: true });
  }
});

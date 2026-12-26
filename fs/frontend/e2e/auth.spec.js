import { nextPhone } from '../../backend/test-support/harness.js';
import { ADMIN, expect, PASSWORD, serviceDay, test, uniqueName } from './fixtures.js';

// A fresh API process per project: its in-memory limits allow only ten OTP requests per address in 15 minutes.
test.beforeAll(({ control }) => control('api', { up: true }));

const local = (phone) => `0${phone.slice(2, 5)}-${phone.slice(5, 9)}-${phone.slice(9)}`; // the way people type it
const dialog = (page) => page.getByRole('dialog');

async function latestOtp(control, phone) {
  const texts = await control('sent', { phone });
  const code = texts.at(-1)?.match(/Kode OTP Namirims: (\d{6})/)?.[1];
  expect(code, `no OTP was sent to ${phone}; messages: ${JSON.stringify(texts)}`).toBeTruthy();
  return code;
}

async function requestOtp(page, phone) {
  await dialog(page).getByLabel('Nomor WhatsApp').fill(local(phone));
  await dialog(page).getByRole('button', { name: 'Kirim OTP' }).click();
}

async function openRegister(page) {
  await page.goto('/order');
  await page.getByRole('button', { name: 'Daftar' }).click();
  await expect(dialog(page).getByRole('heading', { name: 'Daftar Akun Mahasiswa' })).toBeVisible();
}

test('a new student signs up with the WhatsApp code, stays signed in after reload, and signs out', async ({ page, control, db }) => {
  const phone = nextPhone();
  const name = uniqueName();
  await openRegister(page);
  await dialog(page).getByLabel('Nama Lengkap').fill(name);
  await requestOtp(page, phone);
  await expect(dialog(page).getByRole('status')).toHaveText('Masukkan kode dari WhatsApp dalam 5 menit.');
  await expect(dialog(page).getByRole('button', { name: /Ulang \d+ dtk/ })).toBeDisabled();
  await dialog(page).getByLabel('Kode WhatsApp (6 digit)').fill(await latestOtp(control, phone));
  await dialog(page).getByLabel('Kata Sandi').fill(PASSWORD);
  await dialog(page).getByRole('button', { name: 'Verifikasi & Daftar' }).click();
  await expect(page.getByRole('heading', { name: `Halo, ${name}!` })).toBeVisible();
  const { rows: [user] } = await db.query('SELECT role, phone_verified FROM users WHERE phone = $1', [phone]);
  expect(user).toEqual({ role: 'STUDENT', phone_verified: true });

  await page.reload();
  await expect(page.getByRole('heading', { name: `Halo, ${name}!` })).toBeVisible();
  await page.getByRole('tab', { name: 'Profil & Alergi' }).click();
  await page.getByRole('button', { name: 'Keluar' }).click();
  await expect(page).toHaveURL('/');
  await page.goto('/order');
  await expect(page.getByRole('heading', { name: 'Masuk ke Namirims' })).toBeVisible();
});

test('a wrong code is explained, keeps the form, and the right code still works', async ({ page, control, health }) => {
  health.allow(/^400 POST \/api\/v1\/auth\/register$/);
  const phone = nextPhone();
  const name = uniqueName();
  await openRegister(page);
  await dialog(page).getByLabel('Nama Lengkap').fill(name);
  await requestOtp(page, phone);
  await expect(dialog(page).getByRole('status')).toBeVisible();
  const code = await latestOtp(control, phone);
  await dialog(page).getByLabel('Kode WhatsApp (6 digit)').fill(code === '123456' ? '654321' : '123456');
  await dialog(page).getByLabel('Kata Sandi').fill(PASSWORD);
  await dialog(page).getByRole('button', { name: 'Verifikasi & Daftar' }).click();
  await expect(dialog(page).getByRole('alert')).toHaveText('OTP tidak valid atau kedaluwarsa.');
  await expect(dialog(page).getByLabel('Nama Lengkap')).toHaveValue(name);
  await dialog(page).getByLabel('Kode WhatsApp (6 digit)').fill(code);
  await dialog(page).getByRole('button', { name: 'Verifikasi & Daftar' }).click();
  await expect(page.getByRole('heading', { name: `Halo, ${name}!` })).toBeVisible();
});

test('asking for a second code within a minute tells the student to wait', async ({ page, health }) => {
  health.allow(/^429 POST \/api\/v1\/auth\/otp\/request$/);
  const phone = nextPhone();
  await openRegister(page);
  await requestOtp(page, phone);
  await expect(dialog(page).getByRole('status')).toBeVisible();
  await openRegister(page); // reloading clears the countdown in the browser, not the limit on the server
  await requestOtp(page, phone);
  await expect(dialog(page).getByRole('alert')).toHaveText('Terlalu banyak percobaan. Tunggu sebentar sebelum mencoba lagi.');
});

test('a forgotten password is replaced: the new one works and the old one stops working', async ({ page, control, customer, health }) => {
  health.allow(/^401 POST \/api\/v1\/auth\/login$/);
  const { user } = await customer();
  await page.goto('/order');
  await page.getByRole('button', { name: 'Masuk dengan nomor WhatsApp' }).click();
  await dialog(page).getByRole('button', { name: 'Lupa Sandi' }).click();
  await requestOtp(page, user.phone);
  await expect(dialog(page).getByRole('status')).toBeVisible();
  await dialog(page).getByLabel('Kode WhatsApp (6 digit)').fill(await latestOtp(control, user.phone));
  await dialog(page).getByLabel('Kata Sandi Baru').fill('sandi-yang-baru');
  await dialog(page).getByRole('button', { name: 'Simpan Kata Sandi Baru' }).click();
  await expect(dialog(page).getByRole('status')).toHaveText('Kata sandi berhasil diperbarui. Silakan masuk kembali.');
  await dialog(page).getByLabel('Kata Sandi').fill(PASSWORD);
  await dialog(page).getByRole('button', { name: 'Masuk' }).last().click();
  await expect(dialog(page).getByRole('alert')).toHaveText('Nomor atau kata sandi salah.');
  await dialog(page).getByLabel('Kata Sandi').fill('sandi-yang-baru');
  await dialog(page).getByRole('button', { name: 'Masuk' }).last().click();
  await expect(page.getByRole('heading', { name: `Halo, ${user.full_name}!` })).toBeVisible();
});

test('when WhatsApp is down, sign-up says so instead of waiting for a code that never comes', async ({ page, control, health }) => {
  health.allow(/^503 POST \/api\/v1\/auth\/otp\/request$/);
  await control('ae', { up: false });
  try {
    await openRegister(page);
    await requestOtp(page, nextPhone());
    await expect(dialog(page).getByRole('alert')).toHaveText('Layanan akun sedang terganggu. Coba lagi dalam beberapa menit.');
  } finally {
    await control('ae', { up: true });
  }
});

test('an admin signing in on the student page lands in the kitchen portal, and a double click signs in once', async ({ page }) => {
  let logins = 0;
  page.on('request', (request) => { if (request.url().endsWith('/auth/login')) logins += 1; });
  await page.goto('/order');
  await page.getByRole('button', { name: 'Masuk sebagai Admin' }).click();
  await dialog(page).getByLabel('Nomor WhatsApp').fill(ADMIN.phone);
  await dialog(page).getByLabel('Kata Sandi').fill(ADMIN.password);
  await dialog(page).getByRole('button', { name: 'Masuk', exact: true }).last().dblclick();
  await expect(page).toHaveURL('/admin');
  await expect(page.getByRole('region', { name: 'Total porsi disetujui hari ini' })).toBeVisible();
  expect(logins).toBe(1);
});

test('a student whose session expired is asked to sign in again and returns to the same page', async ({ page, context, customer, signIn, health }) => {
  health.allow(/^401 POST \/api\/v1\/student\/skips$/);
  const { user } = await customer({ meals: [[serviceDay(3), 'morning'], [serviceDay(5), 'morning']] });
  await signIn(user);
  await page.goto('/order');
  await expect(page.getByRole('button', { name: 'Skip Sesi' })).toHaveCount(2);
  await context.clearCookies();
  await page.getByRole('button', { name: 'Skip Sesi' }).first().click();
  await expect(page.getByRole('heading', { name: 'Masuk ke Namirims' })).toBeVisible();
  await expect(page.getByText('Sesimu berakhir. Silakan masuk lagi.')).toBeVisible();
  await page.getByRole('button', { name: 'Masuk dengan nomor WhatsApp' }).click();
  await dialog(page).getByLabel('Nomor WhatsApp').fill(user.phone);
  await dialog(page).getByLabel('Kata Sandi').fill(PASSWORD);
  await dialog(page).getByRole('button', { name: 'Masuk', exact: true }).last().click();
  await expect(page.getByRole('button', { name: 'Skip Sesi' })).toHaveCount(2);
});

test.describe('Google sign-in', () => {
  const config = '**/api/v1/auth/google/config';

  test('is hidden without any error when the kitchen has not configured it', async ({ page }) => {
    const answered = page.waitForResponse(config);
    await page.goto('/order');
    expect(await (await answered).json()).toEqual({ client_id: null, nonce: null });
    await expect(page.getByText('Memuat Google…')).toHaveCount(0);
    await expect(page.getByText(/Google/)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Masuk dengan nomor WhatsApp' })).toBeEnabled();
  });

  test('failing to load points to WhatsApp and can be retried', async ({ page, health }) => {
    health.allow(/^503 GET \/api\/v1\/auth\/google\/config$/);
    await page.route(config, (route) => route.fulfill({ status: 503, json: { error: { code: 'X', message: 'x', details: {} } } }));
    await page.goto('/order');
    await expect(page.getByRole('alert')).toHaveText('Google belum bisa diakses. Kamu tetap bisa masuk dengan nomor WhatsApp.');
    await page.unroute(config);
    await page.getByRole('button', { name: 'Coba lagi dengan Google' }).click();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('blocked by the network or an ad blocker leaves WhatsApp sign-in usable', async ({ page, health }) => {
    health.allow(/^external request https:\/\/accounts\.google\.com\/gsi\/client/);
    await page.route(config, (route) => route.fulfill({ json: { client_id: 'test.apps.googleusercontent.com', nonce: 'n' } }));
    await page.goto('/order');
    await expect(page.getByRole('alert')).toContainText('masuk dengan nomor WhatsApp');
    await page.getByRole('button', { name: 'Masuk dengan nomor WhatsApp' }).click();
    await expect(dialog(page)).toBeVisible();
  });
});

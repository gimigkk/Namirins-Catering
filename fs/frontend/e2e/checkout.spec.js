import { randomBytes } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { crc32 } from './png.js';
import { addDays, expect, makeSubscription, noHorizontalOverflow, serviceDay, test } from './fixtures.js';
import { todayWib } from '../../backend/src/services/wib.js';

/** A valid RGB PNG. Random pixels do not compress, which is how a real multi-megabyte camera photo behaves. */
function png(width, height) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const frame = Buffer.alloc(8);
    frame.writeUInt32BE(data.length);
    frame.writeUInt32BE(crc32(body), 4);
    return Buffer.concat([frame.subarray(0, 4), body, frame.subarray(4)]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header.set([8, 2], 8);
  const pixels = randomBytes(height * (width * 3 + 1));
  for (let row = 0; row < height; row += 1) pixels[row * (width * 3 + 1)] = 0;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', deflateSync(pixels, { level: 1 })), chunk('IEND', Buffer.alloc(0))]);
}

const upload = (page, name, mimeType, buffer) => page.locator('input[type=file]').setInputFiles({ name, mimeType, buffer });
const send = (page) => page.getByRole('button', { name: 'Kirim Bukti Pembayaran' });

async function payment(db, customerId) {
  const { rows: [row] } = await db.query(`SELECT s.id, s.status, s.start_date::text, p.payment_status, p.proof_mime, p.proof_size, p.customer_note
    FROM subscriptions s LEFT JOIN subscription_payments p ON p.subscription_id = s.id WHERE s.customer_id = $1 ORDER BY s.created_at DESC LIMIT 1`, [customerId]);
  return row;
}

async function openCheckout(page, db, user) {
  const { rows: [pack] } = await db.query("SELECT * FROM packages WHERE code = 'E2E_PAGI'");
  const sub = await makeSubscription(db, { customer: user, pack });
  await page.goto(`/order?checkout=${sub.id}`);
  await expect(page.getByRole('heading', { name: 'Selesaikan pembayaran' })).toBeVisible();
  return sub;
}

test('a student orders a package, gives a custom address, and sends the payment proof', async ({ page, db, customer, signIn }) => {
  const { user } = await customer({ dorm_cluster: 'UNASSIGNED', room_detail: null });
  await signIn(user);
  await page.goto('/order?pkg=E2E_LENGKAP');
  const chosen = page.locator('.package-selected');
  await expect(chosen).toContainText('Paket pilihanmu');
  await chosen.getByRole('button', { name: 'Pilih Paket' }).click();
  await expect(page).toHaveURL(/\/order\?checkout=/);
  await expect(page.getByText('Rp180.000', { exact: true })).toBeVisible();
  await expect(page.getByText('(Rp15.000/porsi)')).toBeVisible();
  await noHorizontalOverflow(page);

  await upload(page, 'bukti.png', 'image/png', png(40, 60));
  await expect(page.getByAltText('Pratinjau bukti pembayaran')).toBeVisible();
  await expect(send(page), 'a proof without an address cannot be delivered to').toBeDisabled();

  await page.getByLabel('Klaster Pengantaran').click();
  await page.getByRole('option', { name: 'Lainnya (isi alamat lengkap)', exact: true }).click();
  await page.getByLabel('Nama Area / Tempat').fill('Perumahan Dramaga Asri');
  await expect(send(page)).toBeDisabled();
  await page.getByLabel('Alamat Lengkap').fill('Jl. Melati No. 7, RT 02/RW 05');
  await page.getByLabel('Patokan Lokasi (opsional)').fill('Pagar hitam');
  await page.getByLabel('Catatan untuk dapur').fill('Tanpa bawang');
  await page.getByLabel('Tambah alergi').click();
  await page.getByRole('option', { name: 'Udang', exact: true }).click();
  await page.getByLabel('Catatan untuk admin (opsional)').fill('A.n. Budi, GoPay');
  await send(page).click();
  await expect(page.getByText('Bukti tersimpan dan masuk antrean verifikasi admin.')).toBeVisible();
  await expect(page.getByText('Bukti pembayaran diterima')).toBeVisible();
  expect(await payment(db, user.id)).toMatchObject({ status: 'PENDING_PAYMENT', payment_status: 'SUBMITTED', proof_mime: 'image/png', customer_note: 'A.n. Budi, GoPay' });

  await page.reload();
  await page.getByRole('button', { name: 'Ubah', exact: true }).click();
  await expect(page.getByLabel('Klaster Pengantaran')).toHaveText('Lainnya (isi alamat lengkap)');
  await expect(page.locator('.ui-select-native-proxy')).toHaveValue('__OTHER__');
  await expect(page.getByLabel('Nama Area / Tempat')).toHaveValue('Perumahan Dramaga Asri');
  await expect(page.getByLabel('Alamat Lengkap')).toHaveValue('Jl. Melati No. 7, RT 02/RW 05');
  await expect(page.getByLabel('Patokan Lokasi (opsional)')).toHaveValue('Pagar hitam');
  await expect(page.getByLabel('Catatan untuk dapur')).toHaveValue('Tanpa bawang');
  const proof = page.getByAltText('Bukti pembayaran yang diunggah');
  await expect(proof).toBeVisible();
  expect(await proof.evaluate((img) => [img.naturalWidth, img.naturalHeight])).toEqual([40, 60]);
});

test('a file that is not a photo is refused in the browser, and disguised content is refused by the server', async ({ page, db, customer, signIn, health }) => {
  health.allow(/^400 PUT \/api\/v1\/student\/subscriptions\/.+\/proof$/);
  const { user } = await customer();
  await signIn(user);
  await openCheckout(page, db, user);
  await upload(page, 'bukti.pdf', 'application/pdf', Buffer.from('%PDF-1.7'));
  await expect(page.getByRole('alert')).toHaveText('Gunakan foto berformat JPG, PNG, atau WebP.');
  await expect(send(page)).toBeDisabled();
  await upload(page, 'palsu.png', 'image/png', Buffer.from('this text only pretends to be a PNG file'));
  await send(page).click();
  await expect(page.getByRole('alert')).toHaveText('Format gambar tidak valid. Gunakan foto JPG, PNG, atau WebP.');
  await expect(send(page), 'the student can try another photo').toBeEnabled();
  expect((await payment(db, user.id)).proof_size).toBeNull();
});

test('a photo above the 3 MB limit is compressed and accepted', async ({ page, db, customer, signIn }) => {
  const { user } = await customer();
  await signIn(user);
  await openCheckout(page, db, user);
  const photo = png(1500, 1200);
  expect(photo.length).toBeGreaterThan(3 * 1024 * 1024);
  await upload(page, 'kamera.png', 'image/png', photo);
  await expect(page.getByText(/Siap dikirim/)).toBeVisible();
  await send(page).click();
  await expect(page.getByText('Bukti pembayaran diterima')).toBeVisible();
  const saved = await payment(db, user.id);
  expect([saved.payment_status, saved.proof_mime]).toEqual(['SUBMITTED', 'image/jpeg']);
  expect(saved.proof_size).toBeLessThanOrEqual(3 * 1024 * 1024);
});

test('sending twice in a hurry uploads one proof', async ({ page, db, customer, signIn }) => {
  const { user } = await customer();
  await signIn(user);
  await openCheckout(page, db, user);
  let uploads = 0;
  page.on('request', (request) => { if (request.method() === 'PUT') uploads += 1; });
  await upload(page, 'bukti.png', 'image/png', png(20, 20));
  await send(page).dblclick();
  await expect(page.getByText('Bukti pembayaran diterima')).toBeVisible();
  expect(uploads).toBe(1);
});

test('the start date can move within 30 days and an impossible date is put back', async ({ page, db, customer, signIn, health }) => {
  health.allow(/^400 PATCH .*checkout$/);
  const { user } = await customer();
  await signIn(user);
  await openCheckout(page, db, user);
  const start = page.getByLabel('Tanggal mulai');
  const next = serviceDay(5);
  await start.fill(next);
  await expect(page.getByText('Tanggal mulai diperbarui.')).toBeVisible();
  expect((await payment(db, user.id)).start_date).toBe(next);
  await start.fill(addDays(todayWib(), 45));
  await expect(page.getByRole('alert')).toContainText('Tanggal mulai harus antara');
  await expect(start).toHaveValue(next);
});

test('a rejected proof shows the reason and accepts a replacement', async ({ page, db, customer, signIn }) => {
  const { user } = await customer();
  await signIn(user);
  const sub = await openCheckout(page, db, user);
  await upload(page, 'buram.png', 'image/png', png(20, 20));
  await send(page).click();
  await expect(page.getByText('Bukti pembayaran diterima')).toBeVisible();
  await db.query("UPDATE subscription_payments SET payment_status = 'REJECTED', reject_reason = 'Nominal tidak terbaca' WHERE subscription_id = $1", [sub.id]);
  await page.goto('/order');
  await expect(page.getByText('Perlu unggah ulang bukti')).toBeVisible();
  await page.getByRole('button', { name: 'Lanjutkan checkout' }).click();
  await expect(page.getByText('Nominal tidak terbaca')).toBeVisible();
  await upload(page, 'jelas.png', 'image/png', png(30, 30));
  await send(page).click();
  await expect(page.getByText('Bukti pembayaran diterima')).toBeVisible();
  expect((await payment(db, user.id)).payment_status).toBe('SUBMITTED');
});

test('a student can cancel an unpaid order and is told so', async ({ page, db, customer, signIn }) => {
  const { user } = await customer();
  await signIn(user);
  await openCheckout(page, db, user);
  await page.getByRole('button', { name: 'Batalkan pesanan' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Ya, Batalkan Pesanan' }).click();
  await expect(page.getByText('Pesanan berhasil dibatalkan.')).toBeVisible();
  await expect(page).toHaveURL('/order');
  expect((await payment(db, user.id)).status).toBe('CANCELLED');
});

test('a cancelled order is reported as cancelled even when the connection drops right after', async ({ page, db, customer, signIn, health }) => {
  health.allow(/^502 GET \/api\/v1\/student\/dashboard$/);
  const { user } = await customer();
  await signIn(user);
  await openCheckout(page, db, user);
  await page.route('**/api/v1/student/dashboard', (route) => route.fulfill({ status: 502, body: '' }));
  await page.getByRole('button', { name: 'Batalkan pesanan' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Ya, Batalkan Pesanan' }).click();
  await expect(page.getByText('Pesanan berhasil dibatalkan.')).toBeVisible();
  expect((await payment(db, user.id)).status).toBe('CANCELLED');
});

test('another customer cannot open this checkout or its proof', async ({ page, db, customer, signIn, health }) => {
  health.allow(/^404 GET \/api\/v1\/student\/subscriptions\//);
  const [owner, stranger] = [(await customer()).user, (await customer()).user];
  await signIn(owner);
  const sub = await openCheckout(page, db, owner);
  await signIn(stranger);
  await page.goto(`/order?checkout=${sub.id}`);
  await expect(page.getByRole('alert')).toContainText('Pesanan tidak ditemukan.');
  expect((await page.request.get(`/api/v1/student/subscriptions/${sub.id}/proof`)).status()).toBe(404);
});

test('saved delivery details are compact, editable and retained when replacing proof', async ({ page, db, customer, signIn }) => {
  const { user } = await customer({ allergens: ['udang'] });
  await signIn(user);
  const sub = await openCheckout(page, db, user);
  await expect(page.getByText('Alergi: udang')).toBeVisible();
  const name = page.getByLabel('Nama Lengkap');
  await expect(name).toBeHidden();
  await page.getByRole('button', { name: 'Ubah', exact: true }).click();
  await expect(name).toBeFocused();
  await expect(name).toHaveValue(user.full_name);
  await page.getByLabel('Catatan untuk dapur').fill('Tanpa cabai');
  await page.getByRole('button', { name: 'Simpan Detail' }).click();
  await expect(name).toBeHidden();
  await expect(page.getByRole('button', { name: 'Ubah', exact: true })).toBeFocused();
  await expect(page.getByText('Tanpa cabai', { exact: true })).toBeVisible();
  await upload(page, 'bukti.png', 'image/png', png(30, 30));
  await send(page).click();
  await expect(page.getByRole('heading', { name: 'Menunggu verifikasi admin' })).toBeFocused();
  await page.getByRole('button', { name: 'Ganti Bukti' }).click();
  await expect(send(page)).toBeDisabled();
  await page.getByRole('button', { name: 'Batal ganti' }).click();
  await expect(page.getByAltText('Bukti pembayaran yang diunggah')).toBeVisible();
  await expect(page.getByText('Tanpa cabai', { exact: true })).toBeVisible();
  expect((await payment(db, user.id)).id).toBe(sub.id);
  await noHorizontalOverflow(page);
});

test('students can cancel a pending order directly from their agenda', async ({ page, db, customer, signIn }) => {
  const { user } = await customer();
  await signIn(user);
  await openCheckout(page, db, user);
  await page.goto('/order');
  const cancel = page.getByRole('button', { name: 'Batalkan pesanan', exact: true });
  await expect(cancel).toBeInViewport();
  await expect(page.getByText(/Portal Dapur|Beranda/)).toHaveCount(0);
  await cancel.click();
  await page.keyboard.press('Escape');
  await expect(cancel).toBeFocused();
  await cancel.click();
  await page.getByRole('button', { name: 'Ya, Batalkan Pesanan' }).click();
  await expect(cancel).toHaveCount(0);
  await expect(page).toHaveURL('/order');
  expect((await payment(db, user.id)).status).toBe('CANCELLED');
});

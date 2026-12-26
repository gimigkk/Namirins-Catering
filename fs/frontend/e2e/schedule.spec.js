import { addDays, expect, longDate, makeDelivery, noHorizontalOverflow, serviceDay, test } from './fixtures.js';
import { todayWib } from '../../backend/src/services/wib.js';

const day = (page, date) => page.locator('.meal-day').filter({ has: page.getByRole('heading', { name: longDate(date), exact: true }) });
const meal = (page, date, name) => day(page, date).getByRole('listitem').filter({ hasText: name });
const statuses = (rows) => rows.map((row) => `${row.delivery_date} ${row.session} ${row.status}`);

test('skipping a meal adds a replacement at the end, and undo puts everything back', async ({ page, customer, signIn }) => {
  const [first, last] = [serviceDay(3), serviceDay(6)];
  const { user, current } = await customer({ meals: [[first, 'morning'], [first, 'afternoon'], [last, 'morning'], [last, 'afternoon']] });
  const before = statuses(await current());
  await signIn(user);
  await page.goto('/order');
  await expect(page.getByText('4 dari 4 porsi tersisa')).toBeVisible();
  await noHorizontalOverflow(page);

  await meal(page, first, 'Makan Pagi').getByRole('button', { name: 'Skip Sesi' }).click();
  await expect(page.getByRole('status')).toHaveText('Sesi dilewati. Porsi pengganti sudah ditambahkan di akhir jadwal.');
  await expect(meal(page, first, 'Makan Pagi')).toContainText('Dilewati');
  await expect(page.getByText('4 dari 4 porsi tersisa'), 'a skip must not cost a meal').toBeVisible();
  const skipped = await current();
  expect(skipped).toHaveLength(5);
  const tail = skipped.at(-1);
  expect(tail.delivery_date > last, `the replacement ${tail.delivery_date} must come after ${last}`).toBe(true);
  await expect(meal(page, tail.delivery_date, 'Makan Pagi')).toContainText('Terjadwal');

  await page.reload();
  await expect(meal(page, first, 'Makan Pagi')).toContainText('Dilewati');
  await meal(page, first, 'Makan Pagi').getByRole('button', { name: 'Batalkan Skip' }).click();
  await expect(page.getByRole('status')).toHaveText('Skip dibatalkan. Sesi makan kembali ke jadwal awal.');
  await expect(day(page, tail.delivery_date)).toHaveCount(0);
  expect(statuses(await current())).toEqual(before);
});

test('meals of a day are listed morning first', async ({ page, customer, signIn }) => {
  const date = serviceDay(3);
  const { user } = await customer({ meals: [[date, 'afternoon'], [date, 'morning']] });
  await signIn(user);
  await page.goto('/order');
  await expect(day(page, date).getByRole('listitem')).toHaveText([/Makan Pagi/, /Makan Sore/]);
});

test('a meal past its cutoff is locked, and the server still refuses when the phone clock is wrong', async ({ page, customer, signIn, health }) => {
  health.allow(/^409 POST \/api\/v1\/student\/skips$/);
  const today = todayWib();
  // Today's morning closed at 21:00 WIB the previous evening (H-1), so it is locked at any hour today.
  const { user, current } = await customer({ meals: [[today, 'morning'], [serviceDay(4), 'morning']] });
  const before = statuses(await current());
  await signIn(user);
  await page.goto('/order');
  const breakfast = meal(page, today, 'Makan Pagi');
  await expect(breakfast).toContainText('Batas skip terlewat');
  await expect(breakfast.getByRole('button', { name: 'Skip Sesi' })).toBeDisabled();

  await page.clock.setFixedTime(new Date(`${addDays(today, -1)}T08:00:00+07:00`));
  await page.reload();
  await expect(breakfast.getByRole('button', { name: 'Skip Sesi' }), 'the browser believes it is yesterday').toBeEnabled();
  await breakfast.getByRole('button', { name: 'Skip Sesi' }).click();
  await expect(page.getByRole('alert')).toHaveText('Batas waktu skip makan pagi (21:00 WIB (H-1)) sudah terlewat.');
  expect(statuses(await current())).toEqual(before);
});

test('a page left open past the cutoff refuses the skip without calling the server', async ({ page, customer, signIn }) => {
  const date = serviceDay(3);
  const { user } = await customer({ meals: [[date, 'afternoon'], [serviceDay(5), 'afternoon']] });
  await signIn(user);
  await page.clock.setFixedTime(new Date(`${date}T11:59:59+07:00`));
  await page.goto('/order');
  const dinner = meal(page, date, 'Makan Sore').getByRole('button', { name: 'Skip Sesi' });
  await expect(dinner).toBeEnabled();
  await page.clock.setFixedTime(new Date(`${date}T12:00:00+07:00`));
  let calls = 0;
  page.on('request', (request) => { if (request.url().includes('/skips')) calls += 1; });
  await dinner.click();
  await expect(page.getByRole('alert')).toHaveText('Batas waktu skip makan sore (12:00 WIB) sudah terlewat.');
  expect(calls).toBe(0);
});

test('a schedule changed elsewhere is refreshed after the conflict instead of offering the same skip again', async ({ page, db, customer, signIn, health }) => {
  health.allow(/^409 POST \/api\/v1\/student\/skips$/);
  const date = serviceDay(3);
  const { user, sub, deliveries } = await customer({ meals: [[date, 'morning'], [serviceDay(5), 'morning']] });
  await signIn(user);
  await page.goto('/order');
  await expect(meal(page, date, 'Makan Pagi')).toContainText('Terjadwal');
  // The kitchen approves the same skip from WhatsApp while this page is open.
  await db.query("UPDATE catering_deliveries SET status = 'SKIPPED', source = 'HITL_WA' WHERE id = $1", [deliveries[0].id]);
  await makeDelivery(db, { sub, date: serviceDay(8), session: 'morning' });
  await meal(page, date, 'Makan Pagi').getByRole('button', { name: 'Skip Sesi' }).click();
  await expect(page.getByRole('alert')).toHaveText('Status pengantaran tidak sesuai.');
  await expect(meal(page, date, 'Makan Pagi')).toContainText('Dilewati');
  await expect(meal(page, serviceDay(8), 'Makan Pagi')).toContainText('Terjadwal');
});

test('a skip that was saved is not reported as failed when only the refresh breaks', async ({ page, customer, signIn, health }) => {
  const date = serviceDay(3);
  const { user, current } = await customer({ meals: [[date, 'morning'], [serviceDay(5), 'morning']] });
  await signIn(user);
  await page.goto('/order');
  await expect(meal(page, date, 'Makan Pagi')).toContainText('Terjadwal');
  health.allow(/ERR_CONNECTION/);
  await page.route('**/api/v1/student/dashboard', (route) => route.abort('connectionreset'));
  await meal(page, date, 'Makan Pagi').getByRole('button', { name: 'Skip Sesi' }).click();
  await expect(page.locator('.student-feedback')).toContainText('Perubahan sudah tersimpan');
  expect((await current())[0].status).toBe('SKIPPED');
});

test.describe('a student travelling in New York', () => {
  test.use({ timezoneId: 'America/New_York' });

  test('sees the same service dates and the kitchen cutoff', async ({ page, customer, signIn }) => {
    const date = serviceDay(3);
    const { user } = await customer({ meals: [[date, 'morning'], [serviceDay(5), 'morning']] });
    await signIn(user);
    // Morning cutoff is 21:00 WIB (H-1); still morning in New York (EST/EDT) when the kitchen closes.
    await page.clock.setFixedTime(new Date(`${addDays(date, -1)}T20:30:00+07:00`));
    await page.goto('/order');
    await expect(meal(page, date, 'Makan Pagi').getByRole('button', { name: 'Skip Sesi' })).toBeEnabled();
    await page.clock.setFixedTime(new Date(`${addDays(date, -1)}T21:00:00+07:00`));
    await page.reload();
    await expect(meal(page, date, 'Makan Pagi').getByRole('button', { name: 'Skip Sesi' })).toBeDisabled();
  });
});

test.describe('profile and dietary notes', () => {
  const open = async (page) => { await page.goto('/order'); await page.getByRole('tab', { name: 'Profil & Alergi' }).click(); };
  const save = (page) => page.getByRole('button', { name: 'Simpan Perubahan Profil' });

  test('allergies can be added, renamed, typed by hand and removed, and survive a reload', async ({ page, db, customer, signIn }) => {
    const { user } = await customer({ allergens: ['telur'], dietary_notes: 'Tidak pedas' });
    await signIn(user);
    await open(page);
    await page.getByLabel('Tambah alergi').click();
    await page.getByRole('option', { name: 'Udang', exact: true }).click();
    await page.getByLabel('Edit alergi telur').click();
    await page.getByRole('option', { name: 'Susu', exact: true }).click();
    await page.getByLabel('Tambah alergi').click();
    await page.getByRole('option', { name: 'Lainnya…', exact: true }).click();
    await page.getByLabel('Alergi lainnya').fill('Jamur');
    await page.getByLabel('Alergi lainnya').press('Enter');
    await expect(page.getByText('jamur', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Hapus udang' }).click();
    await page.getByRole('button', { name: 'Ya, hapus' }).click();
    await page.getByLabel('Catatan untuk dapur').fill('Nasi setengah porsi');
    await save(page).click();
    await expect(page.getByRole('status')).toHaveText('Profil dan catatan pantangan berhasil diperbarui.');
    const { rows: [saved] } = await db.query('SELECT allergens, dietary_notes FROM users WHERE id = $1', [user.id]);
    expect(saved).toEqual({ allergens: ['susu', 'jamur'], dietary_notes: 'Nasi setengah porsi' });
    await open(page);
    await expect(page.getByLabel('Catatan untuk dapur')).toHaveValue('Nasi setengah porsi');
    await expect(page.getByRole('button', { name: /^Hapus / })).toHaveCount(2);
  });

  test('a custom area without a name is not silently saved as the old address', async ({ page, db, customer, signIn }) => {
    const { user } = await customer({ dorm_cluster: 'Asrama IPB', room_detail: 'C1-101' });
    await signIn(user);
    await open(page);
    await page.getByLabel('Klaster Pengantaran').click();
    await page.getByRole('option', { name: 'Lainnya (isi alamat lengkap)', exact: true }).click();
    await page.getByLabel('Alamat Lengkap').fill('Jl. Melati No. 7');
    await save(page).click();
    await expect(page.getByLabel('Nama Area / Tempat')).toBeFocused();
    await expect(page.getByText('berhasil diperbarui')).toHaveCount(0);
    const { rows: [saved] } = await db.query('SELECT dorm_cluster, room_detail FROM users WHERE id = $1', [user.id]);
    expect(saved, 'meals would go to the old building with the new street').toEqual({ dorm_cluster: 'Asrama IPB', room_detail: 'C1-101' });
  });
});

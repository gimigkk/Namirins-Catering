import { expect, noHorizontalOverflow, test } from './fixtures.js';

test('the landing page is readable before JavaScript runs', async ({ request }) => {
  const response = await request.get('/');
  const html = await response.text();
  expect(response.headers()['cache-control']).toBe('no-cache');
  for (const text of ['Katering harian', 'Pilihan <em>Paket</em>', 'Kapan batas waktu skip makan?', '<html lang="id"']) expect(html).toContain(text);
});

test('visitors see real packages and photos, and start an order from there', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('anak IPB');
  await expect(page.locator('#catalog article')).toHaveCount(3);
  await expect(page.getByText('mulai Rp14.000 per porsi')).toBeVisible();
  await noHorizontalOverflow(page);
  await page.getByRole('button', { name: /Lihat semua paket/ }).click();
  await expect(page.locator('#catalog article')).toHaveCount(4);
  await page.getByRole('link', { name: 'Pilih Paket – Paket Lengkap 12' }).click();
  await expect(page).toHaveURL('/order?pkg=E2E_LENGKAP');
  await expect(page.getByRole('heading', { name: 'Lanjutkan pesanan' })).toBeVisible();
  await expect(page.getByText('Paket Lengkap 12 · Rp180.000')).toBeVisible();
});

test('every landing image loads', async ({ page }) => {
  await page.goto('/');
  const images = page.locator('img');
  for (const image of await images.all()) await image.scrollIntoViewIfNeeded();
  await expect.poll(() => images.evaluateAll((all) => all.filter((img) => !(img.complete && img.naturalWidth > 0)).map((img) => img.currentSrc || img.src)),
    { message: 'images without pixels' }).toEqual([]);
});

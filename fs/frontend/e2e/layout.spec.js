// Every main screen on phone, tablet and desktop: readable, reachable by keyboard, and usable with a screen reader.
import AxeBuilder from '@axe-core/playwright';
import { randomUUID } from 'node:crypto';
import { expect, makeSubscription, noHorizontalOverflow, serviceDay, test } from './fixtures.js';

const tab = (page, name) => page.getByRole('navigation').getByRole('button', { name }).filter({ visible: true });
const dialog = (page) => page.getByRole('dialog');

async function accessible(page, screen) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const blocking = violations.filter(({ impact }) => ['serious', 'critical'].includes(impact))
    .flatMap(({ id, impact, nodes }) => nodes
      // The dark pill is a sibling bubble under the button; axe cannot see it.
      .filter((node) => !(id === 'color-contrast' && node.target.join(' ').includes('.seg-btn')))
      .slice(0, 4).map((node) => `${impact} ${id}: ${node.target.join(' ')} | ${node.failureSummary.split('\n')[1]?.trim()}`));
  expect.soft(blocking, `accessibility of ${screen}`).toEqual([]);
}
async function check(page, screen) {
  await noHorizontalOverflow(page);
  await accessible(page, screen);
}

test('visitors: landing page, sign-in, sign-up and the not-found page', async ({ page, health }) => {
  health.allow(/^404 GET \/tidak-ada$/);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await check(page, 'the landing page');
  await page.goto('/order');
  await expect(page.getByRole('button', { name: 'Masuk dengan nomor WhatsApp' })).toBeVisible();
  await check(page, 'the sign-in page');
  await page.getByRole('button', { name: 'Masuk dengan nomor WhatsApp' }).click();
  await expect(page.getByLabel(/Kata sandi/i).first()).toBeVisible();
  await check(page, 'the WhatsApp sign-in form');
  await page.goto('/tidak-ada');
  await check(page, 'the not-found page');
});

test('students: schedule, packages, profile and checkout', async ({ page, db, customer, signIn }) => {
  const { user } = await customer({ allergens: ['udang'], meals: [[serviceDay(2), 'morning'], [serviceDay(3), 'afternoon', 'SKIPPED'], [serviceDay(5), 'morning']] });
  await signIn(user);
  await page.goto('/order');
  await expect(page.getByText(user.full_name.split(' ')[0]).first()).toBeVisible();
  await check(page, 'the student portal');
  const { rows: [pack] } = await db.query("SELECT * FROM packages WHERE code = 'E2E_PAGI'");
  const sub = await makeSubscription(db, { customer: user, pack });
  await page.goto(`/order?checkout=${sub.id}`);
  await expect(page.getByRole('heading', { name: 'Selesaikan pembayaran' })).toBeVisible();
  await check(page, 'the checkout');
});

test('admins: home, queue, review, cooking list, customers, analytics and settings', async ({ page, admin, customer, internal }) => {
  test.slow(); // eight screens, each scanned
  const date = serviceDay(4);
  const { user } = await customer({ allergens: ['kacang'], meals: [[date, 'morning'], [serviceDay(6), 'morning']] });
  const turn = await internal('/chat/turns', { wamid: `a11y-${randomUUID()}`, chat_key: user.phone, wa_chat_id: `${user.phone}@c.us`, sender_role: 'user', body: 'Skip ya kak', sent_at: new Date().toISOString() });
  await internal('/hitl/ingest', { chat_key: user.phone, wa_chat_id: `${user.phone}@c.us`, last_turn_id: turn.turn_id, mode: 'PASSIVE', model_name: 'e2e-stub', latency_ms: 1,
    decision: { action: 'APPLY_SKIP', target_slots: [{ date, session: 'morning' }], session: 'morning', confidence: 0.9 } });
  await page.goto('/admin');
  await expect(page.getByRole('region', { name: 'Total porsi disetujui hari ini' })).toContainText('porsi');
  await check(page, 'the admin home page');
  await tab(page, 'Antrean').click();
  await check(page, 'the queue');
  await page.getByRole('button', { name: user.full_name }).click();
  await expect(page.getByRole('region', { name: 'Rekaman percakapan WhatsApp' })).toBeVisible();
  await check(page, 'the review page');
  await page.goto('/admin');
  await tab(page, 'Daftar Masak').click();
  await page.getByLabel('Pilih tanggal daftar masak').fill(date);
  await page.getByRole('tab', { name: 'Pagi' }).click(); // after noon the page opens on Sore
  await expect(page.getByRole('region', { name: 'Ringkasan sesi Pagi' })).toContainText('porsi');
  await check(page, 'the cooking list');
  await tab(page, 'Pelanggan').click();
  await expect(page.getByText(user.full_name).first()).toBeVisible();
  await check(page, 'the customer list');
  const tabs = page.getByRole('tab');
  for (let i = 0; i < await tabs.count(); i += 1) {
    const name = (await tabs.nth(i).innerText()).trim();
    await tabs.nth(i).click();
    await check(page, `the customers tab "${name}"`);
  }
  await tab(page, 'Pengaturan').click();
  await check(page, 'the settings');
});

test('a dialog opens, keeps the focus, closes and gives the focus back with the keyboard alone', async ({ page, admin }) => {
  await page.goto('/admin');
  await tab(page, 'Pengaturan').click();
  const opener = page.getByRole('button', { name: 'Tambah Jadwal' });
  await opener.focus();
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeVisible();
  const inside = () => page.evaluate(() => Boolean(document.activeElement.closest('dialog')) || document.activeElement === document.body);
  const visited = new Set();
  for (let i = 0; i < 40; i += 1) {
    await page.keyboard.press('Tab');
    expect(await inside(), 'Tab moved into the page behind the dialog').toBe(true);
    visited.add(await page.evaluate(() => [...document.querySelectorAll('dialog *')].indexOf(document.activeElement)));
  }
  expect(visited.size, 'the keyboard reaches the fields and buttons of the dialog').toBeGreaterThanOrEqual(13); // name, two times, seven days, close, cancel, save
  await accessible(page, 'the schedule dialog');
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(opener, `focus is lost for ${admin.full_name} after closing`).toBeFocused();
});

test('a student signs in with the keyboard alone', async ({ page, customer, health }) => {
  health.allow(/^401 /);
  const { user } = await customer();
  await page.goto('/order');
  const press = async (target) => {
    for (let i = 0; i < 40 && !await target.evaluate((node) => node === document.activeElement); i += 1) await page.keyboard.press('Tab');
    await expect(target).toBeFocused();
  };
  await press(page.getByRole('button', { name: 'Masuk dengan nomor WhatsApp' }));
  await page.keyboard.press('Enter');
  const phone = page.getByLabel(/Nomor WhatsApp/i).first();
  await press(phone);
  await page.keyboard.type(user.phone);
  await press(page.getByLabel(/Kata sandi/i).first());
  await page.keyboard.type('sandi-mahasiswa');
  await page.keyboard.press('Enter');
  await expect(page.getByText(user.full_name.split(' ')[0]).first()).toBeVisible();
});

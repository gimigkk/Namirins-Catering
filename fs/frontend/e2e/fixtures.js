import { createRequire } from 'node:module';
import { test as base, expect } from '@playwright/test';
import { addDays, deliveriesOf, makeDelivery, makePackage, makeSubscription, makeUser } from '../../backend/test-support/harness.js';
import { createPool } from '../../backend/src/db/pool.js';
import { setSession } from '../../backend/src/services/tokens.js';
import { todayWib } from '../../backend/src/services/wib.js';
import { ADMIN } from './stack.js';

const bcrypt = createRequire(new URL('../../backend/package.json', import.meta.url))('bcrypt');

export { ADMIN, addDays, expect, makeDelivery, makeSubscription };
export const PASSWORD = 'sandi-mahasiswa';
const passwordHash = bcrypt.hashSync(PASSWORD, 4);

/** A service date relative to today in WIB. Sundays move on, because packages deliver Monday to Saturday. */
export function serviceDay(offset) {
  const date = addDays(todayWib(), offset);
  return new Date(`${date}T00:00:00Z`).getUTCDay() === 0 ? addDays(date, 1) : date;
}
export const longDate = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('id-ID', {
  weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
});

let sequence = 0;
const FIRST = ['Alya', 'Bima', 'Citra', 'Dewi', 'Eka', 'Fajar', 'Gita', 'Hana'];
export function uniqueName() {
  sequence += 1;
  return `${FIRST[sequence % FIRST.length]} ${Date.now().toString(36)}${sequence}`;
}

export const test = base.extend({
  stack: [async ({}, use) => use(JSON.parse(process.env.E2E_STACK)), { scope: 'worker' }],
  baseURL: async ({ stack }, use) => use(stack.baseUrl),
  db: [async ({ stack }, use) => {
    const pool = createPool(stack.databaseUrl);
    await use(pool);
    await pool.end();
  }, { scope: 'worker' }],

  /** Steer the stub and the API process: control('ae', { up: false }). */
  control: [async ({ stack }, use) => use(async (command, body = {}) => {
    const response = await fetch(`${stack.controlUrl}/${command}`, { method: 'POST', body: JSON.stringify(body) });
    const result = await response.json();
    if (!response.ok) throw new Error(`stack control ${command} failed: ${result.error}`);
    return result;
  }), { scope: 'worker' }],

  /** What ae-api does after a WhatsApp message: private network, internal key. */
  internal: [async ({ stack }, use) => use(async (path, body) => {
    const response = await fetch(`${stack.apiUrl}/internal${path}`, {
      method: 'POST', body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', 'X-Internal-Api-Key': stack.internalApiKey },
    });
    const json = await response.json();
    if (!response.ok) throw new Error(`POST /internal${path} answered ${response.status}: ${JSON.stringify(json)}`);
    return json;
  }), { scope: 'worker' }],

  /** Every page must stay free of errors. A test that provokes one names it: health.allow(/409 POST .*approve/). */
  health: [async ({ context, stack }, use) => {
    const problems = [];
    const allowed = [/^401 GET \/api\/v1\/auth\/me$/];
    const path = (url) => url.replace(stack.baseUrl, '');
    await context.route((url) => url.origin !== stack.baseUrl, (route) => {
      problems.push(`external request ${route.request().url()}`);
      return route.abort();
    });
    context.on('weberror', (error) => problems.push(`page error ${error.error()?.stack ?? error.error()}`));
    context.on('console', (message) => {
      // Failed requests are judged below with their method and status.
      if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) problems.push(`console error ${message.text()}`);
    });
    context.on('response', (response) => {
      if (response.status() >= 400) problems.push(`${response.status()} ${response.request().method()} ${path(response.url())}`);
    });
    await use({ allow: (...patterns) => allowed.push(...patterns), problems });
    const unexpected = problems.filter((problem) => !allowed.some((pattern) => pattern.test(problem)));
    expect(unexpected, 'unexpected browser errors or failed requests').toEqual([]);
  }, { auto: true }],

  /** Skip the login form with the same signed cookie the API issues. The form itself is covered in auth.spec.js. */
  signIn: async ({ context, stack }, use) => use(async (user) => {
    setSession({ cookie: (name, value) => context.addCookies([{ name, value, url: stack.baseUrl, httpOnly: true, sameSite: 'Lax' }]) },
      { nodeEnv: 'production', cookieName: 'namirims_session', jwtSecret: stack.jwtSecret }, user);
  }),

  admin: async ({ db, signIn }, use) => {
    const { rows: [admin] } = await db.query('SELECT * FROM users WHERE phone = $1', [ADMIN.phone]);
    await signIn(admin);
    await use(admin);
  },

  /** A student with an active package; `meals` are [date, session, status?]. */
  customer: async ({ db }, use) => use(async ({ meals = [], ...profile } = {}) => {
    const user = await makeUser(db, { full_name: uniqueName(), password_hash: passwordHash, ...profile });
    if (!meals.length) return { user, deliveries: [] };
    const pack = await makePackage(db, { name: 'Paket Uji', is_active: false });
    const sub = await makeSubscription(db, { customer: user, pack, status: 'ACTIVE', start_date: meals[0][0], total_meals: meals.length });
    for (const [date, session, status] of meals) await makeDelivery(db, { sub, date, session, status });
    return { user, sub, pack, deliveries: await deliveriesOf(db, { sub }), current: () => deliveriesOf(db, { sub }) };
  }),
});

export async function selectManifestDate(page, dateIso) {
  const trigger = page.getByRole('button', { name: /^Pilih tanggal, / });
  if ((await trigger.getAttribute('data-value')) === dateIso) return;
  await trigger.click();
  const grid = page.getByRole('grid', { name: 'Kalender' });
  await expect(grid).toBeVisible();
  const targetMonth = dateIso.slice(0, 7);
  for (let i = 0; i < 24; i += 1) {
    const currentMonth = await grid.getAttribute('data-month');
    if (currentMonth === targetMonth) break;
    const navName = currentMonth < targetMonth ? 'Bulan berikutnya' : 'Bulan sebelumnya';
    await page.getByRole('button', { name: navName }).click();
  }
  await grid.locator(`button[data-date="${dateIso}"]`).click();
  await expect(trigger).toHaveAttribute('data-value', dateIso);
}

export async function noHorizontalOverflow(page) {
  const wide = await page.evaluate(() => {
    const limit = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth <= limit) return [];
    return [...document.querySelectorAll('body *')].filter((el) => el.getBoundingClientRect().right > limit + 1)
      .slice(0, 5).map((el) => `${el.tagName.toLowerCase()}.${String(el.className.baseVal ?? el.className).slice(0, 80)} ends at ${Math.round(el.getBoundingClientRect().right)}px of ${limit}px`);
  });
  expect(wide, 'the page scrolls sideways').toEqual([]);
}

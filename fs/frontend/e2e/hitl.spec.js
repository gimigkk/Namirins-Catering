import { randomUUID } from 'node:crypto';
import { expect, noHorizontalOverflow, serviceDay, test } from './fixtures.js';

const dialog = (page) => page.getByRole('dialog');

/** The two private calls ae-api makes for one WhatsApp message. */
function whatsapp(internal, phone) {
  async function say(body) {
    const turn = await internal('/chat/turns', {
      wamid: `e2e-${randomUUID()}`, chat_key: phone, wa_chat_id: `${phone}@c.us`, sender_role: 'user', body, sent_at: new Date().toISOString(),
    });
    return turn.turn_id;
  }
  async function suggest(turnId, decision) {
    const draft = await internal('/hitl/ingest', {
      chat_key: phone, wa_chat_id: `${phone}@c.us`, last_turn_id: turnId, mode: 'PASSIVE', model_name: 'e2e-stub', latency_ms: 1, decision,
    });
    expect(draft.ignored_stale, 'the suggestion was dropped as stale').toBe(false);
    return draft;
  }
  return { say, suggest, ask: async (body, decision) => suggest(await say(body), decision) };
}

const skipOf = (date, session = 'morning') => ({ action: 'APPLY_SKIP', target_slots: [{ date, session }], session, confidence: 0.9 });
const draftRow = async (db, id) => (await db.query('SELECT status, version, approved_actions FROM hitl_drafts WHERE id = $1', [id])).rows[0];

async function openQueue(page) {
  const stream = page.waitForResponse('**/api/v1/admin/stream');
  await page.goto('/admin');
  await stream;
  await page.getByRole('navigation').getByRole('button', { name: 'Antrean' }).filter({ visible: true }).click();
  await expect(page.getByRole('heading', { name: /Antrean/ })).toBeVisible();
}

async function openDraft(page, name) {
  await openQueue(page);
  await page.getByRole('button', { name }).click();
  await expect(page.getByRole('region', { name: 'Rekaman percakapan WhatsApp' })).toBeVisible();
}

test('a WhatsApp request appears in the open queue by itself, and approving it moves the meal', async ({ page, db, admin, customer, internal, control }) => {
  const [date, last] = [serviceDay(3), serviceDay(5)];
  const { user, current } = await customer({ meals: [[date, 'morning'], [last, 'morning']] });
  await openQueue(page);
  await expect(page.getByRole('button', { name: user.full_name })).toHaveCount(0);
  const { draft_id: id } = await whatsapp(internal, user.phone).ask('Min, besok lusa pagi skip ya', skipOf(date));
  await expect(page.getByRole('button', { name: user.full_name }), 'the draft must arrive over the realtime stream').toBeVisible();

  await page.getByRole('button', { name: user.full_name }).click();
  await expect(page.getByText('Min, besok lusa pagi skip ya')).toBeVisible();
  await noHorizontalOverflow(page);
  await page.getByRole('button', { name: 'Setujui & Simpan' }).click();
  await expect(page.getByText(`Draf ${user.full_name} disetujui dan tersimpan.`)).toBeVisible();
  await expect(page.getByRole('button', { name: user.full_name })).toHaveCount(0);
  expect((await current()).map((d) => d.status)).toEqual(['SKIPPED', 'SCHEDULED', 'SCHEDULED']);
  expect(await draftRow(db, id)).toMatchObject({ status: 'APPROVED', approved_actions: [{ action: 'APPLY_SKIP', target_slots: [{ date, session: 'morning' }] }] });
  await expect.poll(() => control('sent', { phone: user.phone }), { message: 'the customer gets one confirmation', timeout: 15_000 })
    .toEqual(['Halo kak, Admin sudah meninjau skip makan. Terima kasih.']);
});

test('the admin can correct the suggested day before approving, and add an allergy in the same step', async ({ page, db, admin, customer, internal }) => {
  const [wrong, right] = [serviceDay(3), serviceDay(5)];
  const { user, current } = await customer({ meals: [[wrong, 'morning'], [right, 'morning'], [serviceDay(7), 'morning']] });
  await whatsapp(internal, user.phone).ask('Skip ya', skipOf(wrong));
  await openDraft(page, user.full_name);
  await page.getByRole('button', { name: /^Skip makan/ }).click();
  const days = dialog(page).getByRole('group', { name: /^(Sen|Sel|Rab|Kam|Jum|Sab), / });
  await days.first().getByRole('button', { name: 'Pagi' }).click();
  await days.nth(1).getByRole('button', { name: 'Pagi' }).click();
  await dialog(page).getByRole('button', { name: 'Simpan perubahan' }).click();
  await page.getByRole('button', { name: 'Tambah tindakan' }).click();
  await dialog(page).getByRole('button', { name: 'Ubah pantangan' }).click();
  await dialog(page).getByLabel('Tambah alergi').click();
  await page.getByRole('option', { name: 'Kacang', exact: true }).click();
  await dialog(page).getByRole('button', { name: 'Simpan perubahan' }).click();
  await page.getByRole('button', { name: 'Setujui 2 tindakan' }).click();
  await expect(page.getByText(`Draf ${user.full_name} disetujui dan tersimpan.`)).toBeVisible();
  expect((await current()).slice(0, 3).map((d) => d.status)).toEqual(['SCHEDULED', 'SKIPPED', 'SCHEDULED']);
  const { rows: [profile] } = await db.query('SELECT allergens FROM users WHERE id = $1', [user.id]);
  expect(profile.allergens).toEqual(['kacang']);
});

test('rejecting archives the request without touching the schedule', async ({ page, db, admin, customer, internal }) => {
  const date = serviceDay(3);
  const { user, current } = await customer({ meals: [[date, 'morning'], [serviceDay(5), 'morning']] });
  const { draft_id: id } = await whatsapp(internal, user.phone).ask('Skip', skipOf(date));
  await openDraft(page, user.full_name);
  await page.getByRole('button', { name: 'Tolak dan arsipkan' }).click();
  await dialog(page).getByRole('button', { name: 'Tolak dan arsipkan' }).click();
  await expect(page.getByText(`Draf ${user.full_name} diarsipkan tanpa mengubah daftar masak.`)).toBeVisible();
  expect((await draftRow(db, id)).status).toBe('REJECTED');
  expect((await current()).map((d) => d.status)).toEqual(['SCHEDULED', 'SCHEDULED']);
});

test('approving after the customer wrote again is stopped, the new message is shown, and the renewed draft can be approved', async ({ page, db, admin, customer, internal, health }) => {
  health.allow(/^409 POST \/api\/v1\/admin\/hitl\/.+\/approve$/);
  const date = serviceDay(3);
  const { user, current } = await customer({ meals: [[date, 'morning'], [serviceDay(5), 'morning']] });
  const chat = whatsapp(internal, user.phone);
  const { draft_id: id } = await chat.ask('Skip pagi ya', skipOf(date));
  await openDraft(page, user.full_name);
  const turn = await chat.say('Eh, jangan jadi. Tetap makan.');
  await page.getByRole('button', { name: 'Setujui & Simpan' }).click();
  await expect(page.getByRole('alert')).toHaveText('Draf berubah. Tinjau ulang pesan terbaru.');
  await expect(page.getByText('Eh, jangan jadi. Tetap makan.')).toBeVisible();
  expect((await draftRow(db, id)).status).toBe('DRAFT_PENDING');
  expect((await current()).map((d) => d.status), 'a withdrawn skip must not be applied').toEqual(['SCHEDULED', 'SCHEDULED']);

  await chat.suggest(turn, skipOf(serviceDay(5)));
  await expect(page.getByText('Draf berubah. Tinjau ulang pesan dan tindakan sebelum menyetujui.')).toBeVisible();
  await page.getByRole('button', { name: 'Setujui & Simpan' }).click();
  await expect(page.getByText(`Draf ${user.full_name} disetujui dan tersimpan.`)).toBeVisible();
  expect((await current()).slice(0, 2).map((d) => d.status)).toEqual(['SCHEDULED', 'SKIPPED']);
});

test('a draft that a colleague already closed disappears after the failed rejection', async ({ page, db, admin, customer, internal, health }) => {
  health.allow(/^409 POST \/api\/v1\/admin\/hitl\/.+\/reject$/);
  const { user } = await customer({ meals: [[serviceDay(3), 'morning']] });
  const { draft_id: id } = await whatsapp(internal, user.phone).ask('Skip', skipOf(serviceDay(3)));
  await openDraft(page, user.full_name);
  await db.query("UPDATE hitl_drafts SET status = 'REJECTED', resolved_at = NOW() WHERE id = $1", [id]);
  await page.getByRole('button', { name: 'Tolak dan arsipkan' }).click();
  await dialog(page).getByRole('button', { name: 'Tolak dan arsipkan' }).click();
  await expect(page.getByText('Draf sudah diselesaikan.').first()).toBeVisible();
  await expect(page.getByRole('button', { name: user.full_name })).toHaveCount(0);
  await expect(dialog(page)).toHaveCount(0);
});

test('an unknown number must be linked before data can change', async ({ page, db, admin, internal }) => {
  const phone = `6287${String(Date.now()).slice(-9)}`;
  await whatsapp(internal, phone).ask('Saya alergi susu', { action: 'UPDATE_DIETARY', allergens: ['susu'], dietary_notes: 'Saya alergi susu' });
  await openDraft(page, phone);
  await expect(page.getByText('Tautkan pelanggan untuk mengubah data.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Setujui & Simpan' })).toBeDisabled();
  await page.getByLabel('Nama Pelanggan').fill('Pelanggan Baru');
  await page.getByRole('button', { name: 'Tautkan Pelanggan' }).click();
  await expect(page.getByRole('region', { name: 'Profil pelanggan' })).toContainText('Pelanggan Baru');
  await page.getByRole('button', { name: 'Setujui & Simpan' }).click();
  await expect(page.getByText('Draf Pelanggan Baru disetujui dan tersimpan.')).toBeVisible();
  const { rows: [saved] } = await db.query('SELECT allergens FROM users WHERE phone = $1', [phone]);
  expect(saved.allergens).toEqual(['susu']);
});

test('an emergency is on top, sends nothing automatically, and compensation adds the promised meals', async ({ page, admin, customer, internal, control }) => {
  const date = serviceDay(3);
  const { user, current } = await customer({ allergens: ['udang'], meals: [[date, 'morning'], [serviceDay(5), 'morning']] });
  await whatsapp(internal, user.phone).ask('Ada udang di makanan saya!', { action: 'ESCALATE_OWNER', risk_flag: 'MEDICAL' });
  await openQueue(page);
  await page.locator('.urgent-red-card').filter({ hasText: user.full_name.split(' ')[0] }).click();
  await expect(page.getByText('Bot tetap dijeda. Tidak ada konfirmasi otomatis.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tandai Selesai' })).toBeDisabled();
  await page.getByRole('button', { name: 'Tentukan penanganan' }).click();
  await dialog(page).getByRole('button', { name: /^Batalkan dan ganti porsi/ }).click();
  await dialog(page).getByRole('group').getByRole('button', { name: 'Pagi' }).first().click();
  await dialog(page).getByRole('button', { name: 'Tambah kompensasi' }).click();
  await dialog(page).getByRole('button', { name: 'Simpan perubahan' }).click();
  await page.getByRole('button', { name: 'Tandai Selesai' }).click();
  await expect(page.getByText(`Draf ${user.full_name} disetujui dan tersimpan.`)).toBeVisible();
  const rows = await current();
  expect(rows.filter((d) => d.status === 'CANCELLED')).toHaveLength(1);
  expect(rows.filter((d) => d.status === 'SCHEDULED'), 'one cancelled, two promised').toHaveLength(3);
  expect(await control('sent', { phone: user.phone })).toEqual([]);
});

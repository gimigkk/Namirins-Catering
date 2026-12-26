import assert from 'node:assert/strict';
import test, { after, mock } from 'node:test';
import { expirePastScheduled } from '../src/services/deliveries.js';
import { todayWib } from '../src/services/wib.js';
import { createDatabase, makeAdmin, makePackage, makeUser, seededRandom, startApp } from '../test-support/harness.js';

// Random histories of real requests, compared after every step with a model that shares no code with src/.
// Reproduce a failure with MEALS_SEED=<seed from the message>.
const SEEDS = process.env.MEALS_SEED ? [Number(process.env.MEALS_SEED)] : Array.from({ length: 150 }, (_, i) => 20261200 + i);
const STEPS = 10;
const HOUR = 3_600_000;
const SESSIONS = ['morning', 'afternoon'];
const STARTS = ['2026-12-30', '2027-02-26', '2028-02-27', '2027-03-10'].map((date) => Date.parse(`${date}T00:00:00+07:00`));

mock.timers.enable({ apis: ['Date'], now: STARTS[0] });
after(() => mock.timers.reset());
const { db } = await createDatabase({ after });
const { call } = await startApp({ after }, { db });
const admin = await makeAdmin(db);
const people = [await makeUser(db), await makeUser(db)];
const packs = [
  await makePackage(db, { meals_included: 3 }),
  await makePackage(db, { meals_included: 4, delivery_days: [1, 3, 5, 7], sessions_allowed: ['afternoon'] }),
  await makePackage(db, { meals_included: 2, delivery_days: [6, 7], sessions_allowed: ['morning', 'afternoon'] }),
];

// A meal slot is one integer: 2 * days since 1970 + (0 morning | 1 afternoon). It closes at noon or midnight WIB.
const slotOf = (date, session) => 2 * (Date.parse(`${date}T00:00:00Z`) / (24 * HOUR)) + SESSIONS.indexOf(session);
const dateOf = (n) => new Date((n >> 1) * 24 * HOUR).toISOString().slice(0, 10);
const show = (n) => `${dateOf(n)} ${n % 2 ? 'sore' : 'pagi'}`;
const wire = (n) => ({ date: dateOf(n), session: SESSIONS[n % 2] });
// A meal slot is one integer: 2 * days since 1970 + (0 morning | 1 afternoon). Morning closes 21:00 WIB (H-1), afternoon 12:00 WIB.
const isOpen = (n, now) => now < (n % 2 === 0 ? n * 12 * HOUR - 10 * HOUR : n * 12 * HOUR - 7 * HOUR);
const today = (now) => Math.floor((now + 7 * HOUR) / (24 * HOUR));
const serves = (pack, n) => pack.delivery_days.includes((((n >> 1) + 3) % 7) + 1) && pack.sessions_allowed.includes(SESSIONS[n % 2]);
class Refused extends Error {}
const refuse = (code) => { throw new Refused(code); };

/** The business rules, written from the blueprint. Meals: { id?, sub, who, n, status }. */
class Model {
  constructor(source) {
    this.now = source.now;
    this.subs = source.subs.map((sub) => ({ ...sub }));
    this.meals = source.meals.map((meal) => ({ ...meal }));
  }
  of(who, ...statuses) { return this.meals.filter((meal) => meal.who === who && statuses.includes(meal.status)); }
  sub(meal) { return this.subs.find((sub) => sub.id === meal.sub); }
  close(sub) { if (!this.meals.some((meal) => meal.sub === sub.id && meal.status === 'SCHEDULED')) sub.status = 'EXHAUSTED'; }
  append(sub, count, after, excluded) {
    const taken = new Set(this.of(sub.who, 'SCHEDULED', 'SKIPPED', 'DELIVERED').map((meal) => meal.n));
    for (let n = after + 1; count > 0; n += 1) {
      if (!serves(sub.pack, n) || taken.has(n) || n === excluded || !isOpen(n, this.now)) continue;
      this.meals.push({ sub: sub.id, who: sub.who, n, status: 'SCHEDULED' });
      count -= 1;
    }
  }
  lastOf(who, floor, ...statuses) { return Math.max(floor, ...this.of(who, ...statuses).map((meal) => meal.n)); }
  approve(sub, startDay) {
    this.subs.push(sub);
    this.append(sub, sub.owed, this.lastOf(sub.who, 2 * Math.max(today(this.now), startDay) - 1, 'SCHEDULED'));
  }
  skip(meal) {
    if (this.sub(meal).status !== 'ACTIVE') refuse('DELIVERY_NOT_FOUND');
    if (meal.status !== 'SCHEDULED') refuse('INVALID_DELIVERY_STATUS');
    if (!isOpen(meal.n, this.now)) refuse(`${meal.n % 2 ? 'AFTERNOON' : 'MORNING'}_CUTOFF_EXCEEDED`);
    meal.status = 'SKIPPED';
    this.append(this.sub(meal), 1, this.lastOf(meal.who, meal.n, 'SCHEDULED'));
  }
  dropTail(meal, code, kept = []) {
    const tail = this.meals.filter((other) => other.sub === meal.sub && other.status === 'SCHEDULED').sort((a, b) => b.n - a.n)[0];
    if (!tail || tail.n <= meal.n || kept.includes(tail)) refuse(code);
    this.meals.splice(this.meals.indexOf(tail), 1);
  }
  removeTail(meal, code, kept) {
    this.dropTail(meal, code, kept);
    meal.status = 'SCHEDULED';
  }
  undo(meal) {
    if (this.sub(meal).status !== 'ACTIVE') refuse('DELIVERY_NOT_FOUND');
    if (meal.status !== 'SKIPPED') refuse('INVALID_DELIVERY_STATUS');
    if (!isOpen(meal.n, this.now)) refuse(`${meal.n % 2 ? 'AFTERNOON' : 'MORNING'}_CUTOFF_EXCEEDED`);
    this.removeTail(meal, 'NO_SCHEDULED_TAIL');
  }
  edit(meal, status) {
    if (status !== 'CANCELLED' && this.of(meal.who, 'SCHEDULED', 'SKIPPED', 'DELIVERED').some((other) => other !== meal && other.n === meal.n)) refuse('DELIVERY_SLOT_CONFLICT');
    // A cancelled meal is lost. Any other is owed: itself, or its one replacement while it is skipped.
    const sub = this.sub(meal);
    const before = meal.status;
    if (before === 'SKIPPED' && status !== 'SKIPPED') this.dropTail(meal, 'NO_SCHEDULED_TAIL');
    sub.owed += Number(status !== 'CANCELLED') - Number(before !== 'CANCELLED');
    meal.status = status;
    if (status === 'SKIPPED' && before !== 'SKIPPED') this.append(sub, 1, this.lastOf(meal.who, meal.n, 'SCHEDULED'));
    sub.status = 'ACTIVE';
    this.close(sub);
  }
  serve(match) {
    const served = this.meals.filter((meal) => meal.status === 'SCHEDULED' && match(meal));
    for (const meal of served) meal.status = 'DELIVERED';
    for (const meal of served) this.close(this.sub(meal));
  }
  review(who, { urgent, undo = [], skip = [], renew }) {
    const targets = [...(urgent ? [[urgent.n, 'SCHEDULED']] : []), ...undo.map((n) => [n, 'SKIPPED']), ...skip.map((n) => [n, 'SCHEDULED'])]
      .map(([n, status], index) => {
        if (!(urgent && index === 0) && !isOpen(n, this.now)) refuse('CUTOFF_EXCEEDED');
        return this.meals.find((meal) => meal.who === who && meal.n === n && meal.status === status) ?? refuse('SLOT_UNAVAILABLE');
      });
    const append = (sub, count) => this.append(sub, count, this.lastOf(who, 2 * today(this.now) - 1, 'SCHEDULED', 'SKIPPED', 'DELIVERED'), urgent?.n);
    const queue = [...targets];
    if (urgent) {
      const meal = queue.shift();
      const sub = this.sub(meal);
      meal.status = 'CANCELLED';
      sub.owed += (urgent.quota ?? 0) - 1;
      if (urgent.quota) append(sub, urgent.quota);
      this.close(sub);
    }
    for (const meal of queue.splice(0, undo.length)) this.removeTail(meal, 'TAIL_NOT_FOUND', targets);
    for (const meal of queue) { meal.status = 'SKIPPED'; append(this.sub(meal), 1); }
    if (renew) { this.subs.push(renew); append(renew, renew.owed); }
  }
}

const NEW_ID = 'new'; // ids of rows the server creates are learned from the database after the step
async function readState() {
  const { rows: [state] } = await db.query(`SELECT
    (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', d.id, 'sub', d.subscription_id, 'date', d.delivery_date, 'session', d.session, 'status', d.status,
        'who', d.customer_id, 'owner', s.customer_id)), '[]') FROM catering_deliveries d LEFT JOIN subscriptions s ON s.id = d.subscription_id) AS meals,
    (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', id, 'status', status)), '[]') FROM subscriptions WHERE status <> 'PENDING_PAYMENT') AS subs`);
  return state;
}
const line = ({ sub, who, n, status }) => `${people.findIndex((person) => person.id === who)}/${String(sub).slice(0, 8)} ${show(n)} ${status}`;

async function check(model) {
  const { meals, subs } = await readState();
  const actual = meals.map((row) => ({ ...row, n: slotOf(row.date, row.session) }));
  const created = subs.filter((sub) => !model.subs.some((known) => known.id === sub.id));
  for (const sub of model.subs.filter((item) => item.id === NEW_ID)) {
    assert.equal(created.length, 1, 'exactly one new subscription');
    sub.id = created[0].id;
    for (const meal of model.meals.filter((item) => item.sub === NEW_ID)) meal.sub = sub.id;
  }
  assert.deepEqual(actual.map(line).sort(), model.meals.map(line).sort(), 'schedule differs from the rules');
  for (const row of actual) assert.equal(row.owner, row.who, `orphan meal ${row.id}`);
  const active = actual.filter((row) => row.status !== 'CANCELLED').map((row) => `${row.who} ${row.n}`);
  assert.equal(new Set(active).size, active.length, 'one student has two active meals in one slot');
  for (const sub of model.subs) {
    const mine = actual.filter((row) => row.sub === sub.id);
    const scheduled = mine.filter((row) => row.status === 'SCHEDULED').length;
    assert.equal(scheduled + mine.filter((row) => row.status === 'DELIVERED').length, sub.owed, `subscription ${sub.id} owes ${sub.owed} meals`);
    assert.equal(subs.find((row) => row.id === sub.id).status, scheduled ? 'ACTIVE' : 'EXHAUSTED', `status of ${sub.id} with ${scheduled} scheduled meals`);
  }
  {
    const person = people[model.meals.length % 2];
    const { json } = await call('GET', '/api/v1/student/dashboard', { as: person });
    assert.equal(json.remaining_quota, actual.filter((row) => row.who === person.id && row.status === 'SCHEDULED').length, 'remaining_quota shown to the student');
  }
  // Adopt the ids of appended meals.
  for (const meal of model.meals) meal.id ??= actual.find((row) => row.sub === meal.sub && row.n === meal.n && row.status === meal.status && !model.meals.some((known) => known.id === row.id)).id;
}

let drafts = 0;
/** Pick one step. Returns [description, request, model change]. */
function choose(random, model) {
  // Right after the clock reached a cutoff, mostly act on exactly that meal.
  const due = random.next() < 0.7 ? model.due : null;
  const busy = people.filter((candidate) => model.meals.some((meal) => meal.who === candidate.id));
  const person = people.find(({ id }) => id === due?.who) ?? random.pick(busy.length && random.next() < 0.9 ? busy : people);
  const mine = model.meals.filter((meal) => meal.who === person.id);
  let kind = due ? 0.15 + random.int(3) * 0.2 : random.next(); // skip, undo or admin edit
  if (kind >= 0.35 && kind < 0.55 && !mine.some((meal) => meal.status === 'SKIPPED') && random.next() < 0.8) kind = 0.2; // nothing to undo: skip
  if (!mine.length || kind < 0.1) {
    const pack = random.pick(packs);
    const start = today(model.now) + random.int(4);
    return [`order ${pack.meals_included} meals for ${people.indexOf(person)} from ${dateOf(2 * start)}`, async () => {
      const order = await call('POST', '/api/v1/student/subscriptions', { as: person, body: { package_id: pack.id, start_date: dateOf(2 * start) } });
      assert.equal(order.status, 201, order.text);
      return call('POST', `/api/v1/admin/subscriptions/${order.json.subscription.id}/approve`, { as: admin });
    }, (next) => next.approve({ id: NEW_ID, who: person.id, pack, owed: pack.meals_included, status: 'ACTIVE' }, start)];
  }
  // Prefer meals the step can act on, and among them the next one due, where cutoffs matter.
  const favour = (status) => {
    if (due) return due;
    const fit = mine.filter((meal) => meal.status === status).sort((a, b) => a.n - b.n);
    return fit.length && random.next() < 0.9 ? (random.next() < 0.4 ? fit[0] : random.pick(fit)) : random.pick(mine);
  };
  if (kind < 0.35) {
    const { id, n, status } = favour('SCHEDULED');
    return [`skip ${status} ${show(n)}`, () => call('POST', '/api/v1/student/skips', { as: person, body: { delivery_id: String(id) } }),
      (next) => next.skip(next.meals.find((meal) => meal.id === id))];
  }
  if (kind < 0.55) {
    const { id, n, status } = favour('SKIPPED');
    return [`undo ${status} ${show(n)}`, () => call('DELETE', `/api/v1/student/skips/${id}`, { as: person }),
      (next) => next.undo(next.meals.find((meal) => meal.id === id))];
  }
  if (kind < 0.65) {
    // A cancelled meal whose slot was refilled is rare, and restoring it must be refused.
    const refilled = mine.find((item) => item.status === 'CANCELLED' && mine.some((other) => other.n === item.n && other.status !== 'CANCELLED'));
    const meal = refilled ?? random.pick(mine);
    const status = refilled ? 'DELIVERED' : random.pick(['CANCELLED', 'DELIVERED', 'SCHEDULED', 'SKIPPED']);
    return [`admin sets ${show(meal.n)} ${meal.status} -> ${status}`, () => call('PATCH', `/api/v1/admin/deliveries/${meal.id}`, { as: admin, body: { status } }),
      (next) => next.edit(next.meals.find((item) => item.id === meal.id), status)];
  }
  if (kind < 0.72) {
    const { n } = favour('SCHEDULED');
    const { date, session } = wire(n);
    return [`finalize ${show(n)}`, () => call('POST', '/api/v1/admin/deliveries/finalize-session', { as: admin, body: { date, session } }), (next) => next.serve((meal) => meal.n === n)];
  }
  if (kind < 0.82) {
    // Midnight, the exact cutoff of the next open meal (or a millisecond before), or any later moment.
    const next = mine.filter((meal) => meal.status !== 'CANCELLED' && isOpen(meal.n, model.now)).sort((a, b) => a.n - b.n)[0];
    const now = random.pick([
      (today(model.now) + 1) * 24 * HOUR - 7 * HOUR,
      next && next.n - 2 * today(model.now) < 3 ? next.n * 12 * HOUR - 7 * HOUR - random.int(2) : model.now + HOUR,
      model.now + random.int(12 * 60) * 60_000,
    ]);
    const crossed = today(now) > today(model.now);
    return [`clock ${new Date(now + 7 * HOUR).toISOString().slice(0, 23)} WIB${crossed ? ' + midnight job' : ''}`, async () => {
      mock.timers.setTime(now);
      if (crossed) await expirePastScheduled(db, todayWib());
      return { status: 200 };
    }, (later) => { later.now = now; later.due = next; if (crossed) later.serve((meal) => meal.n < 2 * today(now)); }];
  }
  const unique = (count, status) => [...new Set(Array.from({ length: count }, () => favour(status).n))];
  const plan = { skip: random.next() < 0.6 ? unique(1 + random.int(2), 'SCHEDULED') : [], undo: random.next() < 0.5 ? unique(1, 'SKIPPED') : [] };
  if (random.next() < 0.4) plan.urgent = { n: favour('SCHEDULED').n, quota: random.next() < 0.6 ? 1 + random.int(3) : undefined };
  plan.undo = plan.undo.filter((n) => n !== plan.urgent?.n);
  plan.skip = plan.skip.filter((n) => n !== plan.urgent?.n && !plan.undo.includes(n));
  if (random.next() < 0.2 || !(plan.urgent || plan.undo.length || plan.skip.length)) {
    const pack = random.pick(packs);
    plan.renew = { id: NEW_ID, who: person.id, pack, owed: pack.meals_included, status: 'ACTIVE' };
  }
  const actions = [
    plan.skip.length && { action: 'APPLY_SKIP', target_slots: plan.skip.map(wire) }, plan.undo.length && { action: 'CANCEL_SKIP', target_slots: plan.undo.map(wire) },
    plan.renew && { action: 'RENEW_PACKAGE', package_id: plan.renew.pack.id },
  ].filter(Boolean);
  if (plan.urgent) {
    actions.unshift({ action: 'ESCALATE_OWNER', target_slots: [wire(plan.urgent.n)], ...(plan.urgent.quota
      ? { urgent_resolution: 'COMPENSATE_QUOTA', compensation_quota: plan.urgent.quota } : { urgent_resolution: 'CANCEL_PORTION_ONLY' }) });
  }
  return [`HITL ${JSON.stringify(actions.map(({ action, target_slots: slots, compensation_quota: quota }) => [action, ...(slots ?? []).map(({ date, session }) => `${date} ${session}`), quota]))}`, async () => {
    const { rows: [draft] } = await db.query(`INSERT INTO hitl_drafts (chat_key, wa_chat_id, customer_id, status, last_turn_id, ai_action)
      VALUES ($1, 'x@c.us', $2, 'DRAFT_PENDING', 1, $3) RETURNING id`, [`model-${drafts += 1}`, person.id, plan.urgent ? 'ESCALATE_OWNER' : 'APPLY_SKIP']);
    return call('POST', `/api/v1/admin/hitl/${draft.id}/approve`, { as: admin, body: { expected_version: 1, override_payload: { actions } } });
  }, (next) => next.review(person.id, plan)];
}

test('no sequence of orders, skips, undos, edits and reviews ever creates or loses a meal', async (t) => {
  const seen = new Map();
  for (const seed of SEEDS) {
    const random = seededRandom(seed);
    await db.query('DELETE FROM catering_deliveries');
    await db.query('DELETE FROM subscription_payments');
    await db.query('DELETE FROM subscriptions');
    let model = new Model({ now: random.pick(STARTS) + random.int(24 * 60) * 60_000, subs: [], meals: [] });
    mock.timers.setTime(model.now);
    const history = [`clock ${new Date(model.now + 7 * HOUR).toISOString().slice(0, 16)} WIB`];
    try {
      for (let step = 0; step < STEPS; step += 1) {
        const [label, request, apply] = choose(random, model);
        history.push(label);
        const next = new Model(model);
        let refused = null;
        try { apply(next); } catch (error) { if (!(error instanceof Refused)) throw error; refused = error.message; }
        const response = await request();
        assert.ok(response.status < 500, `server error: ${response.text}`);
        assert.equal(response.json?.error?.code ?? null, refused, `answer to "${label}"`);
        if (!refused) model = next;
        await check(model);
        const kind = `${label.split(' ')[0]} ${refused ?? 'ok'}`;
        seen.set(kind, (seen.get(kind) ?? 0) + 1);
      }
    } catch (error) {
      throw new Error(`MEALS_SEED=${seed} failed at step ${history.length - 1}:\n  ${history.join('\n  ')}\n${error.message}`, { cause: error });
    }
  }
  t.diagnostic([...seen].sort().map(([kind, count]) => `${kind}: ${count}`).join(', '));
  if (SEEDS.length > 1) {
    for (const kind of ['order ok', 'skip ok', 'skip MORNING_CUTOFF_EXCEEDED', 'skip AFTERNOON_CUTOFF_EXCEEDED', 'undo ok', 'undo NO_SCHEDULED_TAIL', 'undo MORNING_CUTOFF_EXCEEDED', 'admin ok', 'admin DELIVERY_SLOT_CONFLICT', 'finalize ok', 'clock ok', 'HITL ok', 'HITL TAIL_NOT_FOUND']) {
      assert.ok(seen.get(kind) > 0, `the random histories never reached "${kind}"`);
    }
  }
});

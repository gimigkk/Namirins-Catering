// Bad input must come back as a 4xx envelope, never as a 500, and real server faults must stay 500.
import assert from 'node:assert/strict';
import { connect } from 'node:net';
import test from 'node:test';
import { errorHandler } from '../src/middleware/errors.js';
import { assertErrorEnvelope, createDatabase, makeAdmin, makePackage, makeUser, startApp } from '../test-support/harness.js';

const NUL = '\u0000';

test('malformed requests are answered as client errors on the real application', async (t) => {
  const { db } = await createDatabase(t);
  const { call, server } = await startApp(t, { db });
  const student = await makeUser(db);
  const admin = await makeAdmin(db);
  const pack = await makePackage(db);
  const profile = async () => (await db.query('SELECT full_name, dietary_notes, allergens FROM users WHERE id = $1', [student.id])).rows[0];
  const before = await profile();

  await t.test('login without a usable phone is a validation error, not a crash', async () => {
    for (const phone of [undefined, null, 628123456789, {}, ['628123456789'], true, '']) {
      assertErrorEnvelope(await call('POST', '/api/v1/auth/login', { body: { phone, password: 'x' } }), 400, 'INVALID_INPUT');
    }
    assertErrorEnvelope(await call('POST', '/api/v1/auth/login'), 400, 'INVALID_INPUT');
  });

  await t.test('broken percent-encoding in a link is a bad request', async () => {
    for (const [method, path, as] of [
      ['DELETE', '/api/v1/student/skips/%E0%A4%A', student],
      ['PATCH', '/api/v1/admin/customers/%', admin],
      ['POST', '/api/v1/admin/subscriptions/%ZZ/approve', admin],
    ]) assertErrorEnvelope(await call(method, path, { as }), 400, 'INVALID_REQUEST');
  });

  await t.test('an upload aborted halfway neither crashes the server nor logs an error', async (t) => {
    const socket = connect(server.address().port, '127.0.0.1');
    t.after(() => socket.destroy());
    const errors = [];
    t.mock.method(console, 'error', (...args) => errors.push(args.join(' ')));
    socket.write('POST /api/v1/auth/login HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 50\r\n\r\n{"phone":');
    await new Promise((resolve) => { server.once('request', resolve); });
    socket.destroy();
    assert.equal((await call('GET', '/api/v1/health')).status, 200, 'the server must survive an aborted upload');
    assert.deepEqual(errors, []);
  });

  await t.test('unsupported encodings and charsets are named as such', async () => {
    const send = (headers) => call('POST', '/api/v1/auth/login', { raw: '{}', headers: { 'Content-Type': 'application/json', ...headers } });
    assertErrorEnvelope(await send({ 'Content-Encoding': 'compress' }), 415, 'UNSUPPORTED_ENCODING');
    assertErrorEnvelope(await send({ 'Content-Type': 'application/json; charset=latin1' }), 415, 'UNSUPPORTED_ENCODING');
  });

  await t.test('a NUL character in any text field is rejected without changing data', async () => {
    for (const [label, method, path, as, body] of [
      ['profile name', 'PATCH', '/api/v1/student/profile', student, { full_name: `Budi${NUL}` }],
      ['profile notes', 'PATCH', '/api/v1/student/profile', student, { dietary_notes: `no egg${NUL}` }],
      ['profile allergens', 'PATCH', '/api/v1/student/profile', student, { allergens: [`telur${NUL}`] }],
      ['customer name', 'PATCH', `/api/v1/admin/customers/${student.id}`, admin, { full_name: `Budi${NUL}` }],
      ['menu', 'PUT', '/api/v1/admin/config', admin, { today_menu: { morning: `Ayam${NUL}` } }],
      ['SOP', 'PUT', '/api/v1/admin/config', admin, { sop_faq: `Buka${NUL}` }],
      ['menu ending in half an emoji', 'PUT', '/api/v1/admin/config', admin, { today_menu: { morning: `Ayam ${'🍗'.slice(0, 1)}` } }],
    ]) {
      const response = await call(method, path, { as, body });
      assert.equal(response.status, 400, `${label}: got ${response.status} ${response.text}`);
      assertErrorEnvelope(response, 400);
    }
    assert.deepEqual(await profile(), before);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM app_config')).rows[0].n, 0);
  });

  await t.test('impossible calendar dates and oversized numbers are rejected as input', async () => {
    for (const start_date of ['2027-02-31', '99999-01-01', '2027-13-01']) {
      assertErrorEnvelope(await call('POST', '/api/v1/student/subscriptions', { as: student, body: { package_id: pack.id, start_date } }), 400);
    }
    assertErrorEnvelope(await call('DELETE', `/api/v1/student/skips/${'9'.repeat(30)}`, { as: student }), 400);
    assertErrorEnvelope(await call('PATCH', `/api/v1/admin/deliveries/${'9'.repeat(30)}`, { as: admin, body: { status: 'SKIPPED' } }), 400);
  });
});

test('the error handler separates bad input from server faults', async (t) => {
  const { db } = await createDatabase(t, { migrated: false });
  const handle = (error, headersSent = false) => {
    const out = {};
    const res = { headersSent, status(code) { out.status = code; return res; }, json(body) { Object.assign(out, body); } };
    errorHandler(error, {}, res, (forwarded) => { out.forwarded = forwarded; });
    return out;
  };
  const failing = async (sql, params) => db.query(sql, params).then(
    () => assert.fail(`${sql} was expected to fail`), (error) => error);

  for (const [name, sql, params, sqlState] of [
    ['NUL in text', 'SELECT $1::text', [NUL], '22021'],
    ['NUL in an array', 'SELECT $1::text[]', [[NUL]], '22021'],
    ['NUL in JSON', 'SELECT $1::jsonb', [JSON.stringify({ a: NUL })], '22P05'],
    ['half an emoji in JSON', 'SELECT $1::jsonb', [JSON.stringify({ a: '😀'.slice(0, 1) })], '22P02'],
    ['integer too large', 'SELECT $1::int', ['99999999999'], '22003'],
    ['date out of range', 'SELECT $1::date', ['2027-02-31'], '22008'],
    ['not a date', 'SELECT $1::date', ['besok'], '22007'],
  ]) {
    await t.test(`${name} sent by a client is a 400`, async () => {
      const error = await failing(sql, params);
      assert.equal(error.code, sqlState, 'PostgreSQL reported a different SQLSTATE than this case is about');
      const out = handle(error);
      assert.deepEqual([out.status, out.error.code, out.error.details], [400, 'INVALID_INPUT', {}]);
      assert.doesNotMatch(JSON.stringify(out), /portal|unnamed|besok|9999/, 'PostgreSQL internals or input echoed');
    });
  }
  for (const [name, sql, params] of [
    ['our own integer overflow', 'SELECT 2147483647 + $1::int', [1]],
    ['our own date arithmetic', "SELECT '2027-01-01'::date + $1::int", [2147483647]],
    ['our own malformed literal', "SELECT to_date('2027-13-01', 'YYYY-MM-DD')", []],
    ['a missing table', 'SELECT * FROM missing_table', []],
    ['a malformed id we failed to validate', 'SELECT $1::uuid', ['abc']],
  ]) {
    await t.test(`${name} stays a 500 so it is noticed`, async () => {
      const out = handle(await failing(sql, params));
      assert.deepEqual([out.status, out.error.code], [500, 'INTERNAL_ERROR']);
      assert.doesNotMatch(out.error.message, /missing_table|out of range/);
    });
  }

  const httpError = (status, extra = {}) => Object.assign(new Error('internal wording'), { status, ...extra });
  for (const [name, error, status, code] of [
    ['a framework 400 without a code', httpError(400), 400, 'INVALID_REQUEST'],
    ['a body length mismatch', httpError(400, { type: 'request.size.invalid' }), 400, 'INVALID_REQUEST'],
    ['an aborted upload', httpError(400, { type: 'request.aborted', code: 'ECONNABORTED' }), 400, 'INVALID_REQUEST'],
    ['a framework 5xx without a code', httpError(502), 500, 'INTERNAL_ERROR'],
    ['a status outside the HTTP error range', httpError(200, { code: 'X' }), 500, 'INTERNAL_ERROR'],
    ['a thrown string', 'boom', 500, 'INTERNAL_ERROR'],
    ['a thrown null', null, 500, 'INTERNAL_ERROR'],
  ]) {
    await t.test(`${name} becomes ${status} ${code}`, () => {
      const out = handle(error);
      assert.deepEqual([out.status, out.error.code], [status, code]);
      assert.doesNotMatch(out.error.message, /internal wording|boom/);
    });
  }
  await t.test('our own service errors keep their code, message and details', () => {
    const error = Object.assign(new Error('Sudah lewat batas.'), { status: 409, code: 'CUTOFF', details: { version: 2 } });
    assert.deepEqual(handle(error), { status: 409, error: { code: 'CUTOFF', message: 'Sudah lewat batas.', details: { version: 2 } } });
    assert.deepEqual(handle(Object.assign(error, { details: ['x'] })).error.details, {});
  });
  await t.test('a failure after the response started is forwarded instead of written twice', () => {
    const error = new Error('late');
    assert.deepEqual(handle(error, true), { forwarded: error });
  });
});

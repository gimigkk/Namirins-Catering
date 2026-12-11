import assert from 'node:assert/strict';
import test from 'node:test';
import { readConfig } from '../src/config.js';

const databaseUrl = 'postgresql://localhost/namirims';

test('requires a PostgreSQL URL without disclosing rejected configuration', () => {
  assert.throws(() => readConfig({}), /DATABASE_URL/);
  assert.throws(() => readConfig({ DATABASE_URL: 'https://example.com' }), /DATABASE_URL/);
  assert.equal(readConfig({ DATABASE_URL: databaseUrl }).databaseUrl, databaseUrl);
});

test('blocks OTP bypass in production and rejects malformed toggles', () => {
  assert.throws(() => readConfig({ DATABASE_URL: databaseUrl, NODE_ENV: 'production', DEV_OTP_BYPASS: 'true' }), /DEV_OTP_BYPASS/);
  assert.throws(() => readConfig({ DATABASE_URL: databaseUrl, DEV_OTP_BYPASS: 'yes' }), /DEV_OTP_BYPASS/);
  assert.equal(readConfig({ DATABASE_URL: databaseUrl, DEV_OTP_BYPASS: 'true' }).devOtpBypass, true);
});

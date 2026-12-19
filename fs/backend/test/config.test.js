import assert from 'node:assert/strict';
import test from 'node:test';
import { readConfig, testConfig } from '../src/config.js';

const databaseUrl = 'postgresql://localhost/namirims';
const production = {
  DATABASE_URL: databaseUrl,
  NODE_ENV: 'production',
  JWT_SECRET: 'production-test-jwt-secret-32-chars-minimum',
  INTERNAL_API_KEY: 'production-test-internal-key',
  AE_API_URL: 'http://ae-api:8000',
};

test('requires a PostgreSQL URL without disclosing rejected configuration', () => {
  assert.throws(() => readConfig({}), /DATABASE_URL/);
  assert.throws(() => readConfig({ DATABASE_URL: 'https://example.com' }), /DATABASE_URL/);
  assert.equal(readConfig({ DATABASE_URL: databaseUrl }).databaseUrl, databaseUrl);
});

test('blocks OTP bypass in production and rejects malformed toggles', () => {
  assert.throws(() => readConfig({ ...production, DEV_OTP_BYPASS: 'true' }), /DEV_OTP_BYPASS/);
  assert.throws(() => readConfig({ DATABASE_URL: databaseUrl, DEV_OTP_BYPASS: 'yes' }), /DEV_OTP_BYPASS/);
  assert.equal(readConfig({ DATABASE_URL: databaseUrl, DEV_OTP_BYPASS: 'true' }).devOtpBypass, true);
});

test('applies documented defaults outside production', () => {
  const config = readConfig({ DATABASE_URL: databaseUrl });
  assert.equal(config.nodeEnv, 'development');
  assert.equal(config.devOtpBypass, false);
  assert.equal(config.aeTimeoutMs, 5000);
  assert.equal(config.port, 4000);
  assert.equal(config.cookieName, 'namirims_session');
  assert.equal(config.aeApiUrl, 'http://ae-api:8000');
  assert.ok(config.jwtSecret.length >= 32);
  assert.ok(config.internalApiKey.length > 0);
});

test('maps all production settings and requires secrets there', () => {
  const config = readConfig({
    ...production,
    AE_TIMEOUT_MS: '7000',
    PORT: '4100',
    COOKIE_NAME: 'custom_session',
  });
  assert.deepEqual(config, {
    databaseUrl,
    nodeEnv: 'production',
    devOtpBypass: false,
    googleClientId: null,
    waBusinessPhone: null,
    jwtSecret: production.JWT_SECRET,
    internalApiKey: production.INTERNAL_API_KEY,
    aeApiUrl: 'http://ae-api:8000',
    aeTimeoutMs: 7000,
    port: 4100,
    cookieName: 'custom_session',
  });
  for (const key of ['JWT_SECRET', 'INTERNAL_API_KEY', 'AE_API_URL']) {
    const env = { ...production };
    delete env[key];
    assert.throws(() => readConfig(env), new RegExp(key));
  }
});

test('accepts a Google Web client ID and canonical WhatsApp destination only', () => {
  const options = { GOOGLE_CLIENT_ID: '123-demo.apps.googleusercontent.com', WAHA_BUSINESS_PHONE: '628000000000' };
  const config = readConfig({ ...production, ...options });
  assert.equal(config.googleClientId, options.GOOGLE_CLIENT_ID);
  assert.equal(config.waBusinessPhone, options.WAHA_BUSINESS_PHONE);
  assert.throws(() => readConfig({ ...production, GOOGLE_CLIENT_ID: 'not-an-id' }), /GOOGLE_CLIENT_ID/);
  assert.throws(() => readConfig({ ...production, WAHA_BUSINESS_PHONE: '62800?text=foo' }), /WAHA_BUSINESS_PHONE/);
});

test('rejects invalid values and never echoes secret values', () => {
  const weakSecret = 'short-secret-value';
  assert.throws(
    () => readConfig({ ...production, JWT_SECRET: weakSecret }),
    (error) => /JWT_SECRET/.test(error.message) && !error.message.includes(weakSecret),
  );
  assert.throws(() => readConfig({ DATABASE_URL: databaseUrl, PORT: '0' }), /PORT/);
  assert.throws(() => readConfig({ DATABASE_URL: databaseUrl, PORT: 'abc' }), /PORT/);
  assert.throws(() => readConfig({ DATABASE_URL: databaseUrl, AE_TIMEOUT_MS: '99' }), /AE_TIMEOUT_MS/);
  assert.throws(() => readConfig({ ...production, AE_API_URL: 'ftp://example.com' }), /AE_API_URL/);
  assert.throws(() => readConfig({ DATABASE_URL: databaseUrl, COOKIE_NAME: 'bad cookie' }), /COOKIE_NAME/);
});

test('exports safe non-production test config', () => {
  assert.equal(testConfig.nodeEnv, 'test');
  assert.equal(testConfig.devOtpBypass, false);
  assert.equal(testConfig.cookieName, 'namirims_session');
  assert.equal(readConfig({ DATABASE_URL: testConfig.databaseUrl }).nodeEnv, 'development');
  assert.equal(Object.isFrozen(testConfig), true);
});

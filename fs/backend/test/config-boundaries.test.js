// Every variable fs-api reads, at its edges. A bad deploy setting must stop the start, not surface at lunch time.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readConfig } from '../src/config.js';

const production = {
  NODE_ENV: 'production', DATABASE_URL: 'postgresql://app:db-password@postgres:5432/namirims', JWT_SECRET: 'j'.repeat(32),
  INTERNAL_API_KEY: 'internal-key', AE_API_URL: 'http://ae-api:8000',
};
const RULES = [
  // variable, config key, accepted [raw, parsed], rejected
  ['DATABASE_URL', 'databaseUrl', [['postgres://a/b', 'postgres://a/b']], [undefined, '', 'mysql://a/b', 'localhost:5432', 'http://a/b']],
  ['NODE_ENV', 'nodeEnv', [['production', 'production']], ['', 'prod', 'PRODUCTION', 'staging']],
  ['JWT_SECRET', 'jwtSecret', [['x'.repeat(32), 'x'.repeat(32)]], [undefined, '', 'x'.repeat(31)]],
  ['INTERNAL_API_KEY', 'internalApiKey', [['k', 'k']], [undefined, '']],
  ['AE_API_URL', 'aeApiUrl', [['https://ae.example', 'https://ae.example']], [undefined, '', 'ae-api:8000', 'ftp://ae-api']],
  ['AE_TIMEOUT_MS', 'aeTimeoutMs', [[undefined, 5000], ['100', 100], ['60000', 60000]], ['', '99', '60001', '1.5', 'NaN', '-1']],
  ['PORT', 'port', [[undefined, 4000], ['1', 1], ['65535', 65535]], ['', '0', '65536', '40.5', '4000x']],
  ['COOKIE_NAME', 'cookieName', [[undefined, 'namirims_session'], ['a-B_9', 'a-B_9']], ['', 'a b', 'a;b', 'a=b']],
  ['DEV_OTP_BYPASS', 'devOtpBypass', [[undefined, false], ['false', false]], ['', 'yes', '1', 'true']],
  ['GOOGLE_CLIENT_ID', 'googleClientId', [[undefined, null], ['', null], ['1-a.apps.googleusercontent.com', '1-a.apps.googleusercontent.com']], ['1-a', 'a.apps.googleusercontent.com.evil.com', 'x y.apps.googleusercontent.com']],
  ['WAHA_BUSINESS_PHONE', 'waBusinessPhone', [[undefined, null], ['', null], ['6281234567', '6281234567'], [`62${'8'.repeat(13)}`, `62${'8'.repeat(13)}`]], ['0812345678', '+6281234567', '628123456', `62${'8'.repeat(14)}`, '62812345x7']],
];

for (const [variable, key, accepted, rejected] of RULES) {
  test(`${variable} is accepted and refused exactly at its limits in production`, () => {
    for (const [raw, parsed] of accepted) assert.equal(readConfig({ ...production, [variable]: raw })[key], parsed, `${variable}=${raw}`);
    for (const raw of rejected) {
      assert.throws(() => readConfig({ ...production, [variable]: raw }), (error) => {
        assert.match(error.message, new RegExp(variable), `${variable}=${raw} must be named in: ${error.message}`);
        assert.ok(!raw || raw.length < 4 || raw === 'true' || !error.message.includes(raw), `the message repeats the rejected value ${raw}`);
        return true;
      }, `${variable}=${JSON.stringify(raw)} was accepted`);
    }
  });
}

test('one failed start lists every wrong variable, so a deploy is not fixed one restart at a time', () => {
  assert.throws(() => readConfig({ NODE_ENV: 'production', PORT: 'x' }), (error) => {
    for (const name of ['DATABASE_URL', 'JWT_SECRET', 'INTERNAL_API_KEY', 'AE_API_URL', 'PORT']) assert.match(error.message, new RegExp(name));
    return true;
  });
});

test('development fallbacks for secrets never apply in production', () => {
  const development = readConfig({ DATABASE_URL: production.DATABASE_URL });
  for (const [variable, key] of [['JWT_SECRET', 'jwtSecret'], ['INTERNAL_API_KEY', 'internalApiKey']]) {
    assert.ok(development[key]);
    assert.throws(() => readConfig({ ...production, [variable]: undefined }), new RegExp(variable));
  }
});

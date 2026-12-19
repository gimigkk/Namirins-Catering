import assert from 'node:assert/strict';
import test from 'node:test';
import { api, apiClient } from '../src/lib/api.js';
import { checkWhatsApp } from '../src/pages/auth/whatsapp.js';

const waiting = { phone_hint: null, otp_sent: false };
const detected = { phone_hint: '••••1234', otp_sent: false };
const issued = { phone_hint: '••••1234', otp_sent: true };

test('Google login uses the same-origin cookie API and never sends the masked phone as the OTP target', async (t) => {
  const requests = [];
  const responses = [{ client_id: null, nonce: null }, {}, waiting, detected, issued, issued, {}, {}, {}];
  const original = apiClient.defaults.adapter;
  t.after(() => { apiClient.defaults.adapter = original; });
  apiClient.defaults.adapter = async ({ method, baseURL, url, withCredentials, data }) => {
    assert.equal(baseURL, '/api/v1');
    assert.equal(withCredentials, true);
    requests.push([method, url, data ? JSON.parse(data) : undefined]);
    return { data: responses.shift() };
  };
  const { signal } = new AbortController();
  assert.equal((await api.googleConfig(signal)).data.client_id, null);
  await api.googleLogin('credential-for-test', signal);
  assert.equal(await checkWhatsApp(api, signal), null);
  assert.deepEqual(await checkWhatsApp(api, signal), issued);
  assert.deepEqual(await checkWhatsApp(api, signal), issued);
  await api.googleOtp('0812 0000 1234', signal);
  await api.googleOtp(null, signal);
  await api.googleVerify('001234', signal);
  assert.deepEqual(requests, [
    ['get', '/auth/google/config', undefined],
    ['post', '/auth/google', { credential: 'credential-for-test' }],
    ['get', '/auth/google/status', undefined],
    ['get', '/auth/google/status', undefined],
    ['post', '/auth/google/otp', {}],
    ['get', '/auth/google/status', undefined],
    ['post', '/auth/google/otp', { phone: '6281200001234' }],
    ['post', '/auth/google/otp', {}],
    ['post', '/auth/google/verify', { otp_code: '001234' }],
  ]);
});

test('cancelling during sender detection prevents any OTP request', async () => {
  const controller = new AbortController();
  const pendingApi = {
    googleStatus: async () => {
      controller.abort();
      return { data: detected };
    },
    googleOtp: () => assert.fail('must not request after cancellation'),
  };
  assert.equal(await checkWhatsApp(pendingApi, controller.signal), null);
});

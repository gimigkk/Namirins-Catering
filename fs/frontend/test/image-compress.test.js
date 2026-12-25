import assert from 'node:assert/strict';
import test from 'node:test';
import { compressPaymentProof, formatBytes } from '../src/lib/imageCompress.js';
import { ALLOWED_PROOF_MIMES, MAX_PROOF_BYTES } from '../../backend/src/services/payment-proof.js';

const KB = 1024;
const MB = 1024 * KB;
const file = (size, type = 'image/jpeg') => ({ size, type });

/** Replace the browser's decoder and canvas; `sizes` are the encoded bytes for each quality step. */
function canvas(t, { width = 4000, height = 3000, sizes = [MB], decodes = true } = {}) {
  const calls = { qualities: [], closed: 0 };
  globalThis.createImageBitmap = async () => {
    if (!decodes) throw new Error('unsupported');
    return { width, height, close: () => { calls.closed += 1; } };
  };
  globalThis.document = { createElement: () => {
    calls.canvas = {
      getContext: () => ({ fillRect() {}, drawImage: (_bitmap, _x, _y, w, h) => { calls.drawn = [w, h]; } }),
      toBlob: (done, mime, quality) => {
        const size = sizes[calls.qualities.length];
        calls.qualities.push(quality);
        done(size ? { size, type: mime } : null);
      },
    };
    return calls.canvas;
  } };
  t.after(() => { delete globalThis.createImageBitmap; delete globalThis.document; });
  return calls;
}

test('only the image types the server accepts can be chosen', async () => {
  for (const type of ['image/heic', 'image/gif', 'image/svg+xml', 'application/pdf', '']) {
    await assert.rejects(compressPaymentProof(file(KB, type)), /JPG, PNG, atau WebP/, type || 'no type');
  }
  await assert.rejects(compressPaymentProof(null), /JPG, PNG, atau WebP/);
  for (const type of ALLOWED_PROOF_MIMES) assert.equal((await compressPaymentProof(file(KB, type))).mime, type);
});

test('a small screenshot is sent untouched so the transfer details stay sharp', async (t) => {
  const calls = canvas(t);
  const small = file(450 * KB, 'image/png');
  assert.deepEqual(await compressPaymentProof(small), { blob: small, mime: 'image/png', size: small.size });
  assert.deepEqual(calls.qualities, []);
  assert.equal((await compressPaymentProof(file(450 * KB + 1, 'image/png'))).mime, 'image/jpeg');
});

for (const [name, size, drawn] of [
  ['a landscape photo', { width: 4000, height: 3000 }, [1280, 960]],
  ['a long portrait screenshot', { width: 1080, height: 5400 }, [256, 1280]],
  ['a photo already within bounds', { width: 900, height: 700 }, [900, 700]],
  ['a one-pixel strip', { width: 1, height: 9000 }, [1, 1280]],
]) {
  test(`${name} keeps its proportions and is never enlarged`, async (t) => {
    const calls = canvas(t, size);
    await compressPaymentProof(file(5 * MB));
    assert.deepEqual(calls.drawn, drawn);
    assert.deepEqual([calls.canvas.width, calls.canvas.height], drawn);
    assert.equal(calls.closed, 1, 'the decoded photo must be released or low-memory phones crash');
  });
}

test('quality drops step by step until the photo fits the upload limit of the server', async (t) => {
  const calls = canvas(t, { sizes: [MAX_PROOF_BYTES + 1, null, MAX_PROOF_BYTES] });
  const result = await compressPaymentProof(file(9 * MB));
  assert.deepEqual(calls.qualities, [0.84, 0.72, 0.58]);
  assert.deepEqual([result.size, result.mime], [MAX_PROOF_BYTES, 'image/jpeg']);
});

test('a photo that cannot fit is refused with advice instead of failing at upload', async (t) => {
  const calls = canvas(t, { sizes: Array(3).fill(MAX_PROOF_BYTES + 1) });
  await assert.rejects(compressPaymentProof(file(9 * MB)), /terlalu besar/);
  assert.equal(calls.closed, 1);
});

test('an undecodable photo is sent as is when it fits, and refused when it does not', async (t) => {
  canvas(t, { decodes: false });
  const fits = file(MAX_PROOF_BYTES);
  assert.equal((await compressPaymentProof(fits)).blob, fits);
  await assert.rejects(compressPaymentProof(file(MAX_PROOF_BYTES + 1)), /tidak dapat dibaca/);
});

test('file sizes are readable', () => {
  for (const [bytes, text] of [[0, '0 KB'], [-5, '0 KB'], [NaN, '0 KB'], [undefined, '0 KB'], [1, '1 KB'], [1536, '2 KB'], [MB - 1, '1024 KB'], [MB, '1.0 MB'], [2.55 * MB, '2.5 MB']]) {
    assert.equal(formatBytes(bytes), text, String(bytes));
  }
});

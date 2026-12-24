import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';

const output = 'src/generated';
const jobs = [];
function asset(source, widths, quality, transparent = false) {
  const name = source.split('/').pop().split('.')[0];
  for (const width of widths) jobs.push({ source, name, width, quality, transparent });
}

asset('public/katsu.webp', [540, 960, 1536], 66);
asset('public/batik.webp', [640, 1120], 51);
asset('public/sulur.webp', [780], 56, true);
asset('src/assets/damask-pattern.jpg', [720], 48);
asset('src/assets/namirims-logo.png', [216], 83, true);
for (const name of ['ops-toolbox', 'queue-inbox', 'review-call', 'urgent-chess']) {
  asset('src/assets/illustrations/' + name + '.png', [300], 72, true);
}
for (const name of ['load-empty', 'load-light', 'load-medium', 'load-high', 'load-peak']) {
  asset('src/assets/illustrations/' + name + '.png', [128], 86, true);
}
asset('src/assets/illustrations/stamp-batik-crest.png', [720], 62, true);
for (const name of ['hero-1', 'hero-2', 'hero-3', 'hero-4', 'menu-5', 'menu-6']) {
  asset('src/assets/food/' + name + '.jpg', [216, 420, 840], 65);
}
for (let i = 1; i <= 4; i++) {
  asset('src/assets/food/hero-cutout-' + i + '.png', [216, 360, 540], 78, true);
}

async function encode({ source, name, width, quality, transparent }) {
  const bytes = await readFile(source);
  const original = await sharp(bytes).metadata();
  const actualWidth = Math.min(original.width, width);
  const path = join(output, name + '-' + actualWidth + '.avif');
  const signature = createHash('sha256').update(bytes).update(JSON.stringify([actualWidth, quality, transparent, sharp.versions.vips])).digest('hex');
  const stamp = path + '.hash';
  if (await readFile(stamp, 'utf8').catch(() => '') === signature &&
      await readFile(path).then(() => true, () => false)) return;
  await sharp(bytes)
    .resize({ width: actualWidth, withoutEnlargement: true, kernel: 'lanczos3' })
    .avif({ quality, effort: 4, chromaSubsampling: transparent ? '4:4:4' : '4:2:0' })
    .toFile(path);
  await writeFile(stamp, signature);
}

export async function prepareImages() {
  await mkdir(output, { recursive: true });
  // Limit parallel encodes on the production builder.
  for (let i = 0; i < jobs.length; i += 2) await Promise.all(jobs.slice(i, i + 2).map(encode));
}

import { readFile, writeFile } from 'node:fs/promises';
import { createElement, Suspense } from 'react';
import { renderToString } from 'react-dom/server';
import { LandingPage } from './node_modules/.prerender/LandingPage.js';

const shell = await readFile('dist/index.html', 'utf8');
const marker = '<div id="root"></div>';
if (!shell.includes(marker)) throw new Error('Missing React root in built HTML');

// Only the public route is prerendered. Prices and availability stay live.
// Match the lazy route’s Suspense boundary during hydration.
const landing = renderToString(createElement(Suspense, null, createElement(LandingPage)));
await writeFile('dist/index.html', shell.replace(marker, () => '<div id="root">' + landing + '</div>'));

for (const [route, title, description] of [
  ['order', 'Portal Pelanggan', 'Pilih paket katering, atur jadwal makan dan catat alergi.'],
  ['admin', 'Portal Dapur', 'Masuk untuk mengelola pesanan dan pengantaran Namirims.'],
]) {
  const html = shell
    .replace(/<title>.*?<\/title>/, '<title>' + title + ' · Namirims Catering</title>')
    .replace(/<meta name="description"[^>]*>/, '<meta name="description" content="' + description + '" />')
    .replace(/<link rel="canonical"[^>]*>/, '<meta name="robots" content="noindex" />')
    .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, '')
    .replace(marker, marker + '<noscript>Aktifkan JavaScript untuk masuk. <a href="/">Kembali ke beranda</a></noscript>');
  await writeFile('dist/' + route + '.html', html);
}

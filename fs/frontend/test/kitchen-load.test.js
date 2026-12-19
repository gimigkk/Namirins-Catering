import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { todayWibIso } from '../src/lib/wib.js';

test('the weekly calendar keeps Excel portions when the live manifest is empty', async (t) => {
  const vite = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, hmr: false, watch: null },
  });
  t.after(() => vite.close());
  const { HomePage } = await vite.ssrLoadModule('/src/pages/admin/HomePage.jsx');
  const day = { date: todayWibIso(), label: 'Hari ini', morning: 8, afternoon: 8, total: 16 };
  const html = renderToStaticMarkup(createElement(HomePage, {
    weeklyLoad: [{ weekLabel: 'Minggu ini', days: [day] }],
    todayStats: { morning: 0, afternoon: 0, skipsApproved: 0 },
    isPreviewMode: false,
    currentUser: { full_name: 'Admin' },
    drafts: [],
    customers: [],
    auditLogs: [],
  }));
  const [header, calendar] = html.split('id="beban-dapur-title"');
  assert.ok(header.includes('>0 porsi<'));
  assert.ok(calendar.includes('aria-label="Hari ini: 16 porsi"'));
  assert.ok(calendar.includes('>16</span> porsi'));
  assert.ok(calendar.includes('Pagi 8') && calendar.includes('Sore 8'));
});

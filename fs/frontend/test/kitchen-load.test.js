import { computeStatsFromDeliveries } from '../src/lib/manifestStats.js';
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
  const { HomePage } = await vite.ssrLoadModule('/src/pages/admin/home/HomePage.jsx');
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
  assert.match(calendar, /<dt[^>]*>Total<\/dt><dd[^>]*>16<\/dd>/);
  assert.match(calendar, /<dt[^>]*>Pagi<\/dt><dd[^>]*>8<\/dd>/);
  assert.match(calendar, /<dt[^>]*>Sore<\/dt><dd[^>]*>8<\/dd>/);
});

test('the weekly calendar footer shows upcoming summary instead of duplicating today', async (t) => {
  const vite = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, hmr: false, watch: null },
  });
  t.after(() => vite.close());
  const { HomePage } = await vite.ssrLoadModule('/src/pages/admin/home/HomePage.jsx');
  const today = todayWibIso();
  const addDays = (offset) => {
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + offset);
    return d.toISOString().slice(0, 10);
  };
  const days = [
    { date: today, label: 'Hari ini', morning: 5, afternoon: 6, total: 11 },
    { date: addDays(1), label: 'Besok', morning: 0, afternoon: 0, total: 0 },
    { date: addDays(2), label: 'Lusa', morning: 20, afternoon: 25, total: 45 },
    { date: addDays(3), label: 'Puncak', morning: 40, afternoon: 52, total: 92 },
  ];
  const html = renderToStaticMarkup(createElement(HomePage, {
    weeklyLoad: [{ weekLabel: 'Minggu ini', days }],
    todayStats: { morning: 5, afternoon: 6, skipsApproved: 1 },
    isPreviewMode: false,
    currentUser: { full_name: 'Admin' },
    drafts: [],
    customers: [],
    auditLogs: [],
  }));
  const [, calendar] = html.split('id="beban-dapur-title"');
  assert.ok(calendar.includes('Besok') && calendar.includes('Libur'));
  assert.ok(calendar.includes('Terpadat') && calendar.includes('>92<'));
  assert.ok(calendar.includes('7 hari') && calendar.includes('137 porsi'));
  assert.ok(!calendar.includes('<dt>Total</dt>'));
});

test('building totals include only scheduled meals for the selected day', () => {
  const row = { dorm_cluster: 'A2', status: 'SCHEDULED', session: 'morning', delivery_date: '2026-12-19' };
  const stats = computeStatsFromDeliveries([
    row, { ...row, session: 'afternoon' }, { ...row, dorm_cluster: 'A10' },
    { ...row, status: 'DELIVERED' }, { ...row, status: 'SKIPPED' },
    { ...row, status: 'CANCELLED' }, { ...row, delivery_date: '2026-12-20' },
  ], row.delivery_date);
  assert.deepEqual(stats, {
    morning: 2, afternoon: 1, skipsApproved: 1,
    buildings: [
      { name: 'A2', morning: 1, afternoon: 1 },
      { name: 'A10', morning: 1, afternoon: 0 },
    ],
  });
});

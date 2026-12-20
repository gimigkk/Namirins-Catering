export function computeStatsFromDeliveries(rows, date) {
  const stats = { morning: 0, afternoon: 0, skipsApproved: 0 };
  const buildings = new Map();
  for (const row of rows) {
    if (row.delivery_date && row.delivery_date !== date) continue;
    if (row.status === 'SKIPPED') stats.skipsApproved += 1;
    if (row.status !== 'SCHEDULED' || !['morning', 'afternoon'].includes(row.session)) continue;

    const name = row.dorm_cluster?.trim() || 'Tanpa gedung';
    if (!buildings.has(name)) buildings.set(name, { name, morning: 0, afternoon: 0 });
    buildings.get(name)[row.session] += 1;
    stats[row.session] += 1;
  }
  return {
    ...stats,
    buildings: [...buildings.values()].sort((a, b) => a.name.localeCompare(b.name, 'id', { numeric: true })),
  };
}

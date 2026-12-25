export function getLoadDescription(total) {
  if (!total || total <= 0) return 'Tidak ada jadwal masak';
  if (total <= 40) return 'Beban ringan';
  if (total <= 65) return 'Beban sedang';
  if (total <= 85) return 'Beban tinggi';
  return 'Beban sangat tinggi';
}

export function buildStampPath(w, h, r = 4.5, pitch = 14, minTab = 5) {
  if (!w || !h || w < r * 4 || h < r * 4) return '';
  const calc = (len) => {
    const avail = len - 2 * minTab;
    const count = Math.max(1, Math.floor((avail + (pitch - 2 * r)) / pitch));
    const used = (count - 1) * pitch + 2 * r;
    const start = (len - used) / 2;
    return { count, start };
  };
  const hx = calc(w);
  const vy = calc(h);
  const f = (n) => Number(n.toFixed(2));
  const parts = ['M 0 0'];
  for (let i = 0; i < hx.count; i += 1) {
    const x1 = hx.start + i * pitch;
    parts.push(`L ${f(x1)} 0 A ${r} ${r} 0 0 0 ${f(x1 + 2 * r)} 0`);
  }
  parts.push(`L ${f(w)} 0`);
  for (let i = 0; i < vy.count; i += 1) {
    const y1 = vy.start + i * pitch;
    parts.push(`L ${f(w)} ${f(y1)} A ${r} ${r} 0 0 0 ${f(w)} ${f(y1 + 2 * r)}`);
  }
  parts.push(`L ${f(w)} ${f(h)}`);
  for (let i = 0; i < hx.count; i += 1) {
    const x1 = w - (hx.start + i * pitch);
    parts.push(`L ${f(x1)} ${f(h)} A ${r} ${r} 0 0 0 ${f(x1 - 2 * r)} ${f(h)}`);
  }
  parts.push(`L 0 ${f(h)}`);
  for (let i = 0; i < vy.count; i += 1) {
    const y1 = h - (vy.start + i * pitch);
    parts.push(`L 0 ${f(y1)} A ${r} ${r} 0 0 0 0 ${f(y1 - 2 * r)}`);
  }
  parts.push('Z');
  return parts.join(' ');
}

const weekdays = ['', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];

export function deliveryDays(days) {
  if (!days?.length) return 'Hari pengantaran belum tersedia';
  const sorted = [...days].sort((a, b) => a - b);
  const names = sorted.map((day) => weekdays[day]);
  return sorted.length > 2 && sorted.at(-1) - sorted[0] === sorted.length - 1
    ? names[0] + '–' + names.at(-1)
    : names.join(', ');
}

export function packagePhoto(pkg) {
  if (pkg.sessions_allowed.length > 1) return pkg.meals_included > 20 ? 'hero-cutout-1' : 'hero-cutout-3';
  return pkg.sessions_allowed.includes('morning') ? 'hero-cutout-4' : 'hero-cutout-2';
}

export function selectedFirst(packages, code) {
  if (!code) return packages;
  const selected = packages.find((pkg) => pkg.code?.toUpperCase() === code.toUpperCase());
  if (!selected) return packages;
  return [selected, ...packages.filter((pkg) => pkg !== selected)];
}

// Show one option per session type before repeating the same schedule.
export function featuredFirst(packages) {
  const seen = new Set();
  const featured = [];
  const remaining = [];
  for (const pkg of packages) {
    const key = [...pkg.sessions_allowed].sort().join(',');
    (seen.has(key) ? remaining : featured).push(pkg);
    seen.add(key);
  }
  return [...featured, ...remaining];
}

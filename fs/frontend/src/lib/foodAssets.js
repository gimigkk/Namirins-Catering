// Vite fingerprints each AVIF. Both prerender and hydration use the same candidates.
const assets = import.meta.glob('../generated/*.avif', { eager: true, import: 'default' });
const sets = new Map();
for (const [path, src] of Object.entries(assets)) {
  const [, name, width] = path.match(/\/([^/]+)-(\d+)\.avif$/);
  if (!sets.has(name)) sets.set(name, []);
  sets.get(name).push({ src, width: Number(width) });
}

export function photo(name, sizes) {
  const variants = sets.get(name);
  if (!variants?.length) throw new Error('Missing responsive image: ' + name);
  const sorted = [...variants].sort((a, b) => a.width - b.width);
  return {
    src: sorted.at(-1).src,
    srcSet: sorted.map(({ src, width }) => src + ' ' + width + 'w').join(', '),
    sizes,
  };
}

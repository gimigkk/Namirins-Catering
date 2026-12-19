// Auto-discovers real Namirims kitchen photos in fs/frontend/src/assets/food/
const foodModules = import.meta.glob(
  '../assets/food/*.{jpg,jpeg,png,webp,JPG,JPEG,PNG,WEBP}',
  { eager: true, import: 'default' },
);

function findAsset(baseName) {
  const target = baseName.toLowerCase();
  for (const [path, url] of Object.entries(foodModules)) {
    const file = path.split('/').pop() || '';
    const stem = file.replace(/\.[^.]+$/, '').toLowerCase();
    if (stem === target) return url;
  }
  return null;
}

// 4 Transparent PNG Cutouts floating around the Hero display typography
export const HERO_FOOD_SLOTS = [
  {
    id: 'hero-cutout-1',
    fileHint: 'hero-cutout-1.png',
    dishTitle: 'Salad Sayur & Telur Rebus',
    caption: 'Selada Segar, Tomat, Telur & Saus Mayo',
    positionClass: 'lp-sticker-tl',
    parallaxY: -0.14,
    parallaxX: -0.05,
    isTransparentCutout: true,
    src: findAsset('hero-cutout-1'),
  },
  {
    id: 'hero-cutout-2',
    fileHint: 'hero-cutout-2.png',
    dishTitle: 'Bento Sapi & Gorengan Crispy',
    caption: 'Tumis Daging Sayur · Katsu & Nugget',
    positionClass: 'lp-sticker-tr',
    parallaxY: -0.09,
    parallaxX: 0.06,
    isTransparentCutout: true,
    src: findAsset('hero-cutout-2'),
  },
  {
    id: 'hero-cutout-3',
    fileHint: 'hero-cutout-3.png',
    dishTitle: 'Rice Bowl Orek Tempe Kemangi',
    caption: 'Orek Tempe Pedas · Tumis Buncis Telur',
    positionClass: 'lp-sticker-bl',
    parallaxY: -0.18,
    parallaxX: -0.04,
    isTransparentCutout: true,
    src: findAsset('hero-cutout-3'),
  },
  {
    id: 'hero-cutout-4',
    fileHint: 'hero-cutout-4.png',
    dishTitle: 'Paper Box Nasi Kuah & Telur',
    caption: 'Nasi Hangat Chili Flakes · Kuah Terpisah',
    positionClass: 'lp-sticker-br',
    parallaxY: -0.12,
    parallaxX: 0.05,
    isTransparentCutout: true,
    src: findAsset('hero-cutout-4'),
  },
];

// Full kitchen photography used across the Product Carousel & Menu Showcase
export const ALL_FOOD_BY_ID = {
  'hero-1': {
    id: 'hero-1',
    fileHint: 'hero-1.jpg',
    dishTitle: 'Bento Chicken Katsu Mentai',
    caption: 'Ayam Crispy Saus Mentai · Selada & Timun Segar',
    src: findAsset('hero-1'),
  },
  'hero-2': {
    id: 'hero-2',
    fileHint: 'hero-2.jpg',
    dishTitle: 'Rice Bowl Ayam Kecap & Mie',
    caption: 'Ayam Kecap Gurih · Mie Goreng & Pokcoy',
    src: findAsset('hero-2'),
  },
  'hero-3': {
    id: 'hero-3',
    fileHint: 'hero-3.jpg',
    dishTitle: 'Rice Bowl Ayam Teriyaki',
    caption: 'Ayam Teriyaki Bawang Goreng · Mix Sayur & Bakso',
    src: findAsset('hero-3'),
  },
  'hero-4': {
    id: 'hero-4',
    fileHint: 'hero-4.jpg',
    dishTitle: 'Bento Ayam Saus Asam Manis',
    caption: 'Bento 4 Sekat · Tumis Buncis & Saus Spesial',
    src: findAsset('hero-4'),
  },
  'menu-5': {
    id: 'menu-5',
    fileHint: 'menu-5.jpg',
    dishTitle: 'Bento Ceker Kecap & Salad Mayo',
    caption: 'Ceker Empuk Bumbu Kecap · Salad Wortel Mayo',
    src: findAsset('menu-5'),
  },
  'menu-6': {
    id: 'menu-6',
    fileHint: 'menu-6.jpg',
    dishTitle: 'Paket Nasi Kuah & Tahu Goreng',
    caption: 'Kuah Hangat Terpisah · Tahu Crispy & Bawang Goreng',
    src: findAsset('menu-6'),
  },
};

export const HERO_CENTER_FOOD = findAsset('hero-center');

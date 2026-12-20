// Static verified domain content for the Namirims Catering public landing page
// Paired 1:1 with the 6 real Namirims kitchen photos in fs/frontend/src/assets/food/

export const LANDING_PACKAGES = [
  {
    code: 'HARIAN_HEMAT_10',
<<<<<<< HEAD
    category: 'pagi',
    name: 'PAKET HEMAT PAGI',
    shortTag: '10 PORSI · PAGI',
=======
    category: 'siang',
    name: 'Paket Hemat Siang',
    shortTag: '10 Porsi / Siang',
>>>>>>> origin/landing-page
    meals: 10,
    priceIdr: 130000,
    perMealIdr: 13000,
    sessionsLabel: 'Makan Pagi saja',
    scheduleLabel: 'Senin - Sabtu',
    slotId: 'hero-1',
    summary: 'Khusus sesi makan pagi sebelum beraktivitas di kampus. Praktis dan selalu hangat.',
  },
  {
    code: 'HARIAN_NIKMAT_20',
    category: 'lengkap',
<<<<<<< HEAD
    name: 'PAKET NIKMAT PAGI & SORE',
    shortTag: '20 PORSI · PAGI & SORE',
=======
    name: 'Paket Nikmat Siang & Malam',
    shortTag: '20 Porsi / Siang & Malam',
>>>>>>> origin/landing-page
    meals: 20,
    priceIdr: 290000,
    perMealIdr: 14500,
    sessionsLabel: 'Makan Pagi & Sore',
    scheduleLabel: 'Senin - Sabtu',
    slotId: 'hero-2',
    summary: 'Dua sesi makan setiap hari kerja hingga Sabtu. Pagi beres, sore tidak perlu keluar kos.',
  },
  {
    code: 'HARIAN_KENYANG_24',
    category: 'lengkap',
    name: 'Paket Kenyang Lengkap',
    shortTag: '24 Porsi / 2 Minggu',
    meals: 24,
    priceIdr: 360000,
    perMealIdr: 15000,
    sessionsLabel: 'Makan Pagi & Sore',
    scheduleLabel: 'Senin - Sabtu',
    slotId: 'hero-4',
    summary: 'Kuota paling panjang untuk dua minggu penuh praktikum, bebas atur skip sebelum cut-off.',
  },
];

export const MENU_SHOWCASE_ITEMS = [
  {
    id: 'menu-katsu-mentai',
    filter: ['favorit', 'bento'],
<<<<<<< HEAD
    tag: 'BENTO FAVORIT · CUT-OFF 00:00',
    title: 'CHICKEN KATSU SAUS MENTAI',
=======
    tag: 'Bento Favorit / Cut-off 08:30',
    title: 'Chicken Katsu Saus Mentai',
>>>>>>> origin/landing-page
    meta: '1 Porsi Bento · Selada & Timun Segar · Saus Sachet',
    slotId: 'hero-1',
    pkgCode: 'HARIAN_HEMAT_10',
  },
  {
    id: 'menu-ayam-kecap-mie',
    filter: ['favorit', 'ricebowl'],
<<<<<<< HEAD
    tag: 'RICE BOWL · PAGI & SORE',
    title: 'RICE BOWL AYAM KECAP & MIE POKCOY',
=======
    tag: 'Rice Bowl / Siang & Malam',
    title: 'Rice Bowl Ayam Kecap & Mie Pokcoy',
>>>>>>> origin/landing-page
    meta: '1 Porsi Bowl Hangat · Ayam Glaze · Mie & Sayur Pokcoy',
    slotId: 'hero-2',
    pkgCode: 'HARIAN_NIKMAT_20',
  },
  {
    id: 'menu-teriyaki-bowl',
    filter: ['ricebowl'],
    tag: 'Rice Bowl / Ramah Alergi',
    title: 'Rice Bowl Ayam Teriyaki Mix Sayur',
    meta: 'Jagung, Wortel & Bakso · Taburan Bawang Goreng Renyah',
    slotId: 'hero-3',
    pkgCode: 'HARIAN_NIKMAT_20',
  },
  {
    id: 'menu-bento-asam-manis',
    filter: ['bento'],
    tag: 'Bento 4 Sekat / Lengkap',
    title: 'Bento Ayam Saus Asam Manis & Buncis',
    meta: 'Nasi Bawang Goreng · Ayam Crispy · Saus Terpisah',
    slotId: 'hero-4',
    pkgCode: 'HARIAN_KENYANG_24',
  },
  {
    id: 'menu-ceker-mayo',
    filter: ['favorit', 'bento'],
    tag: 'Bento Spesial / Salad Segar',
    title: 'Bento Ceker Kecap & Salad Mayo',
    meta: 'Ceker Empuk Bumbu Kecap · Selada & Salad Wortel Mayo',
    slotId: 'menu-5',
    pkgCode: 'HARIAN_HEMAT_10',
  },
  {
    id: 'menu-kuah-tahu',
    filter: ['ricebowl', 'bento'],
    tag: 'Paket Kuah Terpisah / Hangat',
    title: 'Nasi Kuah Kari & Tahu Goreng Tepung',
    meta: 'Kuah Dikemas Terpisah Anti Tumpah · Tahu Goreng Crispy',
    slotId: 'menu-6',
    pkgCode: 'HARIAN_KENYANG_24',
  },
];

export const SKIP_FEATURE_TABS = [
  {
    id: 'cutoff',
    label: 'CUT-OFF WIB',
    headline: 'Batas skip jelas: 00:00 WIB (H-1) untuk Makan Pagi dan 12:00 WIB untuk Makan Sore.',
    body: 'Selama diajukan sebelum jam cut-off hari yang sama, dapur langsung menyesuaikan jumlah masak. Tidak ada lagi skip yang lupa dicatat di jam sibuk.',
    ctaLabel: 'ATUR JADWAL DI /ORDER',
    ctaHref: '/order',
    stampType: 'clock',
  },
  {
    id: 'rollover',
    label: 'ROLLOVER +1 KUOTA',
    headline: 'Skip 1 sesi berarti +1 jadwal pengganti otomatis di akhir paketmu.',
    body: 'Kuota tidak pernah hangus. Kalau rencana kuliah berubah sebelum cut-off, klik Batalkan Skip maka porsi kembali dan slot pengganti paling akhir dihapus otomatis.',
    ctaLabel: 'LIHAT PAKET KUOTA',
    ctaHref: '#paket',
    stampType: 'rollover',
  },
  {
    id: 'twodoor',
    label: 'WEB & WHATSAPP',
    headline: 'Dua pintu masuk yang saling sinkron: Kalender Web /order dan Chat WhatsApp.',
    body: 'Bisa pilih tanggal langsung dari kalender web, atau cukup chat santai ke WhatsApp dapur ("Min besok pagi skip ya") untuk masuk antrean konfirmasi Admin.',
    ctaLabel: 'BUKA PORTAL /ORDER',
    ctaHref: '/order',
    stampType: 'channels',
  },
  {
    id: 'allergens',
    label: '9 PANTANGAN ALERGI',
    headline: 'Catatan alergi muncul jelas di manifest dapur setiap sesi masak.',
    body: 'Mendukung 9 pantangan alergi utama: udang, telur, kacang, susu, ikan, cumi, kepiting, gluten, dan kedelai, plus catatan bebas seperti wadah terpisah atau tidak pedas.',
    ctaLabel: 'ATUR PROFIL ALERGI',
    ctaHref: '/order',
    stampType: 'allergens',
  },
];

export const DELIVERY_CLUSTERS = [
  {
    code: '01',
    name: 'Asrama IPB',
    detail: 'Pengantaran rutin ke gedung & loker Asrama Kampus IPB Dramaga.',
  },
  {
    code: '02',
    name: 'Asrama Cifor',
    detail: 'Rute harian langsung ke Asrama & Kos sekitar Cifor.',
  },
  {
    code: '03',
    name: 'Kost Dramaga',
    detail: 'Area Bara, Babakan Raya, dan Dramaga Cantik.',
  },
];

export const LANDING_ALLERGENS = [
  'udang',
  'telur',
  'kacang',
  'susu',
  'ikan',
  'cumi',
  'kepiting',
  'gluten',
  'kedelai',
];

export const LANDING_FAQS = [
  {
    id: 'faq-cutoff',
    question: 'Kapan batas jam cut-off kalau mau skip makan?',
    answer:
      'Skip Makan Pagi wajib diajukan sebelum 00:00 WIB (H-1), dan Skip Makan Sore sebelum 12:00 WIB di hari yang sama. Lewat dari jam tersebut dapur sudah memasak sehingga porsi tetap dihitung terkirim.',
  },
  {
    id: 'faq-rollover',
    question: 'Apakah kuota hangus kalau saya skip sebelum cut-off?',
    answer:
      'Tidak hangus. Setiap 1 sesi skip sebelum cut-off otomatis digeser (+1 rollover) ke jadwal kosong berikutnya pada hari pengantaran Senin sampai Sabtu.',
  },
  {
    id: 'faq-cancel-skip',
    question: 'Bagaimana cara batal skip kalau jadwal kuliah berubah?',
    answer:
      'Selama belum lewat cut-off sesi yang sama, klik Batalkan Skip di halaman /order atau kirim chat ke WhatsApp Namirims. Jadwal makanmu langsung dikembalikan tanpa mengubah total kuota.',
  },
  {
    id: 'faq-sunday',
    question: 'Apakah hari Minggu ada pengantaran katering?',
    answer:
      'Tidak. Pengantaran rutin berlangsung Senin sampai Sabtu. Hari Minggu dapur libur dan tidak memotong kuota langgananmu.',
  },
  {
    id: 'faq-payment',
    question: 'Bagaimana cara bayar dan aktivasi paket langganan?',
    answer:
      'Pilih paket di halaman /order memakai nomor WhatsApp aktif, lalu konfirmasi transfer ke Admin Dapur. Setelah diverifikasi Admin, seluruh jadwal makanmu aktif otomatis.',
  },
];

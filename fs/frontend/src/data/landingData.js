// Static verified domain content for the Namirims Catering public landing page
// Paired 1:1 with the 6 real Namirims kitchen photos in fs/frontend/src/assets/food/

export const LANDING_PACKAGES = [
  {
    code: 'HARIAN_HEMAT_10',
    category: 'pagi',
    name: 'Paket Hemat Pagi',
    shortTag: '10 Porsi / Pagi',
    meals: 10,
    priceIdr: 130000,
    perMealIdr: 13000,
    sessionsLabel: 'Makan Pagi saja',
    scheduleLabel: 'Senin - Sabtu',
    photo: 'hero-cutout-4',
    summary: 'Khusus sesi makan pagi sebelum beraktivitas di kampus. Praktis dan selalu hangat.',
  },
  {
    code: 'HARIAN_NIKMAT_20',
    category: 'lengkap',
    name: 'Paket Nikmat Pagi & Sore',
    shortTag: '20 Porsi / Pagi & Sore',
    meals: 20,
    priceIdr: 290000,
    perMealIdr: 14500,
    sessionsLabel: 'Makan Pagi & Sore',
    scheduleLabel: 'Senin - Sabtu',
    photo: 'hero-cutout-3',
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
    photo: 'hero-cutout-2',
    summary: 'Kuota paling panjang untuk dua minggu penuh praktikum, bebas atur skip sebelum cut-off.',
  },
];

export const MENU_SHOWCASE_ITEMS = [
  {
    id: 'menu-katsu-mentai',
    filter: ['favorit', 'bento'],
    tag: 'Bento Favorit / Cut-off 00:00',
    title: 'Chicken Katsu Saus Mentai',
    meta: '1 Porsi Bento · Selada & Timun Segar · Saus Sachet',
    slotId: 'hero-1',
    pkgCode: 'HARIAN_HEMAT_10',
  },
  {
    id: 'menu-ayam-kecap-mie',
    filter: ['favorit', 'ricebowl'],
    tag: 'Rice Bowl / Pagi & Sore',
    title: 'Rice Bowl Ayam Kecap & Mie Pokcoy',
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
    ctaLabel: 'ATUR JADWAL MAKAN',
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
    headline: 'Dua pintu masuk yang saling sinkron: Kalender Web Portal dan Chat WhatsApp.',
    body: 'Bisa pilih tanggal langsung dari kalender web, atau cukup chat santai ke WhatsApp dapur ("Min besok pagi skip ya") untuk masuk antrean konfirmasi Admin.',
    ctaLabel: 'BUKA PORTAL MAHASISWA',
    ctaHref: '/order',
    stampType: 'channels',
  },
  {
    id: 'allergens',
    label: '9 PANTANGAN ALERGI',
    headline: 'Catatan alergi muncul jelas di daftar masak setiap sesi masak.',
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
    question: 'Kapan batas waktu skip makan?',
    answer:
      'Untuk makan pagi, ajukan skip sebelum pukul 00.00 WIB pada tanggal pengantaran. Untuk makan sore, ajukan sebelum pukul 12.00 WIB pada hari yang sama. Setelah itu, porsi tetap dihitung.',
  },
  {
    id: 'faq-rollover',
    question: 'Kalau saya skip, apakah kuota hangus?',
    answer:
      'Tidak. Setiap sesi yang kamu lewati akan diganti dengan satu sesi tambahan di akhir jadwal, pada hari pengantaran Senin–Sabtu.',
  },
  {
    id: 'faq-cancel-skip',
    question: 'Bagaimana cara batal skip kalau jadwal kuliah berubah?',
    answer:
      'Buka Jadwal & Skip di Portal Pelanggan, lalu pilih Batalkan Skip sebelum batas waktu sesi tersebut. Porsi kembali ke jadwal awal.',
  },
  {
    id: 'faq-sunday',
    question: 'Apakah hari Minggu ada pengantaran katering?',
    answer:
      'Tidak. Pengantaran rutin berlangsung Senin sampai Sabtu. Hari Minggu dapur libur dan tidak memotong kuota langgananmu.',
  },
  {
    id: 'faq-data',
    question: 'Untuk apa data pelanggan digunakan?',
    answer: 'Nomor WhatsApp digunakan untuk verifikasi akun dan komunikasi pesanan. Nama dan lokasi membantu tim mengantar makanan. Tim dapur bisa melihat alergi dan pantangan yang kamu isi di Profil & Alergi.',
  },
  {
    id: 'faq-payment',
    question: 'Bagaimana cara bayar dan aktivasi paket langganan?',
    answer:
      'Masuk ke Portal Pelanggan dengan nomor WhatsApp aktif. Pilih paket, ajukan langganan, lalu konfirmasikan transfer ke admin dapur. Jadwal makan akan aktif setelah admin memverifikasi pembayaran.',
  },
];

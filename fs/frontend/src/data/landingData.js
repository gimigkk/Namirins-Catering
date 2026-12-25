// Static verified domain content for the Namirims Catering public landing page
// Paired 1:1 with the 6 real Namirims kitchen photos in fs/frontend/src/assets/food/

export const MENU_SHOWCASE_ITEMS = [
  {
    id: 'menu-katsu-mentai',
    filter: ['favorit', 'bento'],
    tag: 'Bento Favorit / Cut-off 00:00',
    title: 'Chicken Katsu Saus Mentai',
    meta: '1 Porsi Bento, Selada & Timun Segar, Saus Sachet',
    slotId: 'hero-1',
  },
  {
    id: 'menu-ayam-kecap-mie',
    filter: ['favorit', 'ricebowl'],
    tag: 'Rice Bowl / Pagi & Sore',
    title: 'Rice Bowl Ayam Kecap & Mie Pokcoy',
    meta: '1 Porsi Bowl Hangat, Ayam Glaze, Mie & Sayur Pokcoy',
    slotId: 'hero-2',
  },
  {
    id: 'menu-teriyaki-bowl',
    filter: ['ricebowl'],
    tag: 'Rice Bowl / Ramah Alergi',
    title: 'Rice Bowl Ayam Teriyaki Mix Sayur',
    meta: 'Jagung, Wortel & Bakso, Taburan Bawang Goreng Renyah',
    slotId: 'hero-3',
  },
  {
    id: 'menu-bento-asam-manis',
    filter: ['bento'],
    tag: 'Bento 4 Sekat / Lengkap',
    title: 'Bento Ayam Saus Asam Manis & Buncis',
    meta: 'Nasi Bawang Goreng, Ayam Crispy, Saus Terpisah',
    slotId: 'hero-4',
  },
  {
    id: 'menu-ceker-mayo',
    filter: ['favorit', 'bento'],
    tag: 'Bento Spesial / Salad Segar',
    title: 'Bento Ceker Kecap & Salad Mayo',
    meta: 'Ceker Empuk Bumbu Kecap, Selada & Salad Wortel Mayo',
    slotId: 'menu-5',
  },
  {
    id: 'menu-kuah-tahu',
    filter: ['ricebowl', 'bento'],
    tag: 'Paket Kuah Terpisah / Hangat',
    title: 'Nasi Kuah Kari & Tahu Goreng Tepung',
    meta: 'Kuah Dikemas Terpisah Anti Tumpah, Tahu Goreng Crispy',
    slotId: 'menu-6',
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

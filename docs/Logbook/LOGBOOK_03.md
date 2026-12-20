Logbook Checkpoint 3
Final Checkpoint Asah 2026
Namirims Catering (A26-CS120)
Periode 17 sampai 21 Desember 2026


Rafid Harsyah Syauqirahman
FS001B6Y1481
AI Full-Stack Developer dan Project Lead

Deskripsi aktivitas

Pada periode ini, saya mengoordinasikan integrasi layanan Full-Stack, AI Engineering, dan Data Science untuk Namirims Catering. Saya mengembangkan backend untuk pengelolaan langganan, menghubungkan login Google dengan akun WhatsApp terverifikasi, serta mengintegrasikan Living Buffer agar pesan pelanggan yang dikirim berurutan dapat diproses sebagai satu permintaan. Saya juga menghubungkan draf permintaan dari AI dengan alur pemeriksaan dan persetujuan admin.

Saya menyempurnakan tampilan dashboard admin dan portal mahasiswa sesuai identitas visual Namirims Catering. Di sisi infrastruktur, saya mengatur deployment layanan aplikasi, AI, dan WhatsApp menggunakan Docker dan Coolify di Oracle Cloud. Saya memperbarui aturan cache agar pengguna memperoleh halaman terbaru dan menyiapkan deployment blue-green agar pembaruan web dan API dapat dilakukan tanpa memulai ulang PostgreSQL.

Sebagai Project Lead, saya turut mengoordinasikan persiapan Project Brief, membagi materi presentasi antaranggota, serta memeriksa kelengkapan dokumen pengumpulan akhir. Saya menyiapkan pembukaan presentasi dan pengenalan mitra berdasarkan hasil wawancara dengan pemilik katering.

Bukti pendukung

Aplikasi Namirims Catering
https://namirims.raftfeed.dev

Integrasi autentikasi Google dan WhatsApp
https://github.com/gimigkk/Namirins-Catering/commit/da4e60d60230b2666038cc32b572db1e953c1fc3

Implementasi deployment blue-green
https://github.com/gimigkk/Namirins-Catering/commit/f8cc8cf17288ec8e29100071d4c78c472abb37e6


Apta Adi Nur Fiansah
FS001B6Y0225
AI Full-Stack Developer

Deskripsi aktivitas

Pada periode ini, saya mengembangkan antarmuka Namirims Catering menggunakan React dengan mengutamakan kenyamanan pengguna ponsel. Saya menerapkan rancangan awal antarmuka ke dalam aplikasi, menyesuaikan cara frontend mengakses API, dan menyelaraskan pengelolaan sesi login dengan backend.

Saya membangun halaman utama yang memuat informasi layanan, katalog paket, navigasi, dan pertanyaan yang sering diajukan pelanggan. Saya menyempurnakan tampilan pilihan paket, menambahkan tombol interaktif, dan mengatur animasi saat pengguna menggulir halaman. Saya juga memperbaiki tata letak pilihan pada kalender skip serta menyelaraskan warna dan navigasi portal mahasiswa dan admin.

Saya menyiapkan konfigurasi navigasi halaman dan penerusan permintaan API di Vercel. Untuk presentasi akhir, saya turut menyiapkan penjelasan tentang hasil pengujian ketiga divisi, keterbatasan data operasional, dan rencana pengembangan produk.

Bukti pendukung

Aplikasi Namirims Catering
https://namirims.raftfeed.dev

Penyempurnaan navigasi, katalog paket, dan kalender skip
https://github.com/gimigkk/Namirins-Catering/commit/51ceaff41a26c91395f4602b2005aebdd8cd7849

Kode sumber frontend
https://github.com/gimigkk/Namirins-Catering/tree/main/fs/frontend


Ilham Edgar Maulana Goesasi
FS001B6Y0783
AI Full-Stack Developer

Deskripsi aktivitas

Pada periode ini, saya mengembangkan backend versi awal Namirims Catering beserta pengujian fungsionalnya. Saya menyiapkan otomatisasi build dan deployment melalui GitHub Actions dan Coolify untuk server Oracle Cloud berarsitektur ARM64. Saya juga memperbaiki konfigurasi koneksi database dan proses penerapan skema agar dapat dijalankan kembali dengan aman.

Saya menyempurnakan portal mahasiswa dan dashboard admin dengan mengelompokkan jadwal makan berdasarkan tanggal, memperjelas ringkasan dapur, dan memperbaiki formulir pelanggan. Pada tahap pemesanan, saya menambahkan pembayaran QRIS manual, penyimpanan bukti pembayaran secara privat, pemeriksaan kelengkapan alamat pengiriman, dan pilihan preferensi menu. Pelanggan juga dapat mengubah detail pengiriman dan catatan dapur sebelum menyelesaikan pesanan.

Saya mengoptimalkan pemuatan gambar melalui format AVIF dan menyesuaikan ukuran gambar dengan perangkat pengguna. Saya turut menyiapkan aset presentasi dan materi demonstrasi untuk menjelaskan arsitektur sistem, alur pemesanan mahasiswa, dan penggunaan dashboard admin.

Bukti pendukung

Aplikasi Namirims Catering
https://namirims.raftfeed.dev

Pembayaran QRIS dan penyimpanan bukti pembayaran
https://github.com/gimigkk/Namirins-Catering/commit/1f65f8811eef0f9ed438a762768a45bc606a3b94

Kode sumber Full-Stack
https://github.com/gimigkk/Namirins-Catering/tree/main/fs


Muhammad Hamdi Hakim
DS001B6Y1173
Data Science Specialist

Deskripsi aktivitas

Pada periode ini, saya mengintegrasikan analisis pola skip dan prediksi kebutuhan porsi makanan ke dalam sistem Namirims Catering. Saya menyesuaikan data historis sintetis, notebook analisis, dan proses pengisian data dengan skema 17 tabel PostgreSQL serta pembagian sesi makan pagi dan sore.

Saya mengimplementasikan proses prediksi kebutuhan dapur untuk 14 hari menggunakan LightGBM dan membandingkan hasilnya dengan metode Seasonal Naive. Saya juga menganalisis pola skip berdasarkan sesi makan dan lokasi pengiriman. Agar hasilnya dapat digunakan oleh pemilik katering, saya mengintegrasikan proses prediksi melalui worker backend dan menampilkan ringkasan kebutuhan dapur pada dashboard admin.

Saya mengaudit dataset clean_v2 untuk memeriksa potensi kebocoran data, memperketat pemeriksaan kelengkapan sesi operasional, serta mencocokkan hasil analisis pada CSV, database, API, dan antarmuka aplikasi. Saya juga memperbarui README dan menyiapkan materi presentasi mengenai hasil evaluasi model serta keterbatasan prediksi yang masih menggunakan data simulasi.

Bukti pendukung

Integrasi prediksi dan dashboard analitik
https://github.com/gimigkk/Namirins-Catering/commit/2359f2233fc94ecbcbb34ea66d692947555d2175

Kode sumber Data Science
https://github.com/gimigkk/Namirins-Catering/tree/main/ds

Dokumentasi hasil analisis
https://github.com/gimigkk/Namirins-Catering/blob/main/README.md


Gilang Muhamad Widiagung
AE001B6Y0672
Next-Gen AI Engineer

Deskripsi aktivitas

Pada periode ini, saya menyempurnakan integrasi Passive Listening Pipeline (PaLiPi) dan Agentic Reply Bot dengan layanan WhatsApp dan backend Namirims Catering. Saya menyesuaikan konfigurasi 9router-go, format keluaran JSON, batas waktu pengajuan skip, serta penanganan permintaan ketika layanan model terlalu lama merespons.

Saya memperbaiki aturan yang menentukan kapan bot boleh membalas pesan dan kapan percakapan perlu diserahkan kepada admin. Saya juga memperkuat penanganan pertanyaan di luar konteks katering. Bersama rekan AI Engineering, saya mengintegrasikan hasil evaluasi perilaku bot dan memverifikasi 83 skenario percakapan menggunakan data sintetis.

Pada dashboard admin, saya menyempurnakan tampilan daftar pengiriman dapur, antrean persetujuan draf AI, dan pengaturan bot. Saya juga memperbarui dokumentasi teknis serta tautan model untuk evaluator dan menyiapkan penjelasan mengenai cara kerja PaLiPi dan Agentic Reply Bot untuk presentasi akhir.

Bukti pendukung

Penyempurnaan balasan WhatsApp dan verifikasi 83 skenario
https://github.com/gimigkk/Namirins-Catering/commit/29cde9a26b9b3905f628baf5d041af64b9974c12

Kode sumber AI Engineering
https://github.com/gimigkk/Namirins-Catering/tree/main/ae

Dokumentasi API AI
https://namirims.raftfeed.dev/ai/docs


Naufal Indra Rizky
AE001B6Y1350
Next-Gen AI Engineer

Deskripsi aktivitas

Pada periode ini, saya mengevaluasi dan memperbaiki perilaku Agentic Reply Bot WhatsApp pada Namirims Catering. Saya memperluas skenario pengujian untuk memeriksa kemampuan bot dalam memahami konteks percakapan, mengikuti SOP katering, dan mengenali situasi yang memerlukan penanganan langsung oleh admin.

Saya meninjau transkrip percakapan berdasarkan tujuh aspek kualitas respons, yaitu keramahan, kesesuaian dengan SOP, batas kewenangan, frekuensi balasan, transparansi, kewajaran bahasa, dan karakter komunikasi bot. Berdasarkan hasil peninjauan tersebut, saya menyesuaikan kebijakan respons dan konfigurasi model Hydrogen Medium. Saya juga menguji cara bot menghadapi pertanyaan di luar konteks serta menentukan kapan bot perlu berhenti membalas dan menyerahkan percakapan kepada admin.

Saya mendokumentasikan temuan dan perbaikan dalam laporan evaluasi agar tim dapat memeriksa kembali perilaku bot saat integrasi. Untuk presentasi akhir, saya menyiapkan penjelasan tentang masalah operasional mitra, pilihan layanan melalui web dan WhatsApp, serta peran pemilik katering dalam memeriksa draf permintaan dari AI.

Bukti pendukung

Perbaikan kebijakan respons dan skenario evaluasi AI
https://github.com/gimigkk/Namirins-Catering/commit/16a94cbd82089b6e518e9b751dd0df1ae7b419b1

Laporan evaluasi perilaku Agentic Reply Bot
https://github.com/gimigkk/Namirins-Catering/blob/main/ae/reports/handoff_naufal_report.md

Integrasi hasil evaluasi ke branch utama
https://github.com/gimigkk/Namirins-Catering/commit/8c2be8560aedd01423dc994a71c1a2bee7dcae45
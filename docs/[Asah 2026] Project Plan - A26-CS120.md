# &#91;Asah 2026\] Project Plan - A26-CS120

Nov 10, 2026 · @gim

Dokumen Project Plan Asah 2026 led by Dicoding supported by GoTo.

**ID Tim Capstone Project:** A26-CS120

**Nama UMKM:** Namirimis Catering

**Bidang UMKM:** Food & Beverages

**Judul Use Case:** Sistem Terpadu Manajemen Catering Harian: Dashboard Operasional Owner dan Intake Pemesanan Mandiri Berbasis Web & WhatsApp Agentic AI dengan Passive Listening Fallback

**Tautan Dokumen Use Case:** \[Tempel tautan Google Docs dokumen use case, akses "Anyone with the link can view"\]

**Daftar Anggota:**

1. FS001B6Y1481 – Rafid Harsyah Syauqirahman – AI Full-Stack Developer – Aktif
2. AE001B6Y0672 – Gilang Muhamad Widiagung – Next Gen AI Engineer – Aktif
3. &#91;ID Peserta 3\] – \[Nama Anggota 3\] – Full-Stack – \[Aktif/Tidak Aktif\]
4. &#91;ID Peserta 4\] – \[Nama Anggota 4\] – Gen AI – \[Aktif/Tidak Aktif\]
5. &#91;ID Peserta 5\] – \[Nama Anggota 5\] – Data Science – \[Aktif/Tidak Aktif\]
6. &#91;ID Peserta 6\] – \[Nama Anggota 6\] – Data Science – \[Aktif/Tidak Aktif\]

## A. Ringkasan Eksekutif

Namirims Catering melayani katering harian untuk mahasiswa di asrama dan kos sekitar IPB Dramaga. Pencatatan pesanan rutin dan pengajuan skip jadwal makan masih dipindahkan manual dari chat WhatsApp ke spreadsheet. Saat jam sibuk menjelang cutoff (siang 08.30 WIB, malam 15.00 WIB), Owner sering membaca pesan tetapi lupa mencatatnya, sehingga porsi tetap dimasak, kuota pelanggan tidak sinkron, dan sekitar 1-2 jam kerja per hari habis untuk sinkronisasi data.

Pengguna utama adalah Owner/Admin katering. Pengguna lain adalah mahasiswa pelanggan.

Solusinya adalah sistem informasi web terpadu pengganti spreadsheet dengan dua pintu masuk: (1) Web Portal pelanggan untuk memilih paket dan tanggal skip lewat kalender, dan (2) WhatsApp Passive Listening AI (PaLiPi) yang menyimak percakapan pelanggan dan admin, lalu mengisi formulir aksi secara otomatis. Model Qwen3-1.7B LoRA (clean_v2) + GGUF Q4_K_M (dengan Intern-Decision-4B sebagai baseline evaluasi awal) membaca intent, tanggal, sesi, dan catatan diet, sedangkan cutoff dicek deterministik di kode. Semua hasil masuk antrean review (human-in-the-loop): Owner melihat cuplikan chat berdampingan dengan formulir terisi, lalu menyetujui dengan satu klik. Manifes dapur hanya berubah setelah persetujuan. Di luar jam admin, bot membalas memakai data kuota dan jadwal asli dari database dan hanya membuat draf, tidak mengubah manifes.

Fitur utama: Web Portal pelanggan, Admin Kitchen Manifest Dashboard (porsi per sesi dan asrama, catatan diet), antrean review AI, serta analitik Data Science (tren skip dan prakiraan porsi 7 hari).

Manfaat yang diharapkan: pengajuan skip tidak lagi terlewat, waktu administrasi harian berkurang, dan risiko pemborosan bahan berkurang. Hasil capstone berupa prototype/MVP untuk demonstrasi dan validasi, bukan jaminan implementasi produksi.

## B. Cakupan Proyek dan Hasil Kerja

Alur penggunaan utama: Mahasiswa pelanggan mengirim chat WhatsApp (misalnya skip makan siang besok) atau memilih tanggal skip di Web Portal → sistem menghimpun pesan ke buffer percakapan, model AI membaca intent, tanggal, dan sesi, lalu gerbang kode memeriksa cutoff → draf yang sudah terisi otomatis masuk antrean review → Owner membaca cuplikan chat di samping formulir, mengoreksi bila perlu, lalu menyetujui satu klik → manifes dapur dan tanda terima WhatsApp diperbarui → Owner melihat jumlah porsi masak per sesi dan per asrama di dashboard. Skip dari Web Portal divalidasi cutoff di backend dan langsung tercatat.

Tanggung jawab per anggota: Rafid (Full-Stack, ketua proyek), Anggota 3 (Full-Stack), Gilang (Gen AI), Anggota 4 (Gen AI), Anggota 5 dan Anggota 6 (Data Science). Ganti dengan nama setelah daftar anggota di atas lengkap.

| Fitur / hasil kerja | Wajib / tambahan | Indikator Keberhasilan | Penanggung jawab |
| --- | --- | --- | --- |
| Web Portal pelanggan: registrasi paket dan kalender skip tanggal/sesi | Wajib | Pelanggan memilih tanggal dan sesi lalu simpan; data tampil di riwayat; skip setelah cutoff (siang 08.30, malam 15.00 WIB) ditolak dengan pesan jelas; dapat dibuka di ponsel. | Rafid (FS), Anggota 3 (FS) |
| Admin Kitchen Manifest Dashboard | Wajib | Jumlah porsi masak per sesi dan per asrama beserta catatan diet tampil dan berubah setelah skip atau persetujuan draf, dalam kurang dari 3 detik. | Rafid, Anggota 3 |
| Backend REST API (/api/v1/\*) dan database PostgreSQL | Wajib | Langganan, skip, draf review, dan manifes tersimpan dan konsisten; pesan WhatsApp dengan wamid sama tidak diproses dua kali; manifes hanya berubah setelah persetujuan admin. | Rafid |
| Antrean review (HITL): cuplikan chat berdampingan dengan formulir terisi otomatis | Wajib | Draf AI tampil dengan chat dan profil pelanggan (alergi, sisa kuota, asrama); Owner dapat mengedit tanggal/sesi langsung lalu menyetujui satu klik; ada loading dan toast berhasil/gagal. | Anggota 3, Rafid |
| Panduan penggunaan untuk Owner dan deploy ke URL publik | Wajib | Panduan PDF atau video singkat tersedia; aplikasi dapat dibuka lewat browser ponsel dan laptop tanpa menjalankan kode lokal. | Anggota 3, Rafid |
| Validasi Joi, penanganan error, dan log keputusan AI di database | Tambahan | Input salah ditolak dengan pesan jelas; aplikasi tetap bisa dipakai saat layanan AI gagal; setiap keputusan AI tersimpan. | Rafid |
| Layanan model FastAPI: POST /v1/decision, POST /v1/predict-intent, GET /health, dokumentasi Swagger | Wajib (Swagger tambahan) | Backend dapat memanggil layanan; format request/response mengikuti kontrak API yang disepakati; input tidak valid mengembalikan pesan error jelas. | Gilang |
| Model keputusan kustom: Qwen3-1.7B LoRA (clean_v2) + GGUF Q4_K_M (baseline evaluasi awal: Intern-Decision-4B), preprocessing percakapan, penanggalan relatif dengan kalender 0-8 hari | Wajib | Model menghasilkan intent, sesi, dan tanggal terstruktur; dokumentasi masalah, pengguna, dan penanganan sebelum solusi ada di README. | Gilang, Naufal Indra Rizky |
| Perbandingan Base, LoRA v1, dan LoRA v3 pada 600 skenario tersegel | Wajib | Tabel metrik sama (exact match, akurasi aksi dan tanggal, VRAM, latensi) di README beserta alasan model terpilih; target v3 exact match 93,5% atau lebih (v1 saat ini 89,67%), hasil dilaporkan apa adanya. | Gilang, Anggota 4 |
| Living buffer: debounce 2,5 detik, pembatalan inferensi lama, UPSERT satu draf per pelanggan | Wajib | Tiga pesan beruntun satu pelanggan menghasilkan satu draf yang mengikuti ralat terakhir, bukan tiket ganda. | Gilang, Rafid |
| Fitur generatif: bot balasan malam dua langkah (ambil data dari database lalu susun balasan dengan API LLM proprietary) | Wajib | Balasan memuat kuota dan jadwal sesuai database; bot hanya membuat draf dan tidak mengubah manifes; pertanyaan di luar konteks ditolak sopan. | Anggota 4 |
| Integrasi WhatsApp Cloud API (nomor uji) | Tambahan | Pesan dari nomor uji masuk webhook dan memunculkan draf di antrean review. | Rafid, Gilang |
| Uji pola komuter (skip tidak berurutan) dan LoRA v3.1 | Tambahan | 50 skenario uji komuter dijalankan; hasil v3 dan v3.1 dibandingkan. | Gilang |
| Data wrangling file Excel operasional: gathering, assessing, cleaning, dan kamus data | Wajib | Tiga tahap terdokumentasi; data bersih tanpa identitas pelanggan; kamus data dipakai tim Full-Stack dan Gen AI. | Anggota 5 (DS) |
| Analisis bisnis: fluktuasi porsi, pola skip, risiko pemborosan bahan, dan rekomendasi | Wajib | Pertanyaan bisnis terjawab dengan grafik dan penjelasan; rekomendasi didukung data; angka diperiksa ulang sebelum dipakai. | Anggota 5, Anggota 6 (DS) |
| Dataset percakapan sintetis berlabel (1.740 data latih dan 600 data uji tersegel) | Wajib | Sumber dan cara pembuatan didokumentasikan dan diberi label sintetis; audit 5 rubrik dan uji kebocoran latih-uji menghasilkan 0 dialog sama. | Anggota 5, Gilang |
| Prakiraan kebutuhan porsi 7 hari (Prophet atau LightGBM, minimal dua model dibandingkan) | Tambahan | Model diuji pada data yang disisihkan dengan metrik kesalahan prediksi; hasil tampil di dashboard admin. | Anggota 6 (DS) |
| Widget analitik tertanam di dashboard admin (tren skip dan prakiraan porsi) | Tambahan | Widget tampil di dashboard yang sudah di-deploy dan membaca data hasil DS. | Anggota 6, Rafid |
| Ekstraksi alergen dari catatan diet (NER) | Tambahan | Alergen umum (udang, kacang, telur, susu, gluten) terpetakan ke daftar terstruktur pada contoh uji. | Anggota 5 |
| Pengujian menyeluruh dan dokumentasi (README, Project Brief, slide, video 10 menit) | Wajib | Semua skenario pada bagian F lulus atau tercatat; README memuat setup, tautan model, dan cara menjalankan. | Semua anggota |

Yang tidak dikerjakan: integrasi pembayaran otomatis (payment gateway atau auto-debit); pelacakan kurir GPS; otomasi kampanye media sosial (perluasan pasar); modul pembukuan laba-rugi; mutasi manifes otomatis tanpa persetujuan admin; penggunaan di operasional produksi UMKM tanpa evaluasi lanjutan.

Hasil akhir yang dikumpulkan: aplikasi web yang dapat dibuka lewat browser (Web Portal dan Admin Dashboard); layanan API model FastAPI beserta adapter model di Google Drive (akses dibagikan ke capstone@student.devacademy.id); kode sumber dan README; data bersih, kamus data, dan notebook analisis; laporan perbandingan model; panduan penggunaan; catatan hasil pengujian; Project Brief, slide, dan video presentasi.

Perubahan dari use case: Tidak ada perubahan pada masalah prioritas, pengguna utama, dan alur utama. Satu penegasan: AI bekerja dalam dua mode, yaitu mendengarkan pasif saat admin aktif dan bot membalas otomatis di luar jam admin, dan keduanya hanya membuat draf yang harus disetujui Owner.

## C. Jadwal Pengerjaan

Pengerjaan mengikuti periode resmi 20 November sampai 20 Desember 2026. Alur utama ditargetkan berjalan di URL publik pada akhir minggu ketiga (10 Desember). Pengujian dimulai sejak fitur pertama selesai. Sesi mentoring wajib dijadwalkan pada minggu 2 atau 3 (periode 23 November sampai 13 Desember).

| Waktu | Pekerjaan | Hasil yang ditargetkan | Penanggung jawab |
| --- | --- | --- | --- |
| Minggu 1: 20-26 Nov 2026 | Sepakati kontrak API (endpoint, payload, kode error) antara Full-Stack, Gen AI, dan Data Science; siapkan skema PostgreSQL dan kerangka Vite React dan Express; wrangling data Excel (gathering dan assessing) dan kamus data; selesaikan evaluasi LoRA v3 pada 600 skenario; layanan FastAPI /v1/decision dan /health; siapkan akun WhatsApp Cloud API dan API LLM | Kontrak API tertulis; skema database dan repositori siap; temuan assessing data dan kamus data versi awal; hasil perbandingan Base, v1, v3 tercatat; FastAPI dapat dipanggil dari backend | Rafid, Anggota 3, Gilang, Anggota 4, Anggota 5 |
| Minggu 2: 27 Nov-3 Des 2026 | Web Portal (registrasi paket, kalender skip, validasi cutoff) dan endpoint skip dan langganan; Admin Manifest Dashboard versi awal; living buffer, debounce, dan UPSERT draf; webhook WhatsApp; bot malam dua langkah; cleaning data, analisis bisnis, dan model prakiraan versi awal; booking sesi mentoring | Portal dan dashboard berjalan di lingkungan staging; webhook menghasilkan draf; data bersih dan draf analisis tersedia; hasil uji fitur dicatat | Rafid, Anggota 3, Gilang, Anggota 4, Anggota 5, Anggota 6 |
| Minggu 3: 4-10 Des 2026 | Integrasi end-to-end: WhatsApp, buffer, layanan AI, antrean review, persetujuan, manifes; antrean review dengan chat berdampingan dan edit langsung; widget analitik tertanam; deploy aplikasi dan layanan model; isi Laporan Kemajuan (4-6 Des); sesi mentoring | Alur utama berjalan di URL publik pada 10 Des; fitur dibekukan; hasil analisis dan prakiraan tampil di dashboard | Rafid, Anggota 3, Gilang, Anggota 4, Anggota 6 |
| Minggu 4: 11-20 Des 2026 | Pengujian menyeluruh (alur normal, input salah, melewati cutoff, layanan AI mati), perbaikan, README, panduan penggunaan, slide, video 10 menit, Project Brief; uji coba bersama Owner bila PIC bersedia; pengumpulan final dan 360 Feedback | Semua deliverable terkumpul paling lambat 20 Des pukul 23.59 WIB; catatan hasil uji dan perbaikan lengkap | Semua anggota |

Demo kepada PIC UMKM dan final survey mengikuti jadwal resmi program (24-31 Desember 2026); bukti dokumentasi demo dilampirkan setelahnya.

## D. Sumber Daya Proyek

| Sumber daya / fungsi | Ketersediaan / izin | Batas pemakaian | Pilihan pengganti |
| --- | --- | --- | --- |
| File operasional Excel "2026-2027 Catering Namirims.xlsx" (3 lembar): wrangling, analisis bisnis, prakiraan porsi | Tersedia dari Owner; hanya untuk keperluan capstone | Identitas pelanggan disamarkan; berupa snapshot historis, bukan database dinamis; tidak dipublikasikan | Data sintetis berlabel buatan tim |
| Dataset percakapan sintetis (1.740 data latih, 600 data uji tersegel) untuk melatih dan menguji model | Tersedia; dibangkitkan tim secara sintetis dengan LLM pengajar berdasarkan struktur data UMKM, lalu diaudit dengan 5 rubrik dan uji kebocoran latih-uji | Bukan percakapan asli pelanggan; selalu diberi label sintetis | Menambah data sintetis baru atau contoh chat nyata yang disamarkan dengan izin Owner |
| Model dasar Qwen3-1.7B LoRA (clean_v2) + GGUF Q4_K_M (HuggingFace; Intern-Decision-4B sebagai baseline evaluasi awal), QLoRA/PEFT, llama.cpp, PyTorch | Tersedia (open-source, lisensi model dasar dicek); adapter dan GGUF hasil latih disimpan di Google Drive | VRAM kurang dari 4 GB agar muat di GPU 8 GB (dan berjalan di CPU via GGUF Q4_K_M); latih di Google Colab dengan kuota gratis terbatas | Memakai adapter LoRA v1 yang sudah dievaluasi |
| GPU lokal NVIDIA RTX 4060 Laptop 8 GB untuk menjalankan layanan model | Tersedia (laptop anggota tim) | Hanya aktif saat laptop menyala dan terhubung internet | Menjalankan layanan di GPU Google Colab sementara |
| API LLM proprietary (misalnya Gemini API paket gratis) untuk menyusun balasan bot malam | Perlu disiapkan; kunci API disimpan di environment server, tidak di repositori | Kuota gratis terbatas | Balasan berbasis templat dari data database atau SLM lokal |
| WhatsApp Cloud API nomor uji | Perlu disiapkan lewat akun pengembang | Hanya nomor uji terdaftar; tidak untuk produksi | Simulator webhook di backend dengan payload contoh |
| React, Vite, Tailwind CSS, Recharts, Node.js/Express, Joi, PostgreSQL | Tersedia (open-source) | Hosting layanan gratis (misalnya Vercel, Render) punya batas dan jeda bangun layanan | Layanan hosting gratis lain |
| Python: FastAPI, pandas, scikit-learn, Prophet atau LightGBM | Tersedia (open-source) | Tidak ada | Tidak diperlukan |
| GitHub (privat), papan tugas, dan spreadsheet bersama untuk kolaborasi dan catatan uji | Tersedia | Repositori privat sesuai ketentuan program | Tidak diperlukan |

Alur kerja aplikasi: Mahasiswa memakai Web Portal (React) → backend Express memvalidasi cutoff, menyimpan ke PostgreSQL → Admin Dashboard membaca data dari backend. Jalur WhatsApp: pesan masuk ke webhook backend (pesan ganda dibuang berdasarkan wamid) → disimpan di buffer percakapan dan ditunda 2,5 detik untuk menunggu pesan susulan → backend memanggil layanan FastAPI (POST /v1/decision) yang menjalankan Qwen3-1.7B LoRA (clean_v2) + GGUF Q4_K_M untuk membaca intent, sesi, dan tanggal → gerbang kode memeriksa cutoff 08.30 dan 15.00 WIB → backend menyimpan draf ke antrean review → Owner meninjau dan menyetujui → backend menulis manifes dapur, mengirim tanda terima, dan mengosongkan buffer. Di luar jam admin, model memilih data yang dibutuhkan, backend mengambil kuota dan jadwal dari database, lalu API LLM menyusun balasan; bot hanya membuat draf. Frontend tidak memanggil layanan AI langsung, sehingga kunci API dan alamat layanan tetap di server. Jika layanan AI gagal, chat tetap masuk antrean dengan status tertunda dan Owner dapat mengisi draf secara manual.

## E. Risiko dan Cara Mengatasinya

| Kendala dan dampak | Cara menangani | Rencana cadangan | Penanggung jawab |
| --- | --- | --- | --- |
| Layanan model butuh GPU dan hosting gratis tidak menyediakannya; jika laptop mati atau koneksi putus, AI tidak merespons | Jalankan layanan FastAPI di laptop RTX 4060 lewat tunnel HTTPS, pantau lewat /health, dan jadwalkan jam aktif untuk uji dan demo | Pindah ke GPU Google Colab; bila tetap gagal, chat masuk antrean berstatus tertunda dan Owner mengisi draf manual lewat tombol "Process Manually" | Gilang, Rafid |
| Hasil LoRA v3 belum selesai atau di bawah target 93,5%; perbandingan model tertunda | Selesaikan latih v3 di minggu 1 dan evaluasi dengan metrik yang sama pada 600 skenario | Pakai LoRA v1 (89,67%) dan laporkan hasil v3 apa adanya | Gilang, Anggota 4 |
| Akurasi pada chat nyata lebih rendah dari data sintetis (v1 pada set adversarial: 78% exact match); draf bisa salah | Semua keputusan AI wajib disetujui Owner, tanggal dan sesi bisa diedit langsung, cutoff dicek di kode bukan oleh model | Tambah contoh chat nyata yang disamarkan (dengan izin Owner) ke data uji | Gilang, Anggota 4 |
| Kontrak API antar tim belum final (skema masih sementara); integrasi mundur | Kunci endpoint, payload, dan kode error di minggu 1 dalam satu dokumen bersama | Server tiruan FastAPI yang mengembalikan contoh payload agar Full-Stack tidak menunggu | Rafid, Gilang |
| Data Excel mengandung data pribadi atau berantakan; analisis tertunda dan ada risiko izin | Samarkan nama dan nomor telepon sebelum dipakai, sepakati format data dengan Owner lewat PIC | Gunakan data sintetis berlabel untuk pengujian | Anggota 5 |
| Kuota API LLM habis atau lambat; bot malam tidak membalas | Atur batas waktu dan coba ulang, simpan hasil data database yang sering dipakai | Balasan berbasis templat dari database atau SLM lokal | Anggota 4 |
| Akses WhatsApp Cloud API terbatas (nomor uji, verifikasi akun) | Siapkan akun di minggu 1 | Simulator webhook dengan payload contoh | Rafid |
| Hosting gratis lambat atau tertidur saat demo | Uji dan hangatkan layanan sebelum demo, uji akses dari ponsel | Deploy ulang ke layanan gratis lain; siapkan rekaman layar cadangan | Rafid, Anggota 3 |
| Fitur tambahan menggeser alur utama; waktu empat minggu terbatas | Kerjakan fitur Wajib lebih dulu dan bekukan fitur pada 10 Desember | Pangkas fitur Tambahan | Rafid |
| Anggota berhalangan atau PIC UMKM sulit dihubungi | Pembagian tugas tertulis, pertemuan internal mingguan, satu penghubung ke PIC, jadwal demo dikonfirmasi lebih awal | Alihkan tugas sesuai learning path; laporkan ke Tim Asah bila perlu | Rafid |

## F. Rencana Pengujian

| Fitur yang diuji | Cara menguji | Hasil yang diharapkan | Penanggung jawab |
| --- | --- | --- | --- |
| Skip lewat Web Portal | Pilih tanggal dan sesi sebelum cutoff lalu simpan; ulangi tanpa memilih tanggal atau sesi; ulangi untuk makan siang hari ini pukul 08.45 WIB | Skip valid tersimpan dan tampil di riwayat; input kosong ditolak dengan pesan untuk mengisinya; permintaan setelah cutoff ditolak dengan status LUNCH\_CUTOFF\_EXCEEDED | Anggota 3, Rafid |
| Keputusan AI (/v1/decision) | Kirim chat contoh untuk tiap intent (skip, batal skip, diet, perpanjang paket, bahaya makanan, ragu-ragu, tanya menu), termasuk pesan kosong, teks tidak jelas, dan tanggal ambigu | Intent, tanggal, dan sesi sesuai label; bahaya makanan menjadi ESCALATE\_OWNER; ragu-ragu menjadi permintaan klarifikasi tanpa tanggal; input kosong atau tidak valid ditolak dengan pesan error jelas | Gilang |
| Perbandingan model | Jalankan datasets/run\_all\_sealed\_benchmark.py untuk Base, v1, dan v3 pada 600 skenario; jalankan pemeriksa kebocoran latih-uji | Tabel metrik yang sama untuk ketiga konfigurasi; VRAM di bawah 4 GB; latensi rata-rata di bawah 1,5 detik; 0 dialog sama antara data latih dan uji | Gilang, Anggota 4 |
| Living buffer dan draf | Kirim tiga pesan beruntun ("Min", "mau libur besok", "eh gajadi, jumat aja"); kirim pesan baru saat inferensi berjalan; kirim wamid yang sama dua kali | Satu draf per pelanggan mengikuti ralat terakhir; inferensi lama dibatalkan; pesan ganda diabaikan | Rafid, Gilang |
| Antrean review dan persetujuan | Buka draf, cocokkan chat dengan formulir, edit tanggal langsung, klik setujui; coba setujui dengan tanggal kosong | Manifes berubah sesuai data setelah disetujui dan buffer dikosongkan; tanggal kosong ditolak dengan pesan; toast berhasil atau gagal tampil | Anggota 3, Rafid |
| Manifest dashboard | Bandingkan jumlah porsi dashboard dengan hitungan manual dari data uji; ubah satu skip lalu ukur waktu pembaruan | Angka sama dengan hitungan manual; pembaruan kurang dari 3 detik | Rafid, Anggota 5 |
| Layanan AI gagal | Matikan layanan FastAPI lalu kirim chat | Draf tetap masuk dengan status tertunda dan chat utuh; muncul pesan error dan tombol "Process Manually"; tidak ada pesan hilang | Gilang, Rafid |
| Bot balasan malam | Tanyakan sisa kuota dan menu pada mode malam dengan kuota di database sengaja diubah (misalnya 0); ajukan pertanyaan di luar konteks katering (minimal 10 pertanyaan) | Angka pada balasan sama dengan database; bot tidak menyetujui skip atau perpanjangan langsung, hanya membuat draf; pertanyaan di luar konteks ditolak sopan; hasil dicatat di README | Anggota 4 |
| Data dan analitik | Bandingkan jumlah baris sebelum dan sesudah cleaning; hitung ulang sampel angka secara manual; uji model prakiraan pada data yang disisihkan | Catatan cleaning lengkap; angka dashboard sama dengan data bersih; kesalahan prediksi dilaporkan dan model dibandingkan | Anggota 5, Anggota 6 |
| Tampilan ponsel dan akses publik | Buka URL aplikasi di ponsel dan laptop tanpa menjalankan kode lokal | Tampilan terbaca dan alur utama berjalan | Anggota 3, Rafid |

Pencatatan hasil uji: spreadsheet bersama tim untuk hasil dan status perbaikan, GitHub Issues sebagai papan tugas masalah, dan log benchmark disimpan di repositori.

Perbaiki masalah yang ditemukan, lalu uji kembali fitur tersebut.

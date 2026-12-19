# Draf Project Brief dan Rencana Kerja Data Science

**Tim:** A26-CS120 — Namirims Catering  
**Penanggung jawab DS:** Muhammad Hamdi Hakim  
**Status:** Draf awal, 1 Desember 2026. Struktur sementara; sesuaikan dengan template Project Brief Asah setelah tersedia. Bagian hasil diisi hanya setelah bukti diperiksa.

## 1. Draf bagian Data Science untuk Project Brief

### Masalah dan peran data

Namirims Catering melayani mahasiswa di sekitar IPB Dramaga. Project plan awal menjelaskan bahwa pesanan rutin dan permintaan skip dicatat melalui WhatsApp dan spreadsheet, sehingga sinkronisasi jadwal dengan kebutuhan dapur menjadi pekerjaan manual. Pengguna utama hasil analisis adalah Owner dan tim dapur; hasil analisis juga diserahkan ke tim Full-Stack dan AI Engineering sebagai bagian dari prototipe.

Data Science bertujuan membantu memahami variasi kebutuhan porsi dan pola skip serta menyiapkan informasi yang dapat ditampilkan pada dashboard. Klaim penghematan waktu, bahan, atau biaya memerlukan pengukuran sebelum dan sesudah penggunaan; **hasil pengukuran belum tersedia**.

### Pertanyaan bisnis

Pertanyaan berikut merupakan rencana analisis dan hanya dijawab bila data serta definisi operasional mendukungnya:

1. Bagaimana jumlah porsi berubah menurut tanggal, hari, sesi makan, dan kelompok asrama?
2. Bagaimana proporsi skip berbeda menurut waktu, sesi, atau kelompok asrama, dengan mempertimbangkan jumlah jadwal awal?
3. Berapa selisih antara jadwal awal dan kebutuhan setelah skip, dan apa implikasinya bagi persiapan dapur? Selisih ini bukan bukti makanan yang benar-benar terbuang.
4. Seberapa baik prakiraan tujuh hari dibandingkan dengan metode pembanding pada data yang disisihkan?

### Sumber, izin, dan kualitas data

- **Workbook operasional klien:** Owner memberi izin penggunaan. [Notebook 00](notebooks/00_merge_raw_xlsx.ipynb) menyelaraskan 19 kolom dan menggabungkan 120 respons dari Lembar 3 serta 59 dari Lembar 1. [Notebook 01](notebooks/01_raw_xlsx_assessment.ipynb) mencatat jeda 29 hari tanpa respons. Dari 19 kolom, 17 terisi pada seluruh baris. Status Sumber memiliki 30 sel kosong dan Catatan Pelanggan memiliki 57. Kelayakan untuk menghitung jadwal porsi dan tingkat skip masih perlu dikonfirmasi.
- **Data operasional sintetis:** Dataset berisi 2.016 kombinasi tanggal, sesi, asrama, dan paket untuk 14 September–6 Desember 2026 WIB. Generator menghasilkan CSV yang sama saat dijalankan ulang tanpa sumber privat. [Kamus data](DATA_DICTIONARY.md)
- **Dataset percakapan AE:** dataset sintetis dan laporan audit ada di track AE. Gunakan untuk audit bersama AE, dengan mencatat versi, asal, pembagian, dan batasan pemeriksaan. Hasil audit DS terbaru **belum tersedia**.

### Pengolahan dan metode

**Gathering.** Workbook diperoleh dari Owner dengan izin penggunaan untuk proyek. Notebook 00 menyelaraskan data dan mencatat jumlah respons per lembar. **Assessing.** Notebook 01 memeriksa cakupan, kelengkapan, duplikasi, dan format periode. **Cleaning.** Notebook 01b mempertahankan 179 respons, merapikan 5 nilai periode, dan mencatat 30 status kosong. Porsi harian dan tingkat skip memerlukan definisi periode, paket, dan sesi dari Owner/PIC serta jadwal awal dan log skip yang sesuai. [Ringkasan cleaning](notebooks/01b_raw_xlsx_cleaning.ipynb)

[Notebook 02](notebooks/02_demand_forecasting.ipynb) menjumlahkan jadwal awal dan skip lintas paket per tanggal, sesi, dan asrama. Porsi bersih dihitung dari jadwal awal dikurangi skip. Tingkat skip tertimbang memakai total skip dibagi total jadwal. Seluruh hasil tahap ini berlabel sintetis.

Evaluasi simulasi membandingkan Seasonal Naive lag tujuh hari dan LightGBM dengan split kronologis 8 minggu latih, 2 minggu validasi, dan 2 minggu holdout. LightGBM terpilih dengan MAE validasi 2,595 porsi, dibanding 2,929 untuk Seasonal Naive. Pada 84 agregat holdout, LightGBM memperoleh MAE 2,226 dan RMSE 3,111 porsi serta MAPE 12,52%. Seasonal Naive memperoleh MAE 2,893 dan RMSE 3,859 porsi serta MAPE 16,89%. MAPE memakai 72 aktual positif dan mengecualikan 12 aktual nol. [Evaluasi dan pemeriksaan kebocoran](notebooks/02_demand_forecasting.ipynb)

### Temuan dan rekomendasi

Dalam **simulasi** 14 September–6 Desember 2026 WIB (504 agregat), rentang porsi terbesar untuk hari dan segmen yang sama terjadi pada Jumat, Asrama Cifor sesi afternoon (Sore), sebesar 11–26 porsi dari 12 tanggal. Rentang ini bisa digunakan untuk menguji penyiapan bertahap. Kost sesi afternoon (Sore) memiliki tingkat skip tertimbang tertinggi, 120 dari 1.122 jadwal (10,70%). Skenario menyiapkan seluruh jadwal awal sebelum skip menghasilkan selisih 919 porsi (8,52%), yang dapat digunakan untuk menguji alur pembaruan jumlah setelah batas skip. Keputusan produksi harian mengikuti manifest operasional. [Business Q&A dan rekomendasi](notebooks/02_demand_forecasting.ipynb)

### Integrasi dan pengujian

DS menghasilkan [seed SQL simulasi](seed_analytics.sql) berisi 42 forecast untuk 7–13 Desember 2026 WIB dan 504 metrik skip. Dua eksekusi kernel bersih menghasilkan SQL identik. Pemuatan dan pengulangan seed di PostgreSQL 16, verifikasi kedua endpoint Admin DS, dan grafik Recharts menunggu FS.

[Ekstraktor alergen](allergens/allergen_ner.py) memakai Python stdlib dengan antarmuka `extract_dietary_allergens(turns_text) -> {"dietary_notes": str, "allergens": list[str]}`. Sembilan label mencakup tambahan `ikan`, `cumi`, dan `kedelai` berdasarkan tinjauan katalog menu. Sebanyak 50 kasus sintetis dan uji handoff PaLiPi lokal lulus. AE memasok teks pelanggan untuk draf `UPDATE_DIETARY` yang ditinjau Owner. [Notebook 03](notebooks/03_allergen_extraction.ipynb) · [Tes DS-03](tests/test_allergen_ner.py)

Sebelum finalisasi, periksa ulang perhitungan sampel secara manual; cocokkan periode, filter, satuan, dan pembulatan antara notebook, database, dashboard, brief, dan slide; uji dataset, model, seed, dan integrasi bersama FS/AE. Catat hasil aktual dan kegagalan, bukan hanya rencana uji.

### Keterbatasan dan perubahan dari project plan awal

Template resmi dan bukti integrasi akhir belum tersedia. Project plan awal menyebut forecast dan ekstraksi alergen sebagai tambahan, sedangkan blueprint dan tracker terkini menempatkan keduanya dalam backlog P0. Project plan awal juga menyebut model AE dan ukuran dataset versi sebelumnya. Gunakan hasil dan versi AE yang telah diverifikasi saat finalisasi serta jelaskan perubahan dari rencana awal.

## 2. Rencana kerja internal DS

Target mengikuti tracker. Hamdi bertanggung jawab atas pekerjaan DS. FS dan AE menangani integrasi di track masing-masing.

| Prioritas dan target | Pekerjaan, dependensi, dan keluaran | Kriteria penerimaan dan bukti |
|---|---|---|
| P0 · DS-01 · selesai 5 Des | Cleaning respons, kamus data, dan dataset simulasi sesuai Contract 5. | Kernel bersih merekonsiliasi 179 respons dan menghasilkan 2.016 kombinasi yang tervalidasi. CSV dapat direproduksi tanpa input privat. |
| P0 · DS-02 · 7 Des | Setelah DS-01, analisis pertanyaan bisnis dan bandingkan dua model sesuai Contract 5; hasilkan notebook dan seed SQL. FS-01 diperlukan untuk uji database dan FS-08 untuk dashboard. | Metrik validasi dan holdout, asumsi serta keterbatasan terdokumentasi; seed diuji di PostgreSQL 16 dengan migrasi FS dan replay; hasil endpoint/grafik dibandingkan dengan notebook bersama FS. |
| P0 · DS-03 · 7 Des | Ekstraktor stdlib, [Notebook 03](notebooks/03_allergen_extraction.ipynb), dan handoff lokal PaLiPi selesai. | 50 kasus lulus, termasuk deklarasi, penyangkalan, koreksi, dan catatan diet. Uji `UPDATE_DIETARY` lokal meneruskan tiga label baru. |
| P0 · DS-04 · 14 Des | Audit pembagian dan kebocoran `clean_v2` serta lima rubrik bersama AE; setelah DS-02 dan AE-04, cocokkan angka pada artefak final bersama FS/AE. | Bukti overlap, ukuran split, metode audit, keterbatasan dan keputusan AE tersedia; angka cocok antara sumber, dashboard, brief, dan slide. |
| P0 · Finalisasi · 20 Des, 23.59 WIB | Pindahkan bagian DS ke template resmi; sertakan tautan bukti yang dapat diakses dan catatan perbedaan dari rencana. | Setiap klaim memiliki bukti atau status belum tersedia; PDF final mengikuti persyaratan Asah dan batas 10 MB. |

Urutan kerja dimulai dari assessment, lalu cleaning, analisis ulang, simulasi, evaluasi model, dan serah terima. Ekstraktor dan audit AE dapat dikerjakan paralel sesuai kapasitas serta dependensi tracker. Untuk data percakapan, audit clean_v2 sebelum menyiapkan spesifikasi skenario dan JSONL sintetis bersama AE. Jika diperlukan perubahan kontrak, dokumentasikan usulan di blueprint dan dapatkan persetujuan Tech Lead sebelum implementasi.

### Contoh kasus uji DS-03

Gunakan pesan sintetis berikut sebagai input `turns_text`. Tanda `\n` mewakili batas antar pesan pelanggan. Periksa daftar `allergens` dan pastikan `dietary_notes` memuat teks pelanggan dalam urutan aslinya. Untuk uji handoff AE, tambahkan satu pesan admin pada percakapan dan periksa bahwa ekstraktor hanya menerima pesan pelanggan.

| Input pelanggan | `allergens` yang diharapkan |
| --- | --- |
| `Saya alergi udang` | `["udang"]` |
| `Aku alergi seafood` | `["seafood"]` |
| `Saya alergi kacang` | `["kacang"]` |
| `Saya alergi telur` | `["telur"]` |
| `Saya alergi susu` | `["susu"]` |
| `Saya alergi gluten` | `["gluten"]` |
| `Aku alergi sama udang!` | `["udang"]` |
| `Saya ALERGI TELUR.` | `["telur"]` |
| `Saya alergi udang dan telur` | `["udang", "telur"]` |
| `Saya alergi telur. Alergi telur.` | `["telur"]` |
| `Saya tidak alergi udang` | `[]` |
| `Aku nggak alergi susu` | `[]` |
| `Saya tidak alergi telur, tapi saya alergi kacang` | `["kacang"]` |
| `Saya alergi udang\nRalat, saya tidak alergi udang` | `[]` |
| `Saya alergi udang dan telur\nRalat, bukan udang, tapi gluten` | `["telur", "gluten"]` |
| `Saya alergi susu\nRalat, bukan susu, tapi telur` | `["telur"]` |
| `Saya tidak alergi udang\nMaaf, saya alergi udang` | `["udang"]` |
| `Tolong tanpa pedas, sayur dipisah` | `[]` |
| `Tolong tanpa santan dan susu` | `[]` |
| `Ada udang di menu hari ini?` | `[]` |
| `Teman saya alergi udang` | `[]` |
| Teks kosong | `[]` |
| `Saya alergi ikan, kedelai dan telur` | `["ikan", "kedelai", "telur"]` |
| `Saya alergi cumi dan cumi-cumi` | `["cumi"]` |
| `Saya alergi udang, ikan dan telur masih aman.` | `["udang"]` |
| `Saya alergi kacang panjang` | `[]` |

## 3. Matriks bukti dan pemeriksaan

| Persyaratan | Bukti yang harus disiapkan | Status |
|---|---|---|
| Masalah UMKM dan peran data; pertanyaan bisnis | Project plan, konfirmasi Owner/PIC, definisi pertanyaan | Draf tersedia; konfirmasi dan data pendukung belum diperiksa |
| Gathering, assessing, cleaning dan sumber | Izin, catatan sumber, assessment agregat, log cleaning | Notebook 00, 01, dan 01b mendokumentasikan sumber, kualitas, dan cleaning. Definisi operasional menunggu klarifikasi Owner/PIC. |
| Analisis, rekomendasi, dan akurasi | Notebook, grafik, perhitungan ulang sampel dan penjelasan batasan | Temuan dan rekomendasi simulasi tersedia di Notebook 02. Rekonsiliasi dashboard menunggu FS. |
| Handoff ke FS dan AE | Kamus data, seed dan panduan, tes ekstraktor dan bukti integrasi | Kamus dan seed tersedia. [Notebook 03](notebooks/03_allergen_extraction.ipynb) memuat hasil tes ekstraktor, uji PaLiPi lokal, dan contoh payload draf FS. Penerapan seed dan uji dashboard menunggu FS. |
| Forecast dan dashboard | Split kronologis, metrik kedua model, seed, hasil endpoint dan tangkapan dashboard | Evaluasi dan seed terverifikasi di DS. Bukti PostgreSQL, endpoint, dan grafik menunggu FS. |
| Dataset AE dan pencegahan kebocoran | Versi dataset, sumber, audit split/overlap dan tinjauan lima rubrik bersama AE | Bukti AE ada; audit DS dan rekonsiliasi belum dilakukan |
| Project Brief final | Template resmi, tautan bukti, pemeriksaan angka dan izin publikasi | Struktur sementara; belum final |

**Rujukan:** [Technical Blueprint, Contract 5](../docs/TECHNICAL_BLUEPRINT.md#contract-5--ds-track-handoff-contract); [Project Tracker](../docs/PROJECT_TRACKER.md); [Asah 2026 Capstone Playbook](../docs/Asah_2026_Capstone_Playbook.md); Project Plan A26-CS120 yang diberikan pengguna. Blueprint adalah acuan kontrak bila dokumen lama berbeda.

# Draf Project Brief dan Rencana Kerja Data Science

**Tim:** A26-CS120 — Namirims Catering  
**Penanggung jawab DS:** Muhammad Hamdi Hakim  
**Pemeriksaan 20 Desember 2026.** Acuan tim adalah [Project Brief A26-CS120](https://docs.google.com/document/d/1z7BC-4A1js7CKQLprSZUgBluzY-Kx5h7NtmnH50O7DM/edit?tab=t.dt3ov0qga5qj). Bukti lokal di bawah memakai basis ba01cc7 dengan perbaikan rekonsiliasi. Pemeriksaan produksi dan slide masih terbuka.

## 1. Draf bagian Data Science untuk Project Brief

### Masalah dan peran data

Namirims Catering melayani mahasiswa di sekitar IPB Dramaga. Project plan awal menjelaskan bahwa pesanan rutin dan permintaan skip dicatat melalui WhatsApp dan spreadsheet, sehingga sinkronisasi jadwal dengan kebutuhan dapur menjadi pekerjaan manual. Pengguna utama hasil analisis adalah Owner dan tim dapur; hasil analisis juga diserahkan ke tim Full-Stack dan AI Engineering sebagai bagian dari prototipe.

Data Science bertujuan membantu memahami variasi kebutuhan porsi dan pola skip serta menyiapkan informasi yang dapat ditampilkan pada dashboard. Klaim penghematan waktu, bahan, atau biaya memerlukan pengukuran sebelum dan sesudah penggunaan; **hasil pengukuran belum tersedia**.

### Pertanyaan bisnis

Pertanyaan berikut merupakan rencana analisis dan hanya dijawab bila data serta definisi operasional mendukungnya:

1. Bagaimana jumlah porsi berubah menurut tanggal, hari, sesi makan, dan kelompok asrama?
2. Bagaimana proporsi skip berbeda menurut waktu, sesi, atau kelompok asrama, dengan mempertimbangkan jumlah jadwal awal?
3. Berapa selisih antara jadwal awal dan kebutuhan setelah skip, dan apa implikasinya bagi persiapan dapur? Selisih ini bukan bukti makanan yang benar-benar terbuang.
4. Berapa galat prakiraan 14 hari dibandingkan dengan Seasonal Naive pada periode yang disisihkan?

### Sumber, izin, dan kualitas data

- **Workbook operasional klien:** Owner memberi izin penggunaan. [Notebook 00](notebooks/00_merge_raw_xlsx.ipynb) menyelaraskan 19 kolom dan menggabungkan 120 respons dari Lembar 3 serta 59 dari Lembar 1. [Notebook 01](notebooks/01_raw_xlsx_assessment.ipynb) mencatat jeda 29 hari tanpa respons. Dari 19 kolom, 17 terisi pada seluruh baris. Status Sumber memiliki 30 sel kosong dan Catatan Pelanggan memiliki 57. Kelayakan untuk menghitung jadwal porsi dan tingkat skip masih perlu dikonfirmasi.
- **Data operasional sintetis:** Dataset berisi 2.016 kombinasi tanggal, sesi, asrama, dan paket untuk 14 September–6 Desember 2026 WIB. Generator menghasilkan CSV yang sama saat dijalankan ulang tanpa sumber privat. [Kamus data](DATA_DICTIONARY.md)
- **Percakapan AE.** [Audit clean_v2](notebooks/04_clean_v2_audit.ipynb) membaca 4.827 contoh latih, 690 validasi dan 600 evaluasi tersegel. Distribusi delapan kelas sesuai laporan AE. Tidak ditemukan ID atau percakapan identik lintas bagian maupun origin_id bersama antara latih dan validasi.

### Pengolahan dan metode

**Gathering.** Workbook diperoleh dari Owner dengan izin penggunaan untuk proyek. Notebook 00 menyelaraskan data dan mencatat jumlah respons per lembar. **Assessing.** Notebook 01 memeriksa cakupan, kelengkapan, duplikasi, dan format periode. **Cleaning.** Notebook 01b mempertahankan 179 respons, merapikan 5 nilai periode, dan mencatat 30 status kosong. Porsi harian dan tingkat skip memerlukan definisi periode, paket, dan sesi dari Owner/PIC serta jadwal awal dan log skip yang sesuai. [Ringkasan cleaning](notebooks/01b_raw_xlsx_cleaning.ipynb)

[Notebook 02](notebooks/02_demand_forecasting.ipynb) menjumlahkan jadwal awal dan skip lintas paket per tanggal, sesi, dan asrama. Porsi bersih dihitung dari jadwal awal dikurangi skip. Tingkat skip tertimbang memakai total skip dibagi total jadwal. Seluruh hasil tahap ini berlabel sintetis.

[Backtest 14 hari](notebooks/04_pilot_forecast_14_hari.ipynb) menggunakan 56 hari latih, 14 hari validasi dan 14 hari holdout. Pada simulasi 23 November–6 Desember 2026, hasilnya sebagai berikut.

| Model | MAE (porsi) | RMSE (porsi) | MAPE |
|---|---:|---:|---:|
| LightGBM | 2,167 | 3,055 | 12,27% |
| Seasonal Naive lag 7 | 3,036 | 4,046 | 17,91% |

MAE dan RMSE mencakup 84 agregat. MAPE menggunakan 72 aktual positif dan mengecualikan 12 nol. LightGBM terpilih berdasarkan MAE validasi. Hasil ini mengukur simulasi. Akurasi operasional memerlukan pembandingan edisi yang sudah diterbitkan dengan realisasi final.

**Pembanding historis tujuh hari.** Evaluasi simulasi membandingkan Seasonal Naive lag tujuh hari dan LightGBM dengan split kronologis 8 minggu latih, 2 minggu validasi, dan 2 minggu holdout. LightGBM terpilih dengan MAE validasi 2,595 porsi, dibanding 2,929 untuk Seasonal Naive. Pada 84 agregat holdout, LightGBM memperoleh MAE 2,226 dan RMSE 3,111 porsi serta MAPE 12,52%. Seasonal Naive memperoleh MAE 2,893 dan RMSE 3,859 porsi serta MAPE 16,89%. MAPE memakai 72 aktual positif dan mengecualikan 12 aktual nol. [Evaluasi dan pemeriksaan kebocoran](notebooks/02_demand_forecasting.ipynb)

### Temuan dan rekomendasi

Dalam **simulasi** 14 September–6 Desember 2026 WIB (504 agregat), rentang porsi terbesar untuk hari dan segmen yang sama terjadi pada Jumat, Asrama Cifor sesi afternoon (Sore), sebesar 11–26 porsi dari 12 tanggal. Rentang ini bisa digunakan untuk menguji penyiapan bertahap. Kost sesi afternoon (Sore) memiliki tingkat skip tertimbang tertinggi, 120 dari 1.122 jadwal (10,70%). Skenario menyiapkan seluruh jadwal awal sebelum skip menghasilkan selisih 919 porsi (8,52%), yang dapat digunakan untuk menguji alur pembaruan jumlah setelah batas skip. Keputusan produksi harian mengikuti manifest operasional. [Business Q&A dan rekomendasi](notebooks/02_demand_forecasting.ipynb)

### Integrasi dan pengujian

DS menghasilkan [seed SQL simulasi](seed_analytics.sql) berisi 42 forecast untuk 7–13 Desember 2026 WIB dan 504 metrik skip. Dua eksekusi kernel bersih menghasilkan SQL identik. Pengulangan seed di PostgreSQL 16 tetap menghasilkan 42 prediksi historis dan 504 metrik. API dan dashboard lokal pada 375 px serta 1.440 px menampilkan edisi historis 42/42 dan simulasi 81/84 slot setelah cutoff. Worker juga menerbitkan 69/84 slot saat diuji di tengah siklus memakai 84 hari data operasional buatan.

[Ekstraktor alergen](allergens/allergen_ner.py) memakai Python stdlib dengan antarmuka `extract_dietary_allergens(turns_text) -> {"dietary_notes": str, "allergens": list[str]}`. Sembilan label mencakup tambahan `ikan`, `cumi`, dan `kedelai` berdasarkan tinjauan katalog menu. Sebanyak 50 kasus sintetis dan uji handoff PaLiPi lokal lulus. AE memasok teks pelanggan untuk draf `UPDATE_DIETARY` yang ditinjau Owner. [Notebook 03](notebooks/03_allergen_extraction.ipynb) · [Tes DS-03](tests/test_allergen_ner.py)

### Pemeriksaan untuk Brief dan slide

- **FS dan DS.** Bedakan angka Notebook 02 untuk seed historis tujuh hari (42 baris, 7–13 Des 2026; LightGBM MAE 2,226 / RMSE 3,111 / MAPE 12,52% vs Naive 2,893 / 3,859 / 16,89%) dari backtest 14 hari (LightGBM MAE 2,167 / RMSE 3,055 / MAPE 12,27% vs Naive 3,036 / 4,046 / 17,91%). Pada periode penuh (14 Sep–6 Des 2026 WIB, 84/84 hari lengkap), CSV, SQL, dan API simulasi cocok pada 919 skip dari 10.787 jadwal (8,52%) dan Kost sesi afternoon (Sore) 120 dari 1.122 jadwal (10,70%). Periode, sumber, dan filter harus sama ketika membandingkan angka.
- **Bukti tes lokal (20 Des 2026).** Perbarui referensi lama di Brief (`98` tes backend, `59` tes DS, `12` tabel, cutoff `08.30/15.00`, sesi `dinner`, URL `sslip.io`, status OOC 8 detik). Bukti terverifikasi saat ini: **129/129** tes backend termasuk PostgreSQL 16 (termasuk uji jeda 3 hari = 0 hari lengkap, ambang 83/84 hari libur terkonfirmasi vs menunggu 1 sesi belum terkonfirmasi, pemulihan downtime, revisi snapshot nol lama, dan guard fail-closed sesi paket non-kanonis), **77/77** tes DS, **12/12** tes frontend + build Vite (`549` modul), **15/15** pemeriksaan `ae/tests/test_pipeline.py`, dan `pytest ae/tests/` (**32** lulus, **15** tes live 9router dilewati; uji live `ag/gemini-4-hydrogen-low` sebelumnya mencatat 16/16 lulus di `b5d1bf0`).
- **AE dan DS.** Pada 600 skenario, [laporan Q4_K_M](../ae/reports/qwen3_17b_clean_v2_q4km.json) mencatat exact match 91,67%, Macro F1 93,11%, Date F1 99,67%, 22 mutasi keliru dan 3 bahaya terlewat (bf16: 93,83%, Macro F1 95,28%, Date F1 99,76%, 19 mutasi keliru, 3 bahaya terlewat). Audit TF-IDF karakter (`char_wb` 3–5, `min_df=2`) menemukan maksimum `0,716761` antara latih (4.827) dan validasi (690) serta `0,712689` antara gabungan keduanya (5.517) dan evaluasi tersegel (600); `min_df=1` mencatat `0,709387` dan `char` mencatat `0,653458`. Tidak ada baris mencapai `0,72` dan 0 overlap ID/percakapan/`origin_id`. [Laporan penyaringan AE](../ae/reports/clean_dataset_audit.json) mencatat `0,7129` dan 16 baris dibuang (selisih `0,000211` kemungkinan dari korpus pra-filter 5.533 baris). Minta AE mengonfirmasi korpus awal, normalisasi, parameter dan lima rubrik kualitas. Hindari klaim mutlak bebas kebocoran semantik.
- **Verifikasi production (20 Des 2026, 08.23 WIB) & bukti tersisa.** Pemeriksaan live terautentikasi di `https://namirims.raftfeed.dev` (commit `8028638`, setelah migrasi DB `lunch`/`dinner` → `morning`/`afternoon` selesai dengan `0` `bad_rows` pada `packages`, `catering_deliveries` 6.314 baris, `ds_demand_forecasts` 42 baris, `ds_skip_metrics` 516 baris, `ds_actual_snapshots` 12 baris, dan `ds_analytics_refresh_jobs` 4 baris) membuktikan **0 error konsol JS** dan **0 error API 4xx/5xx** di `/`, `/order`, `/admin` (`Beranda`, `Antrean`, `Manifes` 8 pagi + 8 sore, `Bot`, dan `Pelanggan → Prediksi Dapur` pada desktop serta mobile `375 px` tanpa overflow):
  - `GET /api/v1/admin/analytics/forecast?week=all`: edisi historis `00000000-0000-4000-8000-000000000001` (`2026-12-07`–`2026-12-13`, `LightGBM`, `synthetic`, `42/42` slot) tampil dengan batang Pagi & Sore (7 Des: 85/64, 8 Des: 81/60, 9 Des: 75/64, 10 Des: 78/62, 11 Des: 78/62, 12 Des: 55/53, 13 Des: 0/0).
  - `GET /api/v1/admin/analytics/forecast/jobs/latest`: `job: null`, `operational_history_days: 2`, `next_automatic_at: 2026-12-20T19:00:00.000Z` (`2026-12-21T02:00:00+07:00` WIB).
  - `GET /api/v1/admin/analytics/skips`: mode `Operasional` menampilkan `2026-12-18`–`2026-12-19` (`2/2` hari lengkap, `0%`, `0` skip / `28` jadwal, `Kost Pagi 0/14` & `Kost Sore 0/14`, klaster lain `—`); mode `Simulasi` menampilkan `2026-09-14`–`2026-12-06` (`84/84` hari lengkap, `8,52%`, `919` skip / `10.787` jadwal, `Kost · Sore 120/1122 = 10,7%`, cocok persis dengan Notebook 02 & SQL).
  - **Bukti tersisa:** pemeriksaan hasil job otomatis pertama setelah `2026-12-21T02:00:00+07:00` WIB, benchmark CPU/memori/latensi worker ARM64 di VPS, latensi p50/p95 VPS + konfirmasi metode cosine pra-filter untuk AE-04, koreksi Google Doc Project Brief, dan verifikasi slide final.

### Keterbatasan dan perubahan dari project plan awal

Project plan awal menyebut forecast dan ekstraksi alergen sebagai tambahan, sedangkan blueprint dan tracker terkini menempatkan keduanya dalam backlog P0. Project plan awal juga menyebut model AE dan ukuran dataset versi sebelumnya. Gunakan hasil dan versi AE yang telah diverifikasi saat finalisasi serta jelaskan perubahan dari rencana awal.

## 2. Rencana kerja internal DS

Target mengikuti tracker. Hamdi bertanggung jawab atas pekerjaan DS. FS dan AE menangani integrasi di track masing-masing.

| Prioritas dan target | Pekerjaan, dependensi, dan keluaran | Kriteria penerimaan dan bukti |
|---|---|---|
| P0 · DS-01 · selesai 5 Des | Cleaning respons, kamus data, dan dataset simulasi sesuai Contract 5. | Kernel bersih merekonsiliasi 179 respons dan menghasilkan 2.016 kombinasi yang tervalidasi. CSV dapat direproduksi tanpa input privat. |
| P0 · DS-02 · 7 Des | Setelah DS-01, analisis pertanyaan bisnis dan bandingkan dua model sesuai Contract 5; hasilkan notebook dan seed SQL. FS-01 diperlukan untuk uji database dan FS-08 untuk dashboard. | Metrik validasi dan holdout, asumsi serta keterbatasan terdokumentasi; seed diuji di PostgreSQL 16 dengan migrasi FS dan replay; hasil endpoint/grafik dibandingkan dengan notebook bersama FS. |
| P0 · DS-03 · 7 Des | Ekstraktor stdlib, [Notebook 03](notebooks/03_allergen_extraction.ipynb), dan handoff lokal PaLiPi selesai. | 50 kasus lulus, termasuk deklarasi, penyangkalan, koreksi, dan catatan diet. Uji `UPDATE_DIETARY` lokal meneruskan tiga label baru. |
| P0 · DS-04 · 14 Des | Audit pembagian dan kebocoran `clean_v2` serta lima rubrik bersama AE; setelah DS-02 dan AE-04, cocokkan angka pada artefak final bersama FS/AE. | Bukti overlap, ukuran split, metode audit, keterbatasan dan keputusan AE tersedia; angka cocok antara sumber, dashboard, brief, dan slide. |
| P0 · Finalisasi · 20 Des, 23.59 WIB | Pindahkan bagian DS ke template resmi; sertakan tautan bukti yang dapat diakses dan catatan perbedaan dari rencana. | Setiap klaim memiliki bukti atau status belum tersedia; PDF final mengikuti persyaratan Asah dan batas 10 MB. |

Audit data AE dapat berjalan bersamaan dengan uji analytics FS. Penutupan DS-04 menunggu bukti DS-02 dan AE-04 serta rekonsiliasi akhir.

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
| Analisis, rekomendasi, dan akurasi | Notebook, grafik, perhitungan ulang sampel dan penjelasan batasan | Temuan dan rekomendasi simulasi tersedia di Notebook 02. Simulasi cocok dengan API lokal. Verifikasi produksi masih terbuka. |
| Handoff ke FS dan AE | Kamus data, seed dan panduan, tes ekstraktor dan bukti integrasi | Kamus dan seed tersedia. [Notebook 03](notebooks/03_allergen_extraction.ipynb) memuat hasil tes ekstraktor, uji PaLiPi lokal, dan contoh payload draf FS. Seed dan dashboard teruji lokal. |
| Forecast dan dashboard | Split kronologis, metrik kedua model, seed, hasil endpoint dan tangkapan dashboard | PG16, API dan dashboard lokal lulus. Verifikasi job produksi masih terbuka. |
| Dataset AE dan pencegahan kebocoran | Versi dataset, sumber, audit split/overlap dan tinjauan lima rubrik bersama AE | Audit struktural dan cosine tersedia. Konfirmasi metode AE masih terbuka. |
| Project Brief final | Template resmi, tautan bukti, pemeriksaan angka dan izin publikasi | Draf tim ditinjau. Koreksi dan pengecekan slide masih terbuka. |

**Rujukan:** [Technical Blueprint, Contract 5](../docs/TECHNICAL_BLUEPRINT.md#contract-5--ds-track-handoff-contract); [Project Tracker](../docs/PROJECT_TRACKER.md); [Asah 2026 Capstone Playbook](../docs/Asah_2026_Capstone_Playbook.md); Project Plan A26-CS120 yang diberikan pengguna. Blueprint adalah acuan kontrak bila dokumen lama berbeda.

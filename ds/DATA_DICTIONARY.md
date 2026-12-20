# Kamus data operasional sintetis Namirims

Dataset `data_public/namirims_synthetic_ops.csv` berisi **2.016 baris sintetis** untuk 12 minggu kalender lengkap, dari Senin **14 September 2026** sampai Minggu **6 Desember 2026** WIB. Setiap baris mewakili satu kombinasi tanggal layanan, sesi, kelompok asrama, dan paket. [Contract 5](../docs/TECHNICAL_BLUEPRINT.md#contract-5--ds-track-handoff-contract)

| Kolom | Tipe | Definisi |
| --- | --- | --- |
| `service_date` | Tanggal `YYYY-MM-DD` | Tanggal layanan pada kalender `Asia/Jakarta`. |
| `session` | Teks | `morning` (Pagi) atau `afternoon` (Sore). |
| `dorm_cluster` | Teks | `Asrama IPB`, `Asrama Cifor`, atau `Kost`. |
| `package` | Teks | `Paket Harian`, `Paket Hemat`, `Paket Nikmat`, atau `Paket Kenyang`. |
| `scheduled_count` | Bilangan bulat ≥ 0 | Porsi yang dijadwalkan sebelum skip pada kombinasi tersebut. |
| `skipped_count` | Bilangan bulat ≥ 0 | Porsi terjadwal yang disimulasikan sebagai skip, maksimal sebesar `scheduled_count`. |
| `is_synthetic` | Boolean dalam teks CSV | Bernilai `true` pada setiap baris. |

Kunci gabungan terdiri dari `service_date`, `session`, `dorm_cluster`, dan `package`. CSV UTF-8 memuat semua kombinasi. Pada hari Minggu, jumlah jadwal dan skip untuk semua kombinasi adalah nol.

## Cara pembuatan

Jalankan bagian simulasi di [Notebook 01b](notebooks/01b_raw_xlsx_cleaning.ipynb). Generator menggunakan seed `42` dan asumsi ilustratif berikut.

| Faktor | Nilai simulasi |
| --- | --- |
| Jumlah dasar per asrama | Asrama IPB 14, Asrama Cifor 9, Kost 7. |
| Pengali menurut paket | Harian 1,00, Hemat 0,80, Nikmat 0,60, Kenyang 0,45. |
| Pengali menurut sesi | `morning` (Pagi) 1,00 dan `afternoon` (Sore) 0,80. |
| Pengali Senin sampai Minggu | 1,08 · 1,02 · 1,00 · 1,00 · 1,07 · 0,75 · 0,00. |
| Peluang skip per slot | `morning` (Pagi) 7% dan `afternoon` (Sore) 10%, dengan tambahan 2 poin persentase pada Jumat dan 3 poin pada Sabtu. |

Untuk Senin sampai Sabtu, generator membulatkan hasil perkalian jumlah dasar dan pengali, menambahkan bilangan acak dari −2 sampai +2, lalu membatasi hasil minimum pada nol. Setiap slot terjadwal menjalani satu percobaan skip dengan peluang sesuai sesi dan hari. Hari Minggu langsung mendapat nol jadwal dan skip. Generator berjalan tanpa workbook privat.

## Pemakaian dan batasan

Untuk analisis DS-02, jumlahkan jadwal dan skip lintas paket untuk setiap tanggal, sesi, dan asrama. Porsi bersih adalah jadwal dikurangi skip. Tingkat skip adalah total skip dibagi total jadwal. Saat total jadwal nol, simpan tingkat `0` dan tampilkan **tidak ada jadwal**. Gunakan label sintetis pada hasil analisis dan grafik.

Besaran dan pola di atas merupakan asumsi simulasi tanpa kalibrasi terhadap data pelanggan. Data ini mendukung pengujian pipeline, perbandingan model pada skenario yang sama, dan demo dashboard. Keputusan persiapan porsi aktual memakai manifest operasional. Ringkasan agregat tersedia di [Notebook 01 untuk assessment](notebooks/01_raw_xlsx_assessment.ipynb) dan [Notebook 01b untuk cleaning](notebooks/01b_raw_xlsx_cleaning.ipynb).

## Snapshot operasional dan sumber analytics (Contract 5, 19 Desember 2026)

FS menyimpan snapshot setelah finalisasi per tanggal layanan WIB, sesi, dan klaster kanonis. `delivered_count` adalah jumlah status DELIVERED, `skipped_count` jumlah SKIPPED final, dan `scheduled_count` jumlah keduanya; CANCELLED dan SCHEDULED belum final dikeluarkan/tidak dianggap snapshot lengkap. Rollover dihitung pada tanggal layanan sendiri. Unassigned masuk Kost, tercatat sebagai agregat mapping. `skip_rate` adalah rasio weighted (total skip/total jadwal); nol denominator menghasilkan NULL/N/A. Sesi kosong bernilai nol jika admin memfinalisasinya setelah cutoff atau seluruh paket aktif tutup pada sesi itu. Untuk libur rutin, worker harus mengamati jadwal pada hari layanan dan memeriksanya kembali saat pergantian hari WIB. Tanpa bukti jadwal historis, sesi kosong tetap belum lengkap. Snapshot lama yang seluruh klasternya nol tanpa bukti penutupan memerlukan revisi eksplisit. Hari lengkap memiliki enam kombinasi sesi dan klaster. Forecast operasional membutuhkan 84 hari lengkap berurutan sampai kemarin. Filter KPI memakai tanggal dengan kedua sesi dan seluruh klaster lengkap; sumber synthetic dan operational tidak dicampur. Snapshot versi lama dipertahankan, revisi eksplisit; forecast training memakai `service_date`, `session`, `dorm_cluster`, `portions` = delivered_count, tanpa PII.

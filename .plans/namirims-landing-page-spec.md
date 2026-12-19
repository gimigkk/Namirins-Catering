# Namirims Catering — Public Landing Page Specification

- **Status:** Locked via `/interview` (Ready for Implementation)
- **Target Workspace:** `fs/frontend/` (React 19 + Vite 6 + Tailwind CSS 4)
- **Visual Reference:** Refero Style `04961c7d-8ca6-4e87-ba88-6ad7ffa3b245` (*Impossible Foods* culinary editorial system), adapted to **Namirims Catering** red-and-yellow brand identity from `fs/frontend/src/assets/namirims-logo.png`.
- **Anti-Slop Dials:** `ENERGY 3 / RHYTHM 3 / MOTION 2` (bold culinary editorial, visibly varied section compositions, subtle desktop hero scroll-parallax disabled under `prefers-reduced-motion`).

---

## 1. Product Goal & Audience

- **Primary Audience (100% Narrative Focus):** Mahasiswa IPB Dramaga (penghuni **Asrama IPB**, **Asrama Cifor**, dan **Kost Dramaga**) yang mencari katering harian terjadwal dengan fleksibilitas skip makan tanpa kehilangan kuota.
- **Secondary Access (Quiet Utility Link):** 1 tautan/tombol halus **"Portal Dapur"** pada navbar untuk Admin/Owner masuk ke `/admin` (tidak mengganggu narasi mahasiswa).
- **Tone of Voice:** Santai-akrab khas mahasiswa IPB Dramaga (*"Makan Beres, Kuliah Jalan Terus"*), spesifik, jujur, tanpa buzzword AI generik (`R-16`), tanpa em dash (`R-02`), tanpa emoji dekoratif (`R-04`), dan tanpa testimoni/statistik fiktif (`R-17`, `R-18`, `C-5`).

---

## 2. Routing & SPA Integration Architecture

Menggunakan **native browser History API** (`window.history.pushState`, `popstate`, `URLSearchParams`) di `fs/frontend/src/lib/router.js` — **0 dependency router tambahan**, kompatibel langsung dengan Caddy `try_files {path} /index.html` dan Vite dev server.

| Path | Tujuan | Perilaku |
| :--- | :--- | :--- |
| `/` | **Public Landing Page** (`LandingPage.jsx`) | Selalu merender cepat dari konstanta lokal statis (0 blocking API fetch untuk paket/menu). |
| `/order` | **Portal Mahasiswa** (`StudentPortalPage.jsx`) | Mendukung query `?pkg=<PACKAGE_CODE>` (mis. `/order?pkg=HARIAN_HEMAT_10`). Jika terhubung ke live backend dan belum login (`401`), otomatis membuka `AuthModal` (Daftar/Masuk OTP WA); setelah autentikasi berhasil, paket pada query otomatis ter-highlight/pre-selected di tab Katalog Paket. Pada mode pratinjau lokal, langsung membuka tab Katalog Paket dengan paket tersebut terpilih. |
| `/admin` | **Admin Kitchen Dashboard** (`HomePage`, `QueuePage`, `DraftDetailPage`, `ManifestPage`, `CustomersAnalyticsPage`, `AgenticSettingsPage`) | Mempertahankan seluruh 5 layar wireframe Admin & navigasi kapsul gelap / sidebar desktop. |
| `*` (fallback) | Redirect lembut ke `/` | Mencegah layar kosong pada path tidak dikenal. |

### Konversi CTA ("Pilih Paket" / "Mulai Langganan")
1. Pengunjung mengklik kartu paket di `#paket` (mis. `Paket Hemat Siang (10 Porsi)`) atau CTA utama di Hero.
2. Navigasi client-side berpindah ke `/order?pkg=HARIAN_HEMAT_10` (atau `/order` dari Hero CTA).
3. Di `/order`:
   - Bila live backend aktif & belum ada sesi cookie -> `AuthModal` otomatis terbuka (mode Daftar/Masuk via OTP WhatsApp) dengan keterangan paket pilihan; setelah login, `selectedPackageCode` tetap tersimpan dan langsung siap diajukan.
   - Bila sudah login atau dalam mode pratinjau -> tab `Paket Katering` terbuka dengan paket terkait tersorot dan siap klik `Ajukan Langganan`.

---

## 3. Visual Direction & Verified Color System (Red & Yellow Logo Adaptation)

Menjaga kontras dramatis panggung gelap ala *Impossible Foods* (`#260212` -> `#2A0904`) dan mengganti aksen magenta/merah ke **Merah & Kuning resmi logo Namirims** (`Namirims_20260812_135540_0000.pdf`).

### Token Warna (`--lp-*` di `src/styles/landing.css`)
| Token | Hex | Peran Visual | Rasio Kontras Terukur (WCAG) |
| :--- | :--- | :--- | :--- |
| `--lp-stage` | `#2A0904` | Latar panggung gelap Hero & Footer (Espresso-Maroon) | Dasar gelap |
| `--lp-stage-elevated` | `#4A0E06` | Permukaan kartu gelap, chip sekunder, blok transisi | Dasar gelap sekunder |
| `--lp-red` | `#BC2409` | Floating navbar pill, blok aksen merah Namirims, label kategori | `#FFFFFF` di `#BC2409` = **6.19:1 (PASS AA)**; `#FCE130` di `#BC2409` = **4.70:1 (PASS AA)** |
| `--lp-red-hover` | `#9E1D06` | Hover state tombol/surface merah | > 7:1 dengan putih |
| `--lp-yellow` | `#FCE130` | Tipografi display Hero, CTA utama, highlight aktif | `#FCE130` di `#2A0904` = **14.00:1 (AAA)**; `#2E1E12` di `#FCE130` = **12.17:1 (AAA)** |
| `--lp-yellow-soft` | `#FDE68A` | Sub-accent teks hangat di atas stage gelap | `#FDE68A` di `#4A0E06` = **12.43:1 (AAA)** |
| `--lp-cream` | `#FFF9EE` | Latar section bacaan (Katalog Paket, Aturan Skip, FAQ) | `#2E1E12` di `#FFF9EE` = **15.29:1 (AAA)** |
| `--lp-cream-card` | `#FFFFFF` | Kartu harga/FAQ di atas Krem Hangat | Border `#EADBC8` |
| `--lp-ink` | `#2E1E12` | Teks utama di atas Krem/Kuning (Cokelat Espresso dari outline logo) | **15.29:1** di Krem; **12.17:1** di Kuning |
| `--lp-ink-muted` | `#644A3A` | Teks deskripsi/sekunder di atas Krem | **7.76:1 (AAA)** di Krem |

> **Aturan Keras Palet:** Jangan pernah menaruh teks Kuning (`#FCE130`) di atas Krem (`#FFF9EE`) atau Putih (`#FFFFFF`). Kuning hanya dipakai sebagai teks di atas `#2A0904` / `#4A0E06` / `#BC2409`, atau sebagai latar tombol/badge dengan teks `#2E1E12`.

### Tipografi
- **Display & Navbar:** `Barlow Condensed` (weight `700`, `800`, `900`, `text-transform: uppercase`, tight line-height `0.92`–`1.0`) — dimuat non-blocking via Google Fonts di `index.html` bersama `Plus Jakarta Sans`.
- **Body, Harga & UI:** `Plus Jakarta Sans` (`400`, `500`, `600`, `700`, `800`) dengan `font-variant-numeric: tabular-nums` untuk nominal harga, porsi, dan jam cut-off WIB.
- **Skala Fluid (`clamp()`):**
  - Hero Display `h1`: `clamp(3.25rem, 9.5vw, 7.5rem)`
  - Section Heading `h2`: `clamp(2.1rem, 4.8vw, 3.75rem)`
  - Body: `clamp(0.95rem, 1.1vw, 1.05rem)`

---

## 4. Food Photography Asset Contract (`import.meta.glob`)

Karena pemilik akan memasukkan foto asli dapur Namirims secara mandiri, landing page menggunakan **auto-discovery Vite** tanpa import statis yang memecahkan build:

- **Folder Aset:** `fs/frontend/src/assets/food/`
- **Konvensi Nama File:**
  - `hero-1.{jpg,jpeg,png,webp}` — Slot stiker kiri-atas (mis. Ayam Bakar + Lalapan)
  - `hero-2.{jpg,jpeg,png,webp}` — Slot stiker kanan-atas (mis. Telur Balado + Sayur)
  - `hero-3.{jpg,jpeg,png,webp}` — Slot stiker kiri-bawah (mis. Capcay / Tumisan)
  - `hero-4.{jpg,jpeg,png,webp}` — Slot stiker kanan-bawah (mis. Paket Kotak Katering Namirims)
  - `hero-center.{png,webp}` *(opsional)* — Cutout piring/mangkuk transparan di tengah judul raksasa (jika belum ada, slot tengah otomatis menampilkan emblem `namirims-logo.png` berbingkai rapi).
- **Mekanisme Loader (`src/lib/foodAssets.js`):**
  ```js
  const modules = import.meta.glob('../assets/food/*.{jpg,jpeg,png,webp,JPG,JPEG,PNG,WEBP}', {
    eager: true,
    import: 'default',
  });
  ```
- **Perilaku Fallback Jujur (Sebelum Foto Asli Di-upload):**
  - Setiap slot tanpa file asli merender **Scalloped/Notched Frame Placeholder** bergaya editorial (latar `#4A0E06`, garis putus-putus `#FDE68A/40`, teks jelas `Foto Menu 1` .. `Foto Menu 4` + caption nama contoh menu & petunjuk `fs/frontend/src/assets/food/hero-X.jpg`).
  - Semua `<img>` saat foto tersedia wajib menyertakan `width`, `height`, `aspect-ratio`, dan `alt` deskriptif (`R-39`, `R-40`), serta `fetchPriority="high"` untuk aset above-the-fold.
  - Begitu user menaruh file `hero-1.jpg`..`hero-4.jpg` di folder tersebut, Vite langsung memakainya tanpa ubah satu baris kode pun.

---

## 5. Section-by-Section Architecture (RHYTHM 3 — Varied Compositions)

Setiap section memiliki komposisi berbeda agar tidak monoton (`R-05`), dengan data statis lokal yang 100% sinkron dengan aturan bisnis Namirims (`TECHNICAL_BLUEPRINT.md`).

### 5.1 Sticky Floating Red Pill Navbar (Refero Impossible Foods Motif)
- **Visual:** Bar merah Namirims (`#BC2409`) berbentuk pill melayang di atas (`margin: 12px 16px`, `border-radius: 9999px`) dengan `max-width: 1280px`.
- **Kiri:** Logo `namirims-logo.png` (`36×36`) + wordmark `NAMIRIMS` (`Barlow Condensed 800`, putih).
- **Tengah (Desktop `>= 900px`):** Tautan anchor nyata: `PAKET` (`#paket`), `CARA SKIP` (`#cara-skip`), `AREA & ALERGI` (`#area-alergi`), `FAQ` (`#faq`).
- **Kanan:**
  - Tautan halus/pill gelap (`#2A0904`, teks `#FFF9EE`): `PORTAL DAPUR` -> `/admin`
  - Pill kuning utama (`#FCE130`, teks `#2E1E12`): `PESAN` -> `/order`
- **Mobile (`< 900px`):** Logo + CTA `PESAN` tetap terlihat, ditambah tombol `Menu` berlabel (bukan bare hamburger, `antislop-layoutmobile`) yang membuka drawer/sheet navigasi (tutup via `Escape`, fokus kembali ke tombol pemicu).

### 5.2 Section 1 — Hero Culinary Statement (`#2A0904` Dark Stage)
- **Komposisi Desktop (`>= 1024px`):**
  - Panggung gelap `#2A0904` (`min-height: min(88dvh, 780px)` — bukan `100vh` kaku).
  - Tengah: Eyebrow teks biasa (bukan pill badge, `R-09`) `KATERING HARIAN MAHASISWA IPB DRAMAGA`, diikuti display headline raksasa `Barlow Condensed 900` berwarna `#FCE130`:
    - Baris 1: `MAKAN BERES,`
    - Emblem tengah inline (`namirims-logo.png` atau `hero-center.png` opsional)
    - Baris 2: `KULIAH JALAN TERUS.`
  - Subheadline ringkas `#FFF9EE` (`max-width: 52ch`): *"Antar rutin Senin sampai Sabtu ke Asrama IPB, Cifor, dan Kost Dramaga. Libur makan tinggal skip sebelum cut-off, kuota otomatis geser."*
  - CTA Utama: Pill kuning `#FCE130` (`#2E1E12` bold) **`LIHAT PAKET & PESAN`** (`#paket`) + tautan sekunder **`KELOLA JADWAL / SKIP`** (`/order`).
  - **4 Stiker Foto Makanan Die-Cut (`hero-1`..`hero-4`)** mengorbit di 4 sudut menggunakan `clip-path` bentuk organik/scalloped/notched khas Impossible Foods + **scroll-parallax halus** (`translateY` berbasis `requestAnimationFrame`, berhenti total saat `prefers-reduced-motion: reduce`).
- **Komposisi Mobile (`375px` – `1023px`):**
  - Judul raksasa, subheadline, dan 2 CTA tersusun penuh dan bersih di atas tanpa elemen bertabrakan.
  - Di bawah CTA, 4 kartu foto makanan die-cut tampil sebagai **strip horizontal snap-scroll** (`overflow-x: auto; scroll-snap-type: x mandatory`) berbingkai scalloped dengan label nama menu di bawah tiap foto. Zero horizontal overflow pada `body`.

### 5.3 Section 2 — Katalog Paket Langganan (`#paket`, `#FFF9EE` Warm Cream)
- **Komposisi:** Header asimetris (judul `Barlow Condensed` merah `#BC2409` di kiri, ringkasan jadwal `Senin - Sabtu · Tanpa biaya antar` di kanan), diikuti grid **3 kartu paket nyata** (dari data statis paket Namirims: `HARIAN_HEMAT_10`, `HARIAN_NIKMAT_20`, `HARIAN_KENYANG_24` — bukan 3 kolom arbitrer, memang 3 tier paket aktual).
- **Detail Tiap Kartu:**
  - Jumlah porsi (`10 Porsi` / `20 Porsi` / `24 Porsi`), sesi (`Siang saja` atau `Siang & Malam`), harga total + harga per porsi terhitung nyata (mis. `Rp130.000` · `Rp13.000/porsi`), hari antar `Senin - Sabtu`.
  - Kartu `Paket Nikmat Siang & Malam (20 Porsi)` diberi aksen bingkai `#BC2409` dengan alasan operasional jelas: *"Sesi lengkap Siang & Malam"*, bukan label klise "Most Popular" (`R-09` / `R-31`).
  - Tombol CTA spesifik per paket: **`Pilih Paket Hemat`**, **`Pilih Paket Nikmat`**, **`Pilih Paket Kenyang`** -> navigasi ke `/order?pkg=<CODE>`.
- **Contoh Rotasi Menu Harian (Sub-band di dalam `#paket`):**
  - Strip horizontal/2-kolom berlabel jujur **`Contoh Rotasi Menu Dapur`** (Siang: *Ayam Bakar Madu + Sayur Asem + Tahu Tempe*; Malam: *Telur Balado + Capcay Kuah + Kerupuk*) agar mahasiswa punya gambaran konkret.

### 5.4 Section 3 — Skip Fleksibel 2 Pintu (`#cara-skip`, `#4A0E06` Deep Maroon Split Showcase)
- **Komposisi:** Layout 2 kolom editorial kontras tinggi (berbeda dari grid kartu paket di atas):
  - **Kolom Kiri (Aturan Cut-off & Konservasi Kuota):** Tipografi besar kuning `#FCE130` menampilkan 2 jam patokan nyata:
    - `08:30 WIB` — Batas skip Makan Siang
    - `15:00 WIB` — Batas skip Makan Malam
    - Penjelasan singkat mekanisme **+1 Rollover Otomatis** (skip 1 porsi = +1 jadwal baru di akhir periode; batal skip sebelum cut-off = jadwal kembali, kuota tetap utuh).
  - **Kolom Kanan (2 Pintu Masuk):** 2 panel bertumpuk kontras:
    1. **Via Web Portal (`/order`):** Pilih tanggal & sesi di kalender, status langsung tercatat instan.
    2. **Via Chat WhatsApp:** Cukup chat santai (contoh gelembung chat: *"Min besok siang skip ya"*), dicatat otomatis ke antrean Admin untuk konfirmasi cepat.

### 5.5 Section 4 — Jangkauan Pengantaran & 9 Pantangan Alergi (`#area-alergi`, `#FFF9EE` Warm Cream)
- **Komposisi:** Split editorial (kiri daftar klaster pengantaran bernomor besar, kanan panel khusus alergi & catatan dapur):
  - **3 Klaster Resmi:** `01 Asrama IPB` · `02 Asrama Cifor` · `03 Kost Dramaga` (sinkron dengan `dorm_cluster` di backend & DS).
  - **9 Pantangan Alergi Terstruktur:** Menampilkan tepat 9 alergen kanonik dari `ds/allergens/allergen_ner.py` (`udang`, `telur`, `kacang`, `susu`, `ikan`, `cumi`, `kepiting`, `gluten`, `kedelai`) sebagai tag informatif + catatan bahwa mahasiswa bisa mengubah pantangan kapan saja lewat `/order` atau WhatsApp.

### 5.6 Section 5 — FAQ Spesifik Katering Namirims (`#faq`, `#FFF9EE` -> `#2A0904` transition)
- **Komposisi:** Accordion interaktif aksesibel (`<button aria-expanded aria-controls>`, operasi keyboard penuh, 1 atau lebih item bisa dibuka) berisi **5 pertanyaan operasional nyata** (`R-28`):
  1. *Bagaimana aturan jam cut-off kalau mau skip makan?* (`< 08:30 WIB` siang, `< 15:00 WIB` malam; lewat jam itu porsi tetap dimasak).
  2. *Apakah kuota saya hangus kalau skip?* (Tidak, otomatis geser +1 slot ke hari pengantaran berikutnya Senin–Sabtu).
  3. *Bagaimana cara membatalkan skip kalau jadwal kuliah berubah?* (Bisa langsung di `/order` atau chat WA sebelum jam cut-off sesi yang sama).
  4. *Apakah hari Minggu ada pengantaran?* (Tidak, jadwal pengantaran rutin Senin–Sabtu).
  5. *Bagaimana cara bayar dan aktivasi langganan?* (Ajukan paket di `/order`, konfirmasi transfer ke Admin Dapur, lalu jadwal porsi otomatis aktif).

### 5.7 Section 6 — Final CTA Band & Compact 2-Column Footer (`#2A0904` Dark Stage)
- **Banner CTA Penutup:** Blok `#BC2409` dengan judul `SIAP BERLANGGANAN MINGGU INI?` (kuning `#FCE130`) + tombol `Buka Portal Pesan (/order)`.
- **Footer Ringkas 2 Kolom (Bukan 4-column template, `R-05`):**
  - **Kolom 1 (Identitas & Jam Operasional):** Logo `namirims-logo.png`, nama `Namirims Catering`, deskripsi singkat operasional Dramaga Bogor, dan pengingat jam cut-off WIB (`Siang < 08:30`, `Malam < 15:00`, `Pengantaran Sen - Sab`).
  - **Kolom 2 (Navigasi Nyata & Kontak):** Link nyata ke `#paket`, `#cara-skip`, `#area-alergi`, `#faq`, `/order` (Portal Mahasiswa), `/admin` (Portal Dapur), serta tombol WhatsApp yang membaca `import.meta.env.VITE_NAMIRIMS_WA_PHONE` (bila env belum diset, mengarah ke `/order` tanpa nomor palsu).

---

## 6. File Plan & Ownership Boundaries (`fs/frontend/` Only)

Tidak ada perubahan di luar `fs/frontend/` (sesuai `AGENTS.md` strict track ownership).

1. `fs/frontend/index.html` — Tambah Google Font `Barlow Condensed` (700, 800, 900) non-blocking bersama `Plus Jakarta Sans`.
2. `fs/frontend/src/lib/router.js` — Lightweight History API router (`useRoute`, `navigate`, query parser untuk `/`, `/order`, `/admin`).
3. `fs/frontend/src/lib/foodAssets.js` — Vite `import.meta.glob` loader untuk `src/assets/food/hero-{1..4,center}.*` dengan metadata fallback jujur.
4. `fs/frontend/src/data/landingData.js` — Konstanta statis terstruktur (3 paket aktual sinkron dengan `INITIAL_PACKAGES`, contoh rotasi menu, 3 klaster pengantaran, 9 alergen kanonik, 5 FAQ nyata).
5. `fs/frontend/src/styles/landing.css` — Token `--lp-*`, bentuk `clip-path` scalloped/notched die-cut, kelas tipografi `Barlow Condensed`, transisi halus + `@media (prefers-reduced-motion: reduce)`.
6. `fs/frontend/src/pages/landing/LandingPage.jsx` — Implementasi penuh 6 section + sticky red pill navbar + mobile menu drawer + accordion FAQ + desktop hero parallax.
7. `fs/frontend/src/App.jsx` — Integrasi `useRoute()` untuk memetakan `/` -> `LandingPage`, `/order` -> `StudentPortalPage` (dengan handoff `?pkg=` & trigger `AuthModal` saat live backend butuh login), `/admin` -> seluruh layar Admin existing.
8. `fs/frontend/src/pages/student/StudentPortalPage.jsx` — Tambah dukungan prop `initialPackageCode` (otomatis buka tab `Paket Katering` dan sorot paket yang dipilih dari Landing Page) + tombol kembali ke `/` (Beranda) atau `/admin` (jika Admin).

---

## 7. Verification & Acceptance Criteria

1. **Build & Bundle:** `cd fs/frontend && npm run build` lulus tanpa error/warning; `LandingPage` di-code-split atau tetap menjaga chunk utama cepat.
2. **Routing & Handoff:**
   - `/` merender Landing Page penuh tanpa error saat backend offline maupun online.
   - Klik `Pilih Paket Hemat` -> URL berubah ke `/order?pkg=HARIAN_HEMAT_10` -> paket tersorot di Portal Mahasiswa (dan membuka modal login OTP bila live API mengembalikan 401).
   - Klik `Portal Dapur` -> URL berubah ke `/admin` -> seluruh 5 layar wireframe Admin bekerja normal; tombol Back/Forward browser (`popstate`) berfungsi mulus.
3. **Asset Auto-Discovery:** Build lulus meski `fs/frontend/src/assets/food/` masih kosong (menampilkan frame scalloped berlabel jujur); saat `hero-1.jpg` ditaruh di folder tersebut, gambar langsung tampil dengan `width`/`height` eksplisit.
4. **Responsive & Accessibility Gate:**
   - Zero horizontal overflow pada `375px`, `768px`, `1280px`, `1440px`.
   - Semua kontrol memenuhi tap target `>= 44px`, `cursor: pointer`, `:focus-visible`, keyboard navigation (`Tab`, `Enter`, `Escape` pada mobile drawer & modal), dan `prefers-reduced-motion: reduce` menonaktifkan parallax.
   - Zero em dash (`—`), zero emoji dekoratif, zero testimoni/statistik palsu, dan seluruh kontras warna mengikuti tabel WCAG AA di Section 3.

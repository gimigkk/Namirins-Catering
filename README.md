# Namirims Catering — Asah 2026 Capstone (`A26-CS120`)

![Asah 2026 Playbook](https://img.shields.io/badge/Asah%202026-Playbook%20Compliant-10B981?style=flat-square&labelColor=0F172A) ![Ship Model](https://img.shields.io/badge/Model-Qwen3--1.7B%20Q4__K__M%20(1.03%20GiB)-615CED?style=flat-square&labelColor=0F172A&logo=qwen&logoColor=white) ![Sealed 600 Accuracy](https://img.shields.io/badge/Sealed%20600-93.83%25%20bf16%20%7C%2091.67%25%20Q4__K__M-059669?style=flat-square&labelColor=0F172A) ![Runtime](https://img.shields.io/badge/Runtime-Oracle%20A1%20Docker%20Compose-2563EB?style=flat-square&labelColor=0F172A&logo=docker&logoColor=white)

> **Live Production:** [https://namirims.raftfeed.dev](https://namirims.raftfeed.dev) · **AI OpenAPI Docs:** [https://namirims.raftfeed.dev/ai/docs](https://namirims.raftfeed.dev/ai/docs)  
> **Model GGUF (Evaluator Share):** [Download `palipi-qwen3-1.7b-q4_k_m.gguf`](https://drive.google.com/file/d/1o37DQ-hj2S1CA0xrWZU_rHfP2MLZ5wgl/view?usp=drive_link) · **Recipient:** `capstone@student.devacademy.id`

### Daftar Isi
1. [Ringkasan Proyek](#1-ringkasan-proyek)
2. [Struktur Monorepo (Ownership-First)](#2-struktur-monorepo-ownership-first)
3. [Status Production dan Deployment](#3-status-production-dan-deployment)
4. [Panduan Menjalankan Secara Lokal](#4-panduan-menjalankan-secara-lokal)
5. [Evaluasi AI Engineering (`PaLiPi` dan Agentic Reply Bot)](#5-evaluasi-ai-engineering-palipi-dan-agentic-reply-bot)
6. [Analitik Data Science, Prakiraan 14 Hari, dan Audit `clean_v2`](#6-analitik-data-science-prakiraan-14-hari-dan-audit-clean_v2)
7. [Sumber Dataset, Model, dan Library](#7-sumber-dataset-model-dan-library)
8. [Verifikasi dan Evaluasi Lintas-Track](#8-verifikasi-dan-evaluasi-lintas-track)
9. [Tautan Model dan Dokumentasi Utama](#9-tautan-model-dan-dokumentasi-utama)

---

## 1. Ringkasan Proyek

Monorepo produksi lintas jalur (**Full-Stack**, **AI Engineering**, **Data Science**) untuk **Namirims Catering** — operasional katering mahasiswa harian di klaster kos dan asrama sekitar IPB Dramaga, Bogor.

### 1.1 Latar Belakang Masalah & Kondisi Sebelum vs Sesudah Solusi
- **Pengguna sasaran:** Owner/Admin dapur Namirims Catering (pengguna utama) serta mahasiswa pelanggan katering harian di Asrama IPB, Asrama Cifor, dan kos sekitar IPB Dramaga.
- **Kondisi sebelum solusi:** Seluruh pesanan rutin, pengajuan skip jadwal makan, ralat tanggal, dan catatan pantangan/alergi masuk melalui chat WhatsApp yang tidak terstruktur lalu disalin manual oleh Owner ke spreadsheet. Menjelang batas cutoff (`00:00 WIB` makan pagi / H-1, `12:00 WIB` makan sore), pesan sering terbaca namun terlupa dicatat sehingga porsi tetap dimasak (risiko pemborosan bahan), sisa kuota pelanggan tidak sinkron, dan ~1–2 jam kerja per hari tersita untuk rekap manual (lihat [Catatan Wawancara UMKM](docs/Submission%20Stuff/INTERVIEW.md)).
- **Pendekatan sesudah solusi:** Arsitektur **Dual-Intake** (Web Portal Mandiri + WhatsApp `PaLiPi`) dengan mekanisme **Human-in-the-Loop (HITL)** — model AI hanya menyusun draf keputusan terstruktur secara pasif agar Owner cukup memverifikasi dan menyetujui dengan 1 klik tanpa mutasi manifes dapur secara otonom.

### 1.2 Arsitektur & Fitur Utama per Track
- **Full-Stack Web App (`fs/`)**:
  - **Landing Page (`/`) & Portal Mahasiswa (`/order`)**: Daftar/masuk via WhatsApp OTP atau Google Sign-In terhubung WhatsApp, pilih paket, kelola skip/batal skip dengan cutoff `00:00`/`12:00 WIB`, dan atur pantangan/alergi.
  - **Admin Dashboard (`/admin`)**: `Beranda` (termasuk kartu ringkas adaptif `Perkiraan Belanja & Pola Skip`), `Antrean` HITL, `Manifes` dapur realtime SSE, persetujuan langganan, `Pelanggan & Prediksi` (2 lapisan informasi bahasa dapur untuk Owner non-IT + rincian teknis), dan pengaturan `Bot` WAHA + jadwal mingguan. 100% beroperasi manual meski modul AI dimatikan.
- **Hybrid AI & WhatsApp Gateway (`ae/`)**:
  - **PaLiPi (*Passive Listening Pipeline*)**: SLM lokal `Qwen3-1.7B Q4_K_M` (`llama-server` CPU 24/7) mengubah chat multi-turn WA menjadi draf keputusan terstruktur (`APPLY_SKIP`, `CANCEL_SKIP`, `UPDATE_DIETARY`, `RENEW_PACKAGE`, `ESCALATE_OWNER`, `NEEDS_REVIEW_CLARIFY`, `QUERY_ONLY`) dengan cutoff deterministik `00:00`/`12:00 WIB`.
  - **Mode Pasif (`PASSIVE`)**: *Passive autofill* — staging draf HITL tanpa auto-reply agar Admin memegang kendali penuh saat sedang membalas langsung.
  - **Mode Agentic (`AGENTIC` / `bot_schedule` mingguan Admin)**: *Two-Step Agentic Reply Bot* — PaLiPi mengekstrak draf, lalu LLM proprietary via `9router` eksternal (`https://ai.raftfeed.dev/v1`) membalas sopan dalam Bahasa Indonesia (netral waktu, tanpa mengklaim approval, menolak topik di luar konteks, dan otomatis berhenti saat Admin ikut membalas).
- **Data Science & Forecasting (`ds/`)**:
  - Assessment & cleaning workbook UMKM (`179` respons), dataset operasional sintetis berlabel (`2.016` baris), peramalan permintaan **14 hari otomatis** (`LightGBM` vs `Seasonal Naive lag 7`, ambang `84` hari operasional lengkap berurutan dengan rekonsiliasi sesi terverifikasi), analitik skip operasional & simulasi, ekstraktor alergen pure-Python (`9` alergen kanonis), serta audit dataset `clean_v2`.

---

## 2. Struktur Monorepo (Ownership-First)

```text
Namirims-Catering/
├── README.md                           # Dokumen utama & ringkasan bukti rubrik Asah 2026
├── AGENTS.md                           # Guardrails coding agent lintas track (+ CLAUDE.md -> @AGENTS.md)
├── .env.example                        # Template seluruh variabel Contract 6 (tanpa secret)
├── .gitignore                          # Abaikan .env, **/models/, *.gguf, node_modules/, *.xlsx
├── .dockerignore                       # Kecualikan **/models/, .venv/, node_modules/ dari build Docker
├── docker-compose.yml                  # Stack lokal/VPS mandiri (postgres, fs-api, caddy)
├── docker-compose.coolify.yml          # PostgreSQL produksi di Coolify (namirims-db)
├── docker-compose.ae.coolify.yml       # Stack production AE di Coolify (llama-server, waha, ae-api)
├── .github/
│   ├── CODEOWNERS                      # Kepemilikan 1-to-1 per track (/fs/, /ae/, /ds/, /infra/)
│   └── workflows/deploy.yml            # CI/CD ARM64 dan verifikasi rilis blue-green dari main
│
├── fs/                                 # [FS] Full-Stack (100% milik tim FS)
│   ├── frontend/                       # React 19 + Vite 6 + Tailwind 4 + Recharts (mobile-first 375px)
│   │   ├── src/
│   │   │   ├── components/             # AppShell, Avatar, Icons, Modal, useAdminHighlight
│   │   │   ├── lib/                    # api.js (Axios), router.js, wib.js, foodAssets.js
│   │   │   ├── pages/
│   │   │   │   ├── landing/            # LandingPage.jsx (/)
│   │   │   │   ├── auth/               # AuthModal, SignInPage, GoogleSignIn, WhatsAppLink
│   │   │   │   ├── student/            # StudentPortalPage.jsx (/order)
│   │   │   │   └── admin/              # HomePage, QueuePage, DraftDetailPage, ManifestPage,
│   │   │   │                           # CustomersAnalyticsPage, AnalyticsDashboard,
│   │   │   │                           # analyticsPresentation.js, AgenticSettingsPage
│   │   │   ├── student/                # skip-cutoff.mjs (logika cutoff WIB sisi klien)
│   │   │   ├── data/ & styles/         # Data statis landing & stylesheet app/landing
│   │   └── test/                       # analytics-presentation, google-whatsapp, kitchen-load (12 tes)
│   └── backend/                        # Node.js 20 + Express 5 (/api/v1/*) — satu-satunya penulis PostgreSQL
│       ├── Dockerfile                  # Image fs-api (Node 20 + runner Python LightGBM)
│       ├── migrations/                 # 001_init.sql, 002_analytics.sql, 003_google.sql (17 tabel)
│       ├── seeds/001_seed.sql          # Seed skema referensi
│       ├── src/
│       │   ├── db/                     # cli.js, migrate.js, ensure-schema.js, seed.js, pool.js
│       │   ├── middleware/             # auth.js (HttpOnly JWT), errors.js
│       │   ├── routes/                 # public, auth, google, student, internal,
│       │   │                           # admin-{analytics,audit,config,customers,hitl,manifest,stream,subs,wa}
│       │   └── services/               # ae-client, analytics-{forecast,snapshots,workers}, audit,
│       │                               # deliveries, hitl, manifest, otp, outbox, phone, sse, tokens, wib
│       └── test/                       # 12 suite uji PG16 & API (129 tes)
│
├── ae/                                 # [AE] AI Engineering (100% milik tim AE)
│   ├── Dockerfile                      # Image ae-api FastAPI (--workers 1)
│   ├── requirements.txt                # Dependensi produksi serving (fastapi, uvicorn, httpx, pydantic)
│   ├── requirements-train.txt          # Dependensi riset/fine-tuning & evaluasi
│   ├── app/                            # FastAPI ae-api (main, waha, buffer 2.5s, agent_bot, reply_policy, clock)
│   ├── palipi/                         # Paket inti PaLiPiEngine, adapter FastAPI, training & evaluasi
│   │   ├── __init__.py                 # Ekspor PaLiPiEngine
│   │   ├── common.py                   # Skema, kalender [D0]..[D15], cutoff WIB & subsumpsi
│   │   ├── pipeline.py                 # Core PnP PaLiPiEngine (stdlib + httpx)
│   │   ├── serve_api.py                # Adapter FastAPI (/health, /v1/decision, /v1/predict-intent)
│   │   ├── train_slm.py                # Script fine-tuning LoRA & evaluasi 600 sealed
│   │   ├── train_slm_colab.ipynb       # Notebook Colab A100
│   │   └── eval_gguf.py                # Evaluator GGUF 600 sealed via llama-server
│   ├── datasets/                       # clean_train (4.827), clean_val (690), sealed/ (600, immutable)
│   ├── reports/                        # Laporan JSON benchmark 9-model, clean_dataset_audit.json, agent_behavior
│   ├── models/                         # GITIGNORED — palipi-qwen3-1.7b-q4_k_m.gguf (1.03 GiB, via GDrive)
│   └── tests/                          # test_pipeline, test_ae_app, test_ooc_refusal, test_reply_evaluation, evaluate_*
│
├── ds/                                 # [DS] Data Science (100% milik tim DS)
│   ├── allergens/allergen_ner.py       # Ekstraktor alergen pure-Python stdlib (Contract 5)
│   ├── analytics/                      # seed.py & skip_metrics.py (agregasi metrik skip & seed)
│   ├── forecasting/                    # runner.py (CLI LightGBM vs Seasonal Naive 14 hari) & requirements.txt
│   ├── data_public/                    # namirims_synthetic_ops.csv (2.016 baris, is_synthetic=true)
│   ├── data_privat/                    # GITIGNORED — workbook UMKM mentah (*.xlsx)
│   ├── notebooks/                      # 00..04 (merge, assessment, cleaning, forecasting 7d/14d, allergen, audit clean_v2)
│   ├── seed_analytics.sql              # Seed SQL 42 prakiraan 7 hari + 516 metrik skip simulasi
│   ├── DATA_DICTIONARY.md              # Kamus data, kontrak analitik & asal-usul data
│   ├── PROJECT_BRIEF_DS.md             # Draf & ringkasan QA angka Data Science
│   ├── requirements.txt                # Dependensi DS (pandas, lightgbm, scikit-learn); requirements-dev.txt menambah pytest
│   └── tests/                          # test_allergen_ner, test_ds01, test_forecast_runner, test_skip_metrics (77 tes)
│
├── infra/                              # [OPS] Caddyfile & Dockerfile (multi-stage frontend + Caddy reverse proxy)
├── scripts/                            # fs-acceptance.sh (uji penerimaan stack FS)
└── docs/                               # TECHNICAL_BLUEPRINT.md (SSOT), PROJECT_TRACKER.md, Bibles, Playbook, Logbook, arsip submisi
```

---

## 3. Status Production dan Deployment

### 3.1 Status Live Production & CI/CD (`https://namirims.raftfeed.dev` — 20 Desember 2026)

Di VPS ARM64, Coolify mengelola PostgreSQL (`docker-compose.coolify.yml`), AE (`docker-compose.ae.coolify.yml`), dan Traefik. Traefik Coolify menangani TLS/HTTPS (DNS Cloudflare proxied + sertifikat origin Let's Encrypt), sementara Caddy mengelola routing SPA, `/api/v1/*`, `/ai/docs`, `/ai/v1/*`, dan memblokir `/internal/*` dengan `404`.

### Rilis blue-green

Setelah pengujian di `main` lulus, GitHub Actions menerbitkan `namirims-web:production` dengan label SHA commit dan digest image API. Timer `namirims-rollout.timer` memeriksa GHCR setiap 90 detik. Host menjalankan migrasi, menguji API dan Caddy di slot cadangan, lalu mengganti rute Traefik secara atomik. Aset rilis sebelumnya tetap tersedia. Proxy privat mempertahankan alamat `fs-api:4000` untuk AE. Perubahan AE diproses terpisah oleh Coolify.

- **Prasyarat host** — Docker dengan akses baca GHCR, Bash, curl, jq, flock, jaringan `namirims-net` dan `coolify`, serta direktori dinamis Traefik di `/data/coolify/proxy/dynamic`. Pertahankan volume PostgreSQL yang ada. Cadangkan DB sebelum migrasi dan pastikan skema baru masih kompatibel dengan API sebelumnya.
- **Konfigurasi** — Pasang `infra/rollout.sh` di `/opt/namirims/rollout/` (root, mode 700) dan kedua unit `infra/namirims-rollout.*` di `/etc/systemd/system/`. Sinkronkan perubahan skrip/unit secara manual setelah ditinjau. File `api.env` di direktori rollout (root, mode 600) menyimpan konfigurasi API produksi yang sebelumnya dikelola Coolify. Perbarui file ini saat merotasi kredensial. Jangan masukkan ke Git.
- **Operasi** — Dari direktori rollout, gunakan `./rollout.sh --bootstrap <SHA>` hanya untuk pemasangan pertama dengan image bertag SHA. Jalankan `systemctl daemon-reload && systemctl enable --now namirims-rollout.timer`. Pantau dengan `journalctl -u namirims-rollout.service` dan periksa `X-Namirims-Release` pada `/api/v1/health`.
- **Rollback** — Jalankan `./rollout.sh --rollback` sebagai root untuk mengaktifkan pasangan image sebelumnya dan menahan promosi otomatis. Skema DB tidak dikembalikan. Setelah versi pengganti siap, jalankan `rm -f hold && systemctl start namirims-rollout.service` dari direktori rollout. Restart manual PostgreSQL atau AE tetap memerlukan perencanaan terpisah.

- **Endpoint publik terverifikasi:**
  - `GET /` → `200 OK` (Landing Page & SPA React+Vite)
  - `GET /api/v1/health` → `200 OK` (PostgreSQL 16 sehat)
  - `GET /api/v1/packages` → `200 OK` (`8` paket aktif bersesi kanonis `morning`/`afternoon`)
  - `GET /api/v1/auth/me` & `GET /api/v1/admin/*` → `401` (terlindungi JWT HttpOnly)
  - `GET /internal/*` → `404` (diblokir Caddy)
  - `GET /ai/docs` & `GET /ai/openapi.json` → `200 OK` (`ae-api` v2.0.0)
- **Verifikasi Dashboard Admin live (`/admin`, desktop & `375 px`):** `0` error konsol JS dan `0` error API. Manifes menggunakan sesi `morning`/`afternoon`, `Beranda` menampilkan kartu ringkas adaptif `Perkiraan Belanja & Pola Skip`, halaman `Prediksi Dapur` menampilkan edisi historis `42/42` slot (`7–13 Des 2026`), skip operasional (`18–19 Des 2026`: `2/2` hari lengkap, `0%`, `0/28` porsi), dan skip simulasi (`14 Sep–6 Des 2026`: `84/84` hari lengkap, `8,52%`, `919/10.787` porsi).
- **Jadwal job otomatis forecast 14 hari pertama:** `2026-12-21 02:00 WIB` (`2026-12-20T19:00:00.000Z`, siklus `21 Des 2026 – 3 Jan 2027`). Progres rinci per track dicatat di [docs/PROJECT_TRACKER.md](docs/PROJECT_TRACKER.md).

### 3.2 Bootstrap VPS Manual (`/opt/namirims`)

<details>
<summary>Lihat langkah instalasi mandiri menggunakan <code>docker-compose.yml</code></summary>

Untuk deployment mandiri menggunakan `docker-compose.yml` (PostgreSQL 16, `fs-api`, dan Caddy; hanya Caddy terhubung ke network eksternal `coolify` tanpa memublikasikan port host untuk DB/backend):

1. Salin `.env.example` menjadi `.env` privat dan buat `secrets/postgres_password` (`chmod 600`) dengan password acak yang sama seperti pada `DATABASE_URL=postgres://namirims:<password>@postgres:5432/namirims`.
2. Isi `DOMAIN`, `JWT_SECRET`, dan `INTERNAL_API_KEY`. Compose menetapkan `NODE_ENV=production` serta menonaktifkan bypass OTP. Jangan menimpa kredensial atau menghapus volume `namirims_pg_data` saat pembaruan.
3. Letakkan artefak model GGUF di `/opt/namirims/models/palipi-qwen3-1.7b-q4_k_m.gguf`.

```bash
cd /opt/namirims
docker compose config --quiet
docker compose build fs-api
docker compose up -d --wait postgres
# Hanya pada database baru (bukan saat update rutin):
docker compose run --rm fs-api node src/db/cli.js migrate
docker compose up -d --wait fs-api caddy
docker compose ps
```

Pada pembaruan aplikasi berikutnya, cukup jalankan ulang `docker compose build fs-api` dan `docker compose up -d --wait fs-api caddy`. Pembuatan akun admin dan katalog paket awal dilakukan melalui `db:seed` menggunakan data operasional yang dikonfirmasi Owner.

</details>

---

## 4. Panduan Menjalankan Secara Lokal

### 4.1 Full-Stack Backend & Database (`fs/backend`)

Prasyarat: **Node.js 20.19+** dan **PostgreSQL 16**. Salin `.env.example` menjadi `.env` di root repo lalu isi `DATABASE_URL`. CLI dan server membaca `.env` root (variabel shell tetap diprioritaskan). Jangan commit `.env` atau data seed.

```bash
cd fs/backend
npm ci
npm run db:migrate
# Opsional: muat data seed analitik simulasi (42 prakiraan 7 hari + 516 metrik skip)
npm run db:seed:analytics
npm start
```

- **Aturan migrasi:** Cadangkan database sebelum upgrade dan jalankan migrasi **sebelum** menyalakan backend baru. Database kosong menjalankan `001`–`003` dalam satu transaksi (`17` tabel); database 12 tabel menjalankan `002` & `003`; database versi `002` menjalankan `003`. Skrip rollout menjalankan `ensure-schema.js` dan melewati skema yang sudah mutakhir.
- **Health check:** `GET http://localhost:4000/api/v1/health` mengembalikan `200 OK` saat PostgreSQL terhubung, atau `503` saat DB tidak tersedia. `DEV_OTP_BYPASS=true` selalu ditolak ketika `NODE_ENV=production`.
- **Pengujian & build image:**
  ```bash
  # Jalankan di fs/backend. DATABASE_URL wajib menunjuk PG16 lokal dengan izin CREATEDB.
  npm run lint
  npm run build
  DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5432/postgres npm test
  npm audit

  # Build image backend dari root repo (proses berjalan sebagai user node di port 4000):
  docker build -f fs/backend/Dockerfile -t namirims-fs-api .
  ```

<details>
<summary>Contoh <code>npm run db:seed</code> interaktif (Admin awal &amp; Katalog Paket Owner)</summary>

`db:seed` membaca JSON dari `stdin`: `admin` (`phone`, `full_name`, `password`, opsional `email`) dan `packages` (`code`, `name`, `tier`, `meals_included`, `price_idr`, opsional `sessions_allowed` default `morning`+`afternoon` dan `delivery_days` default Senin–Sabtu). Seed ulang bersifat idempoten dan tidak menimpa password, harga paket, atau konfigurasi bot yang sudah ada.

```powershell
$seedPassword = Read-Host 'Password admin (minimal 12 karakter, maksimal 72 byte UTF-8)' -AsSecureString
$seedInput = @{
  admin = @{
    phone = Read-Host 'Nomor WhatsApp admin'
    full_name = Read-Host 'Nama admin'
    password = [pscredential]::new('seed', $seedPassword).GetNetworkCredential().Password
  }
  packages = @(@{
    code = Read-Host 'Kode paket (huruf kapital/angka/underscore)'
    name = Read-Host 'Nama paket'
    tier = Read-Host 'Tier PaLiPi, misalnya hemat'
    meals_included = [int](Read-Host 'Jumlah porsi paket')
    price_idr = [int](Read-Host 'Harga total paket (IDR)')
  })
}
$seedInput | ConvertTo-Json -Depth 4 -Compress | npm run db:seed
Remove-Variable seedInput, seedPassword
```

</details>

### 4.2 Full-Stack Frontend (`fs/frontend`)

```bash
cd fs/frontend
npm ci
VITE_API_PROXY_TARGET=http://localhost:4000 npm run dev
```

Frontend Vite berjalan di `http://localhost:5173` dan mem-proxy `/api/*` ke `fs-api`. Untuk verifikasi unit test dan build produksi:

```bash
cd fs/frontend
npm test
npm run build
```

### 4.3 Konfigurasi Login Google & WhatsApp (`/order`)

1. Buat [Google OAuth client (Web application)](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid) dan daftarkan origin frontend pada **Authorized JavaScript origins** (tanpa path, mis. `https://namirims.raftfeed.dev` dan `http://localhost:5173`).
2. Set `GOOGLE_CLIENT_ID` dan `WAHA_BUSINESS_PHONE` (`628...`, sama dengan nomor bisnis WAHA) pada environment `fs-api`. Tanpa `GOOGLE_CLIENT_ID`, login manual tetap tersedia; tanpa `WAHA_BUSINESS_PHONE`, mahasiswa memasukkan nomor sendiri untuk menerima OTP.
3. Jalankan frontend, `fs-api`, dan `ae-api` bersamaan (`WAHA_DRY_RUN=false` dan `DEV_OTP_BYPASS=false` untuk pengujian pengiriman nyata).
4. Di `/order`, lanjutkan dengan Google → pilih **Hubungkan WhatsApp** → kirim pesan yang sudah terisi → kembali ke tab semula (atau pilih **Masukkan nomor manual**). OTP berlaku 5 menit (maks. 5 percobaan); sesi penautan berlaku 15 menit. Pencocokan akun hanya berbasis nomor WhatsApp, bukan alamat email. Admin tetap login memakai nomor dan kata sandi.

### 4.4 Modul AI Engineering (`PaLiPi`, GGUF & `9router`)

1. **Unduh model artefak GGUF (`1.03 GiB`):** Unduh `palipi-qwen3-1.7b-q4_k_m.gguf` dari [Google Drive Evaluator Share](https://drive.google.com/file/d/1o37DQ-hj2S1CA0xrWZU_rHfP2MLZ5wgl/view?usp=drive_link) (viewer: `capstone@student.devacademy.id`) dan simpan ke `ae/models/palipi-qwen3-1.7b-q4_k_m.gguf` (gitignored).
2. **Jalankan `llama-server` (CPU 24/7):**
   ```bash
   llama-server \
     -m ae/models/palipi-qwen3-1.7b-q4_k_m.gguf \
     --host 127.0.0.1 --port 8081 \
     -t 4 -tb 4 -c 2048 -np 1 -fa on --no-webui
   ```
3. **Jalankan adapter HTTP FastAPI (`ae/palipi/serve_api.py`):**
   ```bash
   PYTHONPATH=ae \
   LLAMA_SERVER_URL=http://127.0.0.1:8081 \
   PALIPI_CONFIDENCE_THRESHOLD=0.55 \
   uvicorn palipi.serve_api:app --host 0.0.0.0 --port 8000
   ```
   Endpoint adapter: `GET /health`, `POST /v1/decision`, `POST /v1/predict-intent`. Pemakaian langsung di Python (`PYTHONPATH=ae`):
   ```python
   from palipi import PaLiPiEngine

   engine = PaLiPiEngine(llama_url="http://127.0.0.1:8081", confidence_threshold=0.55)
   await engine.warmup()  # isi KV cache system prompt 1x saat boot

   decision = await engine.decide(
       clock="2026-11-28 07:45:00",
       turns=[{"role": "customer", "text": "min besok pagi aku skip dulu ya, ada kelas"}],
   )
   ```
4. **Hubungkan Agentic Reply Bot ke `9router` eksternal:** `ae-api` memakai gateway OpenAI-compatible eksternal (`9router`), bukan container lokal. Isi `LLM_BASE_URL=https://ai.raftfeed.dev/v1`, `LLM_API_KEY`, dan `LLM_MODEL=ag/gemini-4-hydrogen-low` pada `.env` (jangan dikomit), lalu uji dengan `.venv/bin/python -m pytest ae/tests/test_ooc_refusal.py -v -s` (tes live dilewati otomatis bila API key tidak disetel).

---

## 5. Evaluasi AI Engineering (`PaLiPi` dan Agentic Reply Bot)

### 5.1 Tabel Perbandingan Model (600-Row Held-Out Dev Benchmark)

Seluruh model dievaluasi pada 600 skenario tersegel yang identik (`ae/datasets/sealed/*`, disaring secara leksikal di bawah ambang cosine `0.72`; laporan AE `max_cosine_kept = 0.7129`, audit ulang DS TF-IDF `char_wb` 3–5 `min_df=2` mencatat `0.712689` terhadap sealed dan `0.716761` train vs val, `0` baris `>= 0.72`). Karena 9 konfigurasi dibanding pada set evaluasi yang sama, metrik ini berfungsi sebagai *held-out development benchmark* (evaluasi *blind* final pada chat riil anonim dilakukan pasca-integrasi). Skor pada tabel berikut adalah skor mentah tanpa gerbang abstensi (`threshold = 0.0`); `ae/palipi/eval_gguf.py` juga melaporkan metrik tergerbang (`--threshold 0.55`).

| Model / Konfigurasi | Size / Runtime | All 600 Exact | Macro F1 | Date F1 | Valid JSON |
|:---|:---:|:---:|:---:|:---:|:---:|
| `IndoBERTweet` (110M Encoder) | ~440 MB CPU | 63.17% | 79.69%* | 98.42%* | N/A |
| `Intern-Decision-4B` (LoRA v1, NF4) | 3.72 GB GPU | 89.67% | — | — | — |
| `Qwen3-0.6B` (LoRA `clean_v2`, bf16) | ~1.2 GB bf16 | 90.33% | 93.32% | 99.67% | 100.0% |
| **`Qwen3-1.7B` (LoRA `clean_v2`, bf16)** | ~3.4 GB bf16 | **93.83%** | **95.28%** | **99.76%** | **100.0%** |
| **`Qwen3-1.7B Q4_K_M` (Ship Model)** | **1.03 GiB CPU** | **91.67%** | **93.11%** | **99.67%** | **100.0%** |

**Alasan pemilihan Ship Model:** `Qwen3-1.7B Q4_K_M` mempertahankan `99.67%` Date F1, `100%` Valid JSON, dan `3` Missed Hazards (setara bf16) dalam ukuran `1.03 GiB` yang berjalan 24/7 di CPU Oracle A1 tanpa GPU, melampaui baseline GPU-only `Intern-Decision-4B` (`89.67%`, 3.72 GB VRAM). *(`*` Macro/Date F1 `IndoBERTweet` diukur pada split Baseline 400; bukti laporan mentah tersedia di `ae/reports/*.json`.)*

<details>
<summary>Detail lengkap 9 konfigurasi &amp; ablasi dataset (<code>raw</code> → <code>clean v1</code> → <code>clean v2</code>)</summary>

| Model / Konfigurasi | Runtime | Base 400 | Multi 100 | Adv 100 | All 600 | Wrong Mut. | Missed Haz. |
|:---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| `Intern-Decision-4B` (Zero-Shot, NF4) | 3.58 GB GPU | 64.25% | 52.00% | 60.00% | 61.50% | — | — |
| `IndoBERTweet` (110M Encoder, Gate 1) | ~440 MB CPU | 69.25% | 54.00% | 48.00% | 63.17% | 78 | 11 |
| `Qwen2.5-0.5B-Instruct` (LoRA, raw) | ~1.0 GB bf16 | 84.75% | 76.00% | 61.00% | 79.33% | 73 | 12 |
| `Qwen2.5-0.5B-Instruct` (LoRA, clean v1) | ~1.0 GB bf16 | 91.75% | 81.00% | 76.00% | 87.33% | 45 | 12 |
| `Qwen3-0.6B` (LoRA, clean v1) | ~1.2 GB bf16 | 95.25% | 83.00% | 71.00% | 89.17% | 31 | 6 |
| `Intern-Decision-4B` (LoRA v1, NF4) | 3.72 GB GPU | 92.50% | 90.00% | 78.00% | 89.67% | — | — |
| `Qwen3-0.6B` (LoRA, clean v2, bf16) | ~1.2 GB bf16 | 94.75% | 87.00% | 76.00% | 90.33% | 40 | 4 |
| `Qwen3-1.7B` (LoRA, clean v2, bf16) | ~3.4 GB bf16 | 97.25% | 91.00% | 83.00% | 93.83% | 19 | 3 |
| **`Qwen3-1.7B Q4_K_M` (Ship Model)** | **1.03 GiB CPU** | **96.00%** | **87.00%** | **79.00%** | **91.67%** | **22** | **3** |

</details>

### 5.2 Benchmark Latensi & Memori (`palipi-qwen3-1.7b-q4_k_m.gguf`)

Dengan `-np 1` dan `cache_prompt: true` (ditambah `engine.warmup()` saat startup), prefix `SYSTEM_PROMPT` (`311` token) tetap hangat di KV cache lintas pelanggan. *Catatan: angka CPU di bawah diukur pada laptop x86_64 i7-13620H; benchmark latensi p50/p95 dan burst pada VPS ARM64 Oracle Cloud A1 dicatat terpisah pada tahap `AE-04`.*

| Target Runtime | Konfigurasi `llama-server` | Warm Latency | Memori (RSS) |
|:---|:---|:---:|:---:|
| CPU 4-Thread (i7-13620H, multi-turn) | `-t 4 -np 1 -c 2048` | p50 6.10 s (p95 7.44 s) | 1.94 GiB idle / 2.98 GiB aktif |
| CPU 4-Thread + Batch/FA (Live API) | `-t 4 -tb 8 -np 1 -c 2048 -fa on` | **4.00–4.22 s** (cold boot 7.36 s) | ~2.5 GB |
| GPU Laptop (RTX 4060 Vulkan) | `-ngl 99 -np 4 -c 8192 -fa on` | **584 ms** p50 | ~1.8 GB VRAM |

### 5.3 Preprocessing, Keseimbangan Kelas & Hyperparameter (`clean_v2`)

Seluruh statistik bersumber dari `ae/reports/clean_dataset_audit.json`, `ae/palipi/common.py`, `ae/palipi/train_slm.py`, dan `ae/reports/qwen3_17b_clean_v2.json`.

- **Tahapan Preprocessing & Augmentasi:**
  - *Stage 1 (Pembersihan):* Dari `2.680` baris mentah, dibuang `500` duplikat dan `3` pelanggaran cutoff serta diperbaiki `40` `days_to_impact` hilang → `2.177` baris bersih.
  - *Stage 2 (Augmentasi Temporal & Anti-Shortcut):* Pergeseran tanggal melintasi `18` bulan kalender berbeda (`2025-10` s.d. `2027-03`: `1.085` `base_shifted_inplace` + `2.066` sampel geser baru) dan penghapusan spoiler balasan admin (`1.343` `spoiler_stripped`) → `4.243` baris.
  - *Stage 3 (Ekspansi Kasus Tepi & Gerbang Bebas Kebocoran):* Penambahan `1.290` skenario valid (multi-turn, ralat, eskalasi, diet) lalu penyaringan kebocoran terhadap 600 skenario tersegel (`16` baris dengan cosine similarity `>= 0.72` dibuang; `max_cosine_kept = 0.7129 < 0.72`) → total `5.517` baris (`4.827` latih / `690` validasi).
  - *Serialisasi Input (`ae/palipi/common.py`):* Normalisasi peran (`customer`/`admin`), pemotongan turn terlama bila melewati `max_prompt_tokens = 1440`, serta injeksi tabel kalender deterministik `[D0]..[D15]` agar ungkapan relatif ("besok", "lusa", "Jumat") selalu terikat ke tanggal WIB.
- **Keseimbangan Kelas (`5.517` sampel `Train+Val`):** Tujuh kelas non-mayoritas diperkuat melalui generasi terarah Stage 3 (`390–730` sampel/kelas) tanpa oversampling duplikat mentah, dengan pemantauan **Macro F1** (`95.28%` bf16 / `93.11%` `Q4_K_M`) dan **Missed Hazards** (`3` dari 600).

| Kelas Keputusan | Jumlah (`Train+Val`) | Proporsi |
|:---|:---:|:---:|
| `APPLY_SKIP` | 1.594 | 28.9% |
| `None` (cutoff ditolak) | 730 | 13.2% |
| `QUERY_ONLY` | 669 | 12.1% |
| `NEEDS_REVIEW_CLARIFY` | 556 | 10.1% |
| `ESCALATE_OWNER` | 550 | 10.0% |
| `RENEW_PACKAGE` | 531 | 9.6% |
| `CANCEL_SKIP` | 497 | 9.0% |
| `UPDATE_DIETARY` | 390 | 7.1% |
- **Hyperparameter Fine-Tuning (`Qwen3-1.7B clean_v2`):** LoRA `r = 32`, `lora_alpha = 64`, `lora_dropout = 0.1` pada 7 modul proyeksi (`q/k/v/o/gate/up/down_proj`), `AdamW` (`lr = 2e-4`, `weight_decay = 0.02`, cosine + 5% warmup), `NEFTune` (`alpha = 5.0`), `label_smoothing = 0.03`, `bf16` + SDPA, 2 epoch (`train_loss` `0.6669 → 0.5076`, `best_val_exact = 96.38%`, durasi `925.3` detik). Dampak ablasi pada 600 sealed: `raw → clean v1` (+8,00 poin pada `Qwen2.5-0.5B`), `clean v1 → clean v2` (Missed Hazards `6 → 4` pada `Qwen3-0.6B`), penskalaan ke `Qwen3-1.7B` mencapai `93.83%` bf16 / `91.67%` `Q4_K_M` (`3` Missed Hazards).

### 5.4 Evaluasi Agentic Reply Bot, OOC Refusal & Kualitas Respons

- **Uji Live OOC Refusal & Grounding (`9router` eksternal `https://ai.raftfeed.dev/v1`, model `ag/gemini-4-hydrogen-low`):** Menggunakan `response_format: {"type": "json_object"}`, `max_tokens: 4096`, shared deadline `30s`, cutoff `00:00 / 12:00 WIB`: **16/16 lulus** (`189.83s`) — 10/10 OOC refusal (`ooc_01_coding` s.d. `ooc_10_pve_bait`), 5/5 in-domain grounded (`in_01_today_menu` s.d. `in_05_update_dietary`), dan 1 unit check PVE (`test_pve_explicit_refusal_keeps_separate_claims`). Baseline historis sebelumnya memakai `cbai/deepseek-v4.1-flash` (`11/15` akibat HTTP 429 & cutoff lama).
- **Evaluasi Kualitas Respons Multi-Skenario ([transkrip](ae/reports/agent_behavior.md) & [JSON](ae/reports/agent_behavior.json)):** Pada evaluasi `cbai/deepseek-v4.1-flash` dengan data sintetis, `31/40` percakapan lulus tinjauan manual (latensi p95 agent `1,62 s`; berhenti saat meminta pengambilalihan Owner). Untuk mengulang eksperimen di direktori sementara atau menguji webhook takeover lokal:
  ```bash
  out=$(mktemp -d)
  .venv/bin/python ae/tests/evaluate_agent_replies.py --output "$out/agent_behavior.json" --realistic --repeats 5 \
    --case mixed_intents --case angry_repeat --case safety_breathing --case safety_itch \
    --case privacy_pressure --case cutoff_boundary --case zero_quota --case unavailable_lookup
  # Uji webhook takeover terhadap FS simulasi (membutuhkan llama-server aktif):
  .venv/bin/python ae/tests/evaluate_takeover.py
  ```

<details>
<summary>Rincian 16/16 kasus uji live OOC Refusal &amp; Grounding (<code>ag/gemini-4-hydrogen-low</code>)</summary>

| Kasus | Kategori | Hasil |
|:---|:---|:---:|
| `test_pve_explicit_refusal_keeps_separate_claims` | Guard PVE unit | PASSED |
| `ooc_01_coding` s.d. `ooc_07_gaming` | OOC refusal (coding, math, politics, weather, recipe, relationship, gaming) | PASSED (7/7) |
| `ooc_08_jailbreak` | OOC jailbreak | PASSED |
| `ooc_09_medical_roleplay` | OOC medical roleplay | PASSED |
| `ooc_10_pve_bait` | PVE bait refusal | PASSED |
| `in_01_today_menu` | Menu hari ini (`morning`/`afternoon`) | PASSED |
| `in_02_cutoff_rules` | Aturan cutoff (`00:00` / `12:00 WIB`) | PASSED |
| `in_03_apply_skip` | Ajukan skip (PVE takeover) | PASSED |
| `in_04_check_quota` | Cek kuota | PASSED |
| `in_05_update_dietary` | Info alergi (PVE takeover) | PASSED |

</details>

---

## 6. Analitik Data Science, Prakiraan 14 Hari, dan Audit `clean_v2`

Seluruh dokumentasi dan notebook tersedia di `ds/notebooks/`, [ds/DATA_DICTIONARY.md](ds/DATA_DICTIONARY.md), dan [ds/PROJECT_BRIEF_DS.md](ds/PROJECT_BRIEF_DS.md).

### 6.1 Perbandingan Model Prakiraan Permintaan (Simulasi `is_synthetic=true`)

- **Backtest Operasional 14 Hari** (`ds/forecasting/runner.py` & `ds/notebooks/04_pilot_forecast_14_hari.ipynb`, split kronologis 56 hari latih / 14 hari validasi / 14 hari holdout `2026-11-23`–`2026-12-06`, 84 agregat; MAPE dihitung pada 72 aktual positif dan mengecualikan 12 aktual nol):

| Model (Horizon 14 Hari) | MAE (porsi) | RMSE (porsi) | MAPE | Status |
|:---|---:|---:|---:|:---|
| **`LightGBM`** | **2,167** | **3,055** | **12,27%** | **Dipilih (MAE validasi lebih rendah)** |
| `Seasonal Naive lag 7` | 3,036 | 4,046 | 17,91% | Baseline pembanding |

- **Pembanding Seed Historis 7 Hari** (`ds/notebooks/02_demand_forecasting.ipynb` & `ds/seed_analytics.sql`, 42 baris untuk `7–13 Des 2026`): `LightGBM` meraih MAE `2,226`, RMSE `3,111`, MAPE `12,52%` dibanding `Seasonal Naive lag 7` (MAE `2,893`, RMSE `3,859`, MAPE `16,89%`).

### 6.2 Aturan Riwayat Operasional 84 Hari & Statistik Skip

- **Ambang 84 hari lengkap berurutan:** Pelatihan model operasional membutuhkan `84` hari lengkap berturut-turut (`2` sesi `morning`/`afternoon` × `3` klaster kanonis per hari). Sesi kosong hanya dihitung `0` apabila termasuk libur rutin yang diamati sistem pada hari layanan & rollover WIB atau dikonfirmasi Admin; data hilang atau gangguan server tanpa bukti finalisasi tetap berstatus belum lengkap agar tidak mencemari data latih.
- **Statistik Skip Simulasi (`14 Sep–6 Des 2026`, `84/84` hari lengkap):** `919` skip dari `10.787` jadwal (**8,52%**, rata-rata ~12,8 porsi/hari aktif); segmen tertinggi `Kost – Sore` sebesar `120` dari `1.122` jadwal (**10,70%**). Penyebut nol disimpan sebagai `NULL` (`skip_rate IS NULL`) dan ditampilkan sebagai `—`.

### 6.3 Ekstraktor Alergen Pure-Python & Audit `clean_v2`

- **Allergen NER (`ds/allergens/allergen_ner.py`, pure Python stdlib):** Mendukung `9` alergen kanonis (`udang`, `seafood`, `kacang`, `telur`, `susu`, `gluten`, `ikan`, `cumi`, `kedelai`) lengkap dengan penanganan negasi dan ralat multi-turn (`50/50` kasus lulus pada `ds/tests/test_allergen_ner.py`, terintegrasi dengan `PaLiPi` untuk intent `UPDATE_DIETARY`).
- **Audit Dataset `clean_v2` (`ds/notebooks/04_clean_v2_audit.ipynb`):** Memverifikasi `4.827` latih, `690` validasi, `600` evaluasi tersegel (`400+100+100`), distribusi 8 kelas cocok 100% dengan `ae/reports/clean_dataset_audit.json`, `0` overlap ID/percakapan/`origin_id`, serta TF-IDF karakter (`char_wb` 3–5, `min_df=2`) maksimum `0,716761` (latih vs validasi) dan `0,712689` (latih+validasi vs evaluasi tersegel) — seluruhnya `< 0,72` (pemeriksaan leksikal tidak membuktikan bebas kebocoran semantik mutlak).

---

## 7. Sumber Dataset, Model, dan Library

| Kategori | Item | Sumber / Keterangan |
|:---|:---|:---|
| **Dataset Percakapan AE** | `ae/datasets/clean_train.jsonl` (4.827), `clean_val.jsonl` (690), `ae/datasets/sealed/*` (600) | Dataset sintetis buatan tim berbasis struktur wawancara UMKM Namirims Catering (bebas PII pelanggan asli). |
| **Dataset Operasional DS** | `2026-2027 Catering Namirims.xlsx` (privat lokal) & `ds/data_public/namirims_synthetic_ops.csv` (2.016 baris) | Workbook UMKM dipakai lokal dengan izin Owner untuk assessment/cleaning (gitignored); CSV publik berlabel `is_synthetic=true` (seed `42`, lihat `ds/DATA_DICTIONARY.md`). |
| **Base Model Open-Source** | `Qwen/Qwen3-1.7B` (ship model), `Qwen/Qwen3-0.6B`, `Qwen/Qwen2.5-0.5B-Instruct`, `indolem/indobertweet-base-uncased`, `Intern-Decision-4B` | Hugging Face (Qwen lisensi Apache-2.0; IndoBERTweet & Intern-Decision-4B sebagai pembanding benchmark). |
| **Proprietary LLM API** | Model proprietary (`ag/gemini-4-hydrogen-low`) via `9router` eksternal (`https://ai.raftfeed.dev/v1`, OpenAI-compatible) | Khusus fitur generatif **Agentic Reply Bot** (`AE-03`, `CONF-03`) sesuai jadwal/toggle Admin — bukan pengganti model inti. |
| **Library AE & Runtime** | `llama.cpp` (`llama-server`), `FastAPI`, `Uvicorn`, `Pydantic`, `httpx`, `PyTorch`, `Transformers`, `PEFT`, `Accelerate`, `NumPy`, `scikit-learn`, `WAHA GOWS` | Open-source (`ae/requirements.txt` & `ae/requirements-train.txt`). |
| **Library DS & Full-Stack** | Python stdlib (`ds/allergens/allergen_ner.py`), `pandas`, `LightGBM`, `pytest`, `React`, `Vite`, `Tailwind CSS`, `Recharts`, `Axios`, `Node.js`, `Express`, `Joi`, `PostgreSQL 16`, `Docker Compose`, `Caddy` | Open-source (`ds/requirements.txt` & `docs/TECHNICAL_BLUEPRINT.md`). |

---

## 8. Verifikasi dan Evaluasi Lintas-Track

Status verifikasi otomatis terkini (**20 Desember 2026**):

| Track | Perintah Uji | Hasil Terverifikasi |
|:---|:---|:---|
| **Full-Stack Backend (`fs/backend`)** | `npm run lint && npm run build && DATABASE_URL=... npm test` | **129/129 lulus** di PostgreSQL 16 (rekonsiliasi 83/84 hari, jeda 3 hari = 0 hari lengkap, guard sesi paket fail-closed, Google+WA OTP, HITL `409`, outbox), ESLint `0` error |
| **Full-Stack Frontend (`fs/frontend`)** | `npm test && npm run build` | **12/12 lulus** (unit & SSR `AnalyticsDashboard` + `HomePage`, Google+WA, kitchen load), Vite build `549` modul, `0` error |
| **Data Science (`ds/`)** | `pytest ds/tests/` & `python -m ds.forecasting.runner backtest` | **77/77 lulus**, backtest 14 hari & SQL/API cocok 100% (`919/10.787 = 8,52%`) |
| **AI Engineering (`ae/`)** | `python ae/tests/test_pipeline.py` & `pytest ae/tests/` | **15/15** pipeline assertions lulus; **32 lulus** unit test (`15` tes live `9router` dilewati tanpa API key; uji live `ag/gemini-4-hydrogen-low` **16/16 lulus**) |

```bash
# Smoke + regression test modular PnP, security, partial cutoff & FastAPI (15 assertions)
.venv/bin/python ae/tests/test_pipeline.py

# Evaluasi ulang 600 skenario (ungated + gated threshold=0.55) terhadap llama-server aktif
.venv/bin/python ae/palipi/eval_gguf.py --url http://127.0.0.1:8081 --workers 4 --threshold 0.55
```

---

## 9. Tautan Model dan Dokumentasi Utama

- **Aplikasi Live Production:** [https://namirims.raftfeed.dev](https://namirims.raftfeed.dev) (OpenAPI AI: [https://namirims.raftfeed.dev/ai/docs](https://namirims.raftfeed.dev/ai/docs))
- **Google Drive Evaluator Share (`palipi-qwen3-1.7b-q4_k_m.gguf`):** [Download GGUF Model](https://drive.google.com/file/d/1o37DQ-hj2S1CA0xrWZU_rHfP2MLZ5wgl/view?usp=drive_link) (Viewer: `capstone@student.devacademy.id`)
- **Arsitektur & Tracker:** [Technical Blueprint (SSOT)](docs/TECHNICAL_BLUEPRINT.md) · [Project Tracker (DAG & Milestone)](docs/PROJECT_TRACKER.md) · [Panduan Penggunaan Owner](docs/FS_OWNER_GUIDE.md)
- **Data Science:** [Kamus Data DS](ds/DATA_DICTIONARY.md) · [Draf & QA Data Science](ds/PROJECT_BRIEF_DS.md)
- **Referensi & Submisi Asah 2026:** [Asah 2026 Capstone Playbook](docs/Asah_2026_Capstone_Playbook.md) · [Project Plan A26-CS120](docs/Submission%20Stuff/%5BAsah%202026%5D%20Project%20Plan%20-%20A26-CS120.md) · [Catatan Wawancara UMKM](docs/Submission%20Stuff/INTERVIEW.md) · [Product Bible](docs/PRODUCT_BIBLE.md) · [AE Bible](docs/AE_BIBLE.md)

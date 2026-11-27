# Namirims Catering, Asah 2026 Capstone (`A26-CS120`)

![Asah 2026 Playbook](https://img.shields.io/badge/Asah%202026-Playbook%20Compliant-10B981?style=flat-square&labelColor=0F172A) ![Ship Model](https://img.shields.io/badge/Model-Qwen3--1.7B%20Q4__K__M%20(1.03%20GiB)-615CED?style=flat-square&labelColor=0F172A&logo=qwen&logoColor=white) ![Sealed 600 Accuracy](https://img.shields.io/badge/Sealed%20600-93.83%25%20bf16%20%7C%2091.67%25%20Q4__K__M-059669?style=flat-square&labelColor=0F172A) ![Runtime](https://img.shields.io/badge/Runtime-Oracle%20A1%20Docker%20Compose-2563EB?style=flat-square&labelColor=0F172A&logo=docker&logoColor=white)

> **Submission Share Recipient**: `capstone@student.devacademy.id` (Asah Lead Academic Evaluator & Industry Auditor)

---

## Ringkasan Proyek
Monorepo produksi lintas jalur (**Full-Stack**, **AI Engineering**, **Data Science**) untuk **Namirims Catering** (operasional katering mahasiswa klaster kos & asrama IPB Dramaga Bogor).

- **Mobile-First Web App (`fs/`)**: Portal Mahasiswa (daftar via WA OTP, pilih paket, skip/batal skip dengan cutoff WIB, pantangan/alergi) + Admin Dashboard (Kitchen Manifest realtime SSE, approval langganan, antrean HITL, pairing WhatsApp, analitik DS). 100% beroperasi manual meski modul AI mati.
- **Hybrid AI & WhatsApp Gateway (`ae/`)**:
  - **PaLiPi (Passive Listening Pipeline)**: SLM lokal `Qwen3-1.7B Q4_K_M` (`llama-server` CPU 24/7) mengubah chat multi-turn WA menjadi draf keputusan terstruktur (`APPLY_SKIP`, `CANCEL_SKIP`, `UPDATE_DIETARY`, `RENEW_PACKAGE`, `ESCALATE_OWNER`, `NEEDS_REVIEW_CLARIFY`, `QUERY_ONLY`) dengan cutoff deterministik (`08:30 WIB` makan siang, `15:00 WIB` makan malam).
  - **Day Mode (`08:00–21:00 WIB`)**: *Passive autofill* — staging draf HITL tanpa auto-reply agar Admin selalu pegang kendali.
  - **Night Mode (`21:00–08:00 WIB`)**: *Two-Step Agentic Bot* — PaLiPi mengekstrak draf, lalu LLM proprietary via `9router` membalas sopan dalam Bahasa Indonesia (tanpa mengklaim approval, menolak topik di luar konteks).
- **Data Science & Forecasting (`ds/`)**: Assessment data mentah UMKM, dataset operasional sintetis berlabel, peramalan permintaan 7 hari ke depan + analitik skip, serta modul pure-Python `ds/allergen_ner.py`.

---

## Struktur Monorepo (Ownership-First)

```text
Namirims-Catering/
├── README.md                       # Dokumen utama & bukti rubrik Asah 2026
├── AGENTS.md                       # Guardrails coding agent lintas track (+ CLAUDE.md -> @AGENTS.md)
├── .env.example                    # Template seluruh variabel Contract 6 (tanpa secret)
├── .gitignore                      # Abaikan .env, **/models/, *.gguf, node_modules/, *.xlsx
├── .dockerignore                   # Kecualikan **/models/, .venv/, node_modules/ dari build Docker
├── .github/CODEOWNERS              # Kepemilikan 1-to-1 per track (/fs/, /ae/, /ds/, /infra/)
│
├── fs/                             # [FS] Full-Stack (100% milik tim FS)
│   ├── frontend/                   # React + Vite + Tailwind + Shadcn + Recharts (mobile-first 375px)
│   └── backend/                    # Node.js 20 + Express (/api/v1/*) — satu-satunya penulis PostgreSQL
│
├── ae/                             # [AE] AI Engineering (100% milik tim AE)
│   ├── requirements.txt            # Dependensi produksi serving (httpx, fastapi, uvicorn, pydantic)
│   ├── requirements-train.txt      # Dependensi riset/fine-tuning & evaluasi
│   ├── app/                        # FastAPI ae-api (WAHA GOWS webhook, 2.5s Living Buffer, Night Bot)
│   ├── palipi/                     # Paket inti PaLiPiEngine, adapter FastAPI, training & evaluasi
│   │   ├── __init__.py             # Ekspor PaLiPiEngine
│   │   ├── common.py               # Skema, kalender [D0]..[D15], cutoff WIB & subsumpsi
│   │   ├── pipeline.py             # Core PnP PaLiPiEngine (stdlib + httpx)
│   │   ├── serve_api.py            # Adapter FastAPI (/health, /v1/decision, /v1/predict-intent)
│   │   ├── train_slm.py            # Script fine-tuning LoRA & evaluasi 600 sealed
│   │   ├── train_slm_colab.ipynb   # Notebook Colab A100
│   │   └── eval_gguf.py            # Evaluator GGUF 600 sealed via llama-server
│   ├── datasets/                   # clean_train (4.827), clean_val (690), sealed/ (600, immutable)
│   ├── reports/                    # Laporan JSON terverifikasi 600-row (bukti rubrik)
│   ├── models/                     # GITIGNORED — palipi-qwen3-1.7b-q4_k_m.gguf (1.03 GiB, via GDrive)
│   └── tests/                      # test_pipeline.py (+ test_ooc_refusal.py)
│
├── ds/                             # [DS] Data Science (allergen_ner.py, notebooks, data sintetis, seed SQL)
├── infra/                          # [OPS] Caddyfile, Dockerfile.caddy, backup_pg.sh
└── docs/                           # SSOT Arsitektur, Tracker, Bibles, Playbook & arsip submisi
```

---

## Menjalankan Modul AE (`PaLiPi`) Secara Lokal

### 1. Jalankan `llama-server` (CPU 24/7 — mis. Oracle Cloud Ampere A1 4 OCPU / 24 GB RAM)
```bash
llama-server \
  -m ae/models/palipi-qwen3-1.7b-q4_k_m.gguf \
  --host 127.0.0.1 --port 8081 \
  -t 4 -tb 4 -c 2048 -np 1 -fa on --no-webui
```

### 2. Pemakaian Langsung di Python (`PYTHONPATH=ae`)
```python
from palipi import PaLiPiEngine

engine = PaLiPiEngine(llama_url="http://127.0.0.1:8081", confidence_threshold=0.55)
await engine.warmup()  # isi KV cache system prompt 1x saat boot

decision = await engine.decide(
    clock="2026-11-28 07:45:00",
    turns=[{"role": "customer", "text": "min hari ini aku skip lunch dulu ya, ada kelas"}],
)
```

### 3. Jalankan Adapter HTTP FastAPI (`ae/palipi/serve_api.py`)
```bash
PYTHONPATH=ae \
LLAMA_SERVER_URL=http://127.0.0.1:8081 \
PALIPI_CONFIDENCE_THRESHOLD=0.55 \
uvicorn palipi.serve_api:app --host 0.0.0.0 --port 8000
```

Endpoint: `GET /health`, `POST /v1/decision`, `POST /v1/predict-intent`.

---

## Tabel Perbandingan Model (600-Row Held-Out Dev Benchmark)

Seluruh model dievaluasi pada 600 skenario tersegel yang identik (`ae/datasets/sealed/*`, bebas kebocoran `max_cosine_kept = 0.7129 < 0.72`). Karena 9 konfigurasi dibanding pada set evaluasi yang sama, metrik ini berfungsi sebagai *held-out development benchmark* (evaluasi *blind* final pada chat riil anonim dilakukan pasca-integrasi). Metrik tabel di bawah adalah skor mentah tanpa gerbang abstensi (`threshold = 0.0`); `ae/palipi/eval_gguf.py` juga melaporkan metrik tergerbang (`--threshold 0.55`).

| Model / Konfigurasi | Size / Runtime | All 600 Exact | Macro F1 | Date F1 | Valid JSON |
|:---|:---:|:---:|:---:|:---:|:---:|
| `IndoBERTweet` (110M Encoder) | ~440 MB CPU | 63.17% | 79.69%* | 98.42%* | N/A |
| `Intern-Decision-4B` (LoRA v1, NF4) | 3.72 GB GPU | 89.67% | — | — | — |
| `Qwen3-0.6B` (LoRA `clean_v2`, bf16) | ~1.2 GB bf16 | 90.33% | 93.32% | 99.67% | 100.0% |
| **`Qwen3-1.7B` (LoRA `clean_v2`, bf16)** | ~3.4 GB bf16 | **93.83%** | **95.28%** | **99.76%** | **100.0%** |
| **`Qwen3-1.7B Q4_K_M` (Ship Model)** | **1.03 GiB CPU** | **91.67%** | **93.11%** | **99.67%** | **100.0%** |

**Alasan pemilihan Ship Model:** `Qwen3-1.7B Q4_K_M` mempertahankan `99.67%` Date F1, `100%` Valid JSON, dan `3` Missed Hazards (setara bf16) dalam ukuran `1.03 GiB` yang berjalan 24/7 di CPU Oracle A1 tanpa GPU, melampaui baseline GPU-only `Intern-Decision-4B` (`89.67%`, 3.72 GB VRAM). *(`*` Macro/Date F1 `IndoBERTweet` diukur pada split Baseline 400; bukti laporan mentah ada di `ae/reports/*.json`.)*

<details>
<summary>Detail lengkap 9 konfigurasi & ablasi dataset (<code>raw</code> -> <code>clean v1</code> -> <code>clean v2</code>)</summary>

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

### Benchmark Latensi & Memori (`palipi-qwen3-1.7b-q4_k_m.gguf`)
Dengan `-np 1` dan `cache_prompt: true` (ditambah `engine.warmup()` saat startup), prefix `SYSTEM_PROMPT` (`311` token) tetap hangat di KV cache lintas pelanggan. *Catatan: angka CPU di bawah diukur pada laptop x86_64 i7-13620H; target VPS ARM64 Oracle Cloud A1 dan antrean burst menjelang cutoff 08:30/15:00 wajib dibenchmark pada tahap `AE-04` sebelum go-live.*

| Target Runtime | Konfigurasi `llama-server` | Warm Latency | Memori (RSS) |
|:---|:---|:---:|:---:|
| CPU 4-Thread (i7-13620H, multi-turn) | `-t 4 -np 1 -c 2048` | p50 6.10 s (p95 7.44 s) | 1.94 GiB idle / 2.98 GiB aktif |
| CPU 4-Thread + Batch/FA (Live API) | `-t 4 -tb 8 -np 1 -c 2048 -fa on` | **4.00–4.22 s** (cold boot 7.36 s) | ~2.5 GB |
| GPU Laptop (RTX 4060 Vulkan) | `-ngl 99 -np 4 -c 8192 -fa on` | **584 ms** p50 | ~1.8 GB VRAM |

---

## Verifikasi & Evaluasi

```bash
# 1. Smoke + regression test modular PnP, security, partial cutoff & FastAPI (13 assertions)
.venv/bin/python ae/tests/test_pipeline.py

# 2. Evaluasi ulang 600 skenario (ungated + gated threshold=0.55) terhadap llama-server aktif
.venv/bin/python ae/palipi/eval_gguf.py --url http://127.0.0.1:8081 --workers 4 --threshold 0.55
```

---

## Tautan Model & Dokumentasi Utama
- **Google Drive Evaluator Share (`palipi-qwen3-1.7b-q4_k_m.gguf`)**: `[will add later]` (Viewer: `capstone@student.devacademy.id`)
- [Technical Blueprint (SSOT Arsitektur & Kontrak)](docs/TECHNICAL_BLUEPRINT.md)
- [Project Tracker (Checklist Fitur, DAG & Milestone)](docs/PROJECT_TRACKER.md)
- [Product Bible](docs/PRODUCT_BIBLE.md)
- [AE Bible](docs/AE_BIBLE.md)
- [Asah 2026 Capstone Playbook](docs/Asah_2026_Capstone_Playbook.md)
- [Project Plan A26-CS120](docs/Submission%20Stuff/%5BAsah%202026%5D%20Project%20Plan%20-%20A26-CS120.md)
- [Catatan Wawancara UMKM](docs/Submission%20Stuff/INTERVIEW.md)

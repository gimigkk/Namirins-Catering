# Namirims AI — PaLiPi Research Repository

![Asah 2026 Playbook](https://img.shields.io/badge/Asah%202026-Playbook%20Compliant-10B981?style=flat-square&labelColor=0F172A) ![Ship Model](https://img.shields.io/badge/Model-Qwen3--1.7B%20Q4__K__M%20(1.03%20GiB)-615CED?style=flat-square&labelColor=0F172A&logo=qwen&logoColor=white) ![Sealed 600 Accuracy](https://img.shields.io/badge/Sealed%20600-93.83%25%20bf16%20%7C%2091.67%25%20Q4__K__M-059669?style=flat-square&labelColor=0F172A) ![Runtime](https://img.shields.io/badge/Runtime-CPU%20llama.cpp%20%2B%20PnP-2563EB?style=flat-square&labelColor=0F172A&logo=python&logoColor=white)

> **Submission Share Recipient**: `capstone@student.devacademy.id` (Asah Lead Academic Evaluator & Industry Auditor)

---

## Ringkasan Proyek
Repositori riset, kalibrasi dataset, fine-tuning, dan evaluasi **PaLiPi (Passive Listening Pipeline)** untuk operasional WhatsApp katering mahasiswa **Namirims Catering** (klaster kos & asrama IPB Dramaga Bogor).

Pipeline mengubah percakapan WhatsApp multi-turn menjadi keputusan operasional terstruktur tanpa regex ekstraksi:
- `APPLY_SKIP` / `CANCEL_SKIP` multi-hari (`[D0]..[D15]`) dengan cutoff deterministik (`08:30 WIB` makan siang, `15:00 WIB` makan malam)
- `UPDATE_DIETARY` (pantangan/alergi -> tinjauan HITL; ekstraksi taksonomi alergen NER menjadi cakupan jalur DS per `docs/AE_BIBLE.md` Bagian 0), `RENEW_PACKAGE` (perpanjangan paket)
- `ESCALATE_OWNER` (preemptive hazard/komplain kritis — tidak pernah di-abstain)
- `NEEDS_REVIEW_CLARIFY` (ambiguitas + gerbang abstensi HITL ber-confidence rendah) & `QUERY_ONLY` (tanya jawab/basa-basi/retraction)

---

## Struktur Repositori

```text
Capstone/
├── README.md
├── requirements.txt
├── palipi/                         # Paket modular PaLiPi
│   ├── __init__.py                 # Ekspor PaLiPiEngine (PnP)
│   ├── common.py                   # Skema, serializer kalender [D0]..[D15], cutoff & subsumpsi
│   ├── pipeline.py                 # Core PnP PaLiPiEngine (stdlib + httpx, zero FastAPI/PyTorch)
│   ├── serve_api.py                # Adapter HTTP FastAPI opsional (/health, /v1/decision, /v1/predict-intent)
│   ├── test_pipeline.py            # Smoke test PnP + FastAPI
│   ├── train_slm.py                # Script fine-tuning LoRA & evaluasi 600 sealed (riset)
│   ├── train_slm_colab.ipynb       # Notebook Colab A100 (riset)
│   └── eval_gguf.py                # Evaluator GGUF 600 sealed via llama-server (riset)
├── datasets/
│   ├── clean_train.jsonl           # 4.827 baris train v2 (clean, zero-leakage < 0.72 cosine)
│   ├── clean_val.jsonl             # 690 baris validasi v2
│   └── sealed/                     # 600 baris evaluasi tersegel (immutable)
├── models/                         # Artefak model pemenang (gitignored)
│   ├── palipi-qwen3-1.7b-q4_k_m.gguf   # 1.03 GiB ship artifact (CPU/GPU)
│   └── qwen3_17b_clean_v2/             # Adapter LoRA pemenang (bf16, untuk re-kuantisasi)
├── reports/                        # Laporan JSON terverifikasi 600-row (bukti rubrik)
└── docs/                           # Dokumentasi Capstone (Bibles, Playbook, Interview, Project Plan)
```

---

## Migrasi Plug-and-Play (PnP) ke Production Repo

Repositori ini khusus riset. Untuk migrasi ke repository produksi, cukup salin **3 file Python** + **1 file GGUF**:
1. `palipi/__init__.py`, `palipi/common.py`, `palipi/pipeline.py` *(+ `palipi/serve_api.py` jika butuh HTTP microservice terpisah)*
2. `models/palipi-qwen3-1.7b-q4_k_m.gguf` (`1.03 GiB`)
3. Dependensi runtime hanya **`httpx`** (tanpa PyTorch, Transformers, atau NumPy!).

### 1. Jalankan `llama-server` (CPU 24/7 — mis. Oracle Cloud Ampere A1 4 OCPU / 24 GB RAM)
```bash
llama-server \
  -m models/palipi-qwen3-1.7b-q4_k_m.gguf \
  --host 127.0.0.1 --port 8081 \
  -t 4 -tb 4 -c 2048 -np 1 -fa on --no-webui
```

### 2. Pemakaian Langsung di Aplikasi Python (Direct PnP)
```python
from palipi import PaLiPiEngine

engine = PaLiPiEngine(llama_url="http://127.0.0.1:8081", confidence_threshold=0.55)
await engine.warmup()  # isi KV cache system prompt 1x saat boot (zero cold start untuk user)

decision = await engine.decide(
    clock="2026-11-28 07:45:00",
    turns=[{"role": "customer", "text": "min hari ini aku skip lunch dulu ya, ada kelas"}],
)
```

### 3. Atau Jalankan sebagai HTTP Microservice (FastAPI)
```bash
LLAMA_SERVER_URL=http://127.0.0.1:8081 \
PALIPI_CONFIDENCE_THRESHOLD=0.55 \
uvicorn palipi.serve_api:app --host 0.0.0.0 --port 8000
```

Endpoint: `GET /health`, `POST /v1/decision`, `POST /v1/predict-intent`.

---

## Tabel Perbandingan Model (600-Row Held-Out Dev Benchmark)

Seluruh model dievaluasi pada 600 skenario tersegel yang identik (`datasets/sealed/*`, bebas kebocoran `max_cosine_kept = 0.7129 < 0.72`). Karena 9 konfigurasi dibanding pada set evaluasi yang sama, metrik ini berfungsi sebagai *held-out development benchmark* (evaluasi *blind* final pada chat riil anonim dilakukan pasca-integrasi). Metrik tabel di bawah adalah skor mentah tanpa gerbang abstensi (`threshold = 0.0`); `palipi/eval_gguf.py` juga melaporkan metrik tergerbang (`--threshold 0.55`).

| Model / Konfigurasi | Ukuran / Runtime | Baseline 400 Exact | Multipolicy 100 Exact | Adversarial 100 Exact | All 600 Exact | Macro F1 (600) | Date F1 (600) | Wrong Mutations | Missed Hazards | Valid JSON |
|:---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| `Intern-Decision-4B` (Zero-Shot, NF4)* | 3.58 GB VRAM (GPU) | 64.25% | 52.00% | 60.00% | 61.50% | — | — | — | — | — |
| `IndoBERTweet` (110M Encoder, Gate 1) | ~440 MB (CPU/GPU) | 69.25% | 54.00% | 48.00% | 63.17% | 79.69% (Base) | 98.42% (Base) | 78 | 11 | N/A |
| `Qwen2.5-0.5B-Instruct` (LoRA, raw) | ~1.0 GB bf16 | 84.75% | 76.00% | 61.00% | 79.33% | — | — | 73 | 12 | 98.50% |
| `Qwen2.5-0.5B-Instruct` (LoRA, clean v1) | ~1.0 GB bf16 | 91.75% | 81.00% | 76.00% | 87.33% | — | — | 45 | 12 | 98.50% |
| `Qwen3-0.6B` (LoRA, clean v1) | ~1.2 GB bf16 | 95.25% | 83.00% | 71.00% | 89.17% | — | — | 31 | 6 | 98.67% |
| `Intern-Decision-4B` (LoRA v1, NF4)* | 3.72 GB VRAM (GPU) | 92.50% | 90.00% | 78.00% | 89.67% | — | — | — | — | — |
| `Qwen3-0.6B` (LoRA, clean v2, bf16) | ~1.2 GB bf16 | 94.75% | 87.00% | 76.00% | 90.33% | 93.32% | 99.67% | 40 | 4 | 100.0% |
| **`Qwen3-1.7B` (LoRA, clean v2, bf16)** | ~3.4 GB bf16 | **97.25%** | **91.00%** | **83.00%** | **93.83%** | **95.28%** | **99.76%** | **19** | **3** | **100.0%** |
| **`Qwen3-1.7B` `Q4_K_M` GGUF (Ship Model)** | **1.03 GiB (CPU/GPU)** | **96.00%** | **87.00%** | **79.00%** | **91.67%** | **93.11%** | **99.67%** | **22** | **3** | **100.0%** |

\* Baseline historis GPU-only (4-bit NF4, 1.123–1.457 ms pada GPU T4). Bukti laporan mentah tersimpan di `reports/*.json`.

### Benchmark Latensi & Memori (`palipi-qwen3-1.7b-q4_k_m.gguf`)
Dengan `-np 1` dan `cache_prompt: true` (ditambah `engine.warmup()` saat startup), prefix `SYSTEM_PROMPT` (`311` token) tetap hangat di KV cache lintas pelanggan. *Catatan: angka CPU di bawah diukur pada laptop x86_64 i7-13620H; target VPS ARM64 Oracle Cloud A1 dan antrean burst menjelang cutoff 08:30/15:00 belum dibenchmark dan wajib diuji beban sebelum go-live.*

| Target Runtime | Konfigurasi `llama-server` | Warm Latency | Memori (RSS) |
|:---|:---|:---:|:---:|
| CPU 4-Thread (i7-13620H, multi-turn) | `-t 4 -np 1 -c 2048` | p50 6.10 s (p95 7.44 s) | 1.94 GiB idle / 2.98 GiB aktif |
| CPU 4-Thread + Batch/FA (Live API) | `-t 4 -tb 8 -np 1 -c 2048 -fa on` | **4.00–4.22 s** (cold boot 7.36 s) | ~2.5 GB |
| GPU Laptop (RTX 4060 Vulkan) | `-ngl 99 -np 4 -c 8192 -fa on` | **584 ms** p50 | ~1.8 GB VRAM |

---

## Verifikasi & Evaluasi (Riset)

```bash
# 1. Smoke + regression test modular PnP, security, partial cutoff & FastAPI (13 assertions)
.venv/bin/python palipi/test_pipeline.py

# 2. Evaluasi ulang 600 skenario (ungated + gated threshold=0.55) terhadap llama-server aktif
.venv/bin/python palipi/eval_gguf.py --url http://127.0.0.1:8081 --workers 4 --threshold 0.55
```

---

## Tautan Model & Dokumentasi Pendukung
- **Google Drive Evaluator Share (`palipi-qwen3-1.7b-q4_k_m.gguf`)**: *Pending upload — link share resmi (Viewer: `capstone@student.devacademy.id`) akan ditautkan setelah unggahan artefak GGUF final.*
- [AE Bible](docs/AE_BIBLE.md)
- [Product Bible](docs/PRODUCT_BIBLE.md)
- [Asah 2026 Capstone Playbook](docs/Asah_2026_Capstone_Playbook.md)
- [Project Plan A26-CS120](docs/%5BAsah%202026%5D%20Project%20Plan%20-%20A26-CS120.md)
- [Catatan Wawancara UMKM](docs/INTERVIEW.md)

> **HISTORICAL RESEARCH REFERENCE — PRODUCTION CONTRACTS SUPERSEDED BY `docs/TECHNICAL_BLUEPRINT.md`**  
> Dokumentasi riset model PaLiPi v2 (training, dataset `clean_v2`, 9-model benchmark). Skema DB `[TEMP]` (`hitl_queue`), path lama tanpa prefix `ae/`, dan arsitektur layanan telah digantikan oleh **`docs/TECHNICAL_BLUEPRINT.md`**.

# AE_BIBLE.md: AI Engineering & Gen AI Technical Bible
**Namirims AI: Real-Time Passive Listening Multi-Turn Catering Decision Intelligence**  
*Asah 2026 Capstone Project — AI Engineering (AE) & Gen AI Track*

---

## 0. Matriks Kesenjangan Produksi & Pembagian Peran (Production Gaps & Handoff Matrix)

Tabel berikut memetakan status kapabilitas teknis sistem, kesenjangan operasional (*production gaps*), serta mandat peran eksplisit antar-jalur (**AI Engineering / AE**, **Data Science / DS**, dan **Full-Stack / FS**):

| # | Dimensi Kebutuhan | Kesenjangan Produksi Riil (*Production Reality*) | Pemilik Tanggung Jawab (*Owner*) | Rencana Tindak Lanjut Teknis (*Action Item*) |
|---|---|---|---|---|
| **1** | **Jeda Makan Non-Konsekutif (Mahasiswa Komuter / Hybrid)** | Mahasiswa tingkat 4 / komuter PP Jabodetabek membutuhkan jeda non-berurutan (*"skip Senin & Kamis"*). Dataset `clean_v2` (4.827 train / 690 val) sudah melatih multi-offset `[D0]..[D15]` dengan Date F1 99.76% (bf16) / 99.67% (Q4_K_M). | **AI Engineering (AE)** | Opsional: bangun stress-test komuter tambahan pasca-integrasi produksi untuk memantau pola multi-minggu ekstrem (>16 hari). |
| **2** | **Ekstraksi Pantangan Diet (NER)** | Catatan diet tidak terstruktur menyulitkan dapur memfilter bahan alergen umum (udang, kacang, telur, susu, gluten). | **Data Science (DS)** | Bangun modul *Named Entity Recognition (NER)* atau *Food Allergen Slot Filler* berbasis taksonomi baku (`allergens: ["udang", "kacang"]`). |
| **3** | **Prediksi Kebutuhan Porsi Dapur (Demand Forecasting)** | Dapur UMKM membutuhkan estimasi jumlah porsi masak harian 7 hari ke depan untuk belanja bahan baku dan mitigasi food waste. | **Data Science (DS)** | Analisis data historis katering (`2026-2027 Catering Namirims.xlsx`) menggunakan *Time-Series Forecasting* (Prophet / LightGBM) per asrama. |
| **4** | **Kontekstualisasi Kuota Pelanggan (Context Hydration)** | Model tidak membaca sisa kuota pelanggan langsung dari DB sebelum inferensi, berisiko mengusulkan mutasi saat kuota 0 porsi. | **Full-Stack (FS) & AI Engineering (AE)** | Implementasi *Context Hydration (<50ms)* pada backend untuk menyuntikkan sisa kuota riil & status langganan ke validasi HITL sebelum commit. |
| **5** | **Segmentasi Percakapan Lintas Hari (Cross-Day Dialogue)** | Percakapan menggantung dari malam sebelumnya dapat membingungkan resolusi tanggal relatif (*"besok"* vs *"hari ini"*). | **AI Engineering (AE)** | Penegakan *session timeout* (membagi episode jika jeda >12 jam) dan penggunaan timestamp pesan asli pada *decisive turn* (`turn_age`). |

---

## 1. Inti Riset: Arsitektur Passive Listening Pipeline (PaLiPi v2)

### A. Mengapa Passive Listening & CPU-Hostable SLM?
Dalam operasional katering WhatsApp UMKM:
- Chatbot interaktif kaku (*"Ketik 1 untuk skip..."*) mengganggu hubungan personal antara pemilik katering dan mahasiswa.
- Model GPU-only 4B (`Intern-Decision-4B` NF4, 3.72 GB VRAM) tidak ekonomis untuk hosting produksi 24/7.
- **Solusi Riset AE (PaLiPi v2)**:
  1. **Passive Listening Mode**: Pengamat senyap di latar belakang webhook WhatsApp yang membedah episode percakapan multi-turn utuh antara pelanggan dan admin.
  2. **Zero-Regex Compact-JSON SLM (`Qwen3-1.7B` LoRA -> `Q4_K_M` GGUF, `1.03 GiB`)**: Mengekstrak keputusan terstruktur dalam 1 JSON ringkas (`{"a":...,"d":[...],"s":...,"k":...,"u":...,"r":...}`) dengan `100.0%` valid JSON, berjalan murni di CPU via `llama-server` (~2–3 GB RSS, tanpa PyTorch/CUDA saat runtime — cocok untuk VPS ARM64 Oracle Cloud Ampere A1 4 OCPU / 24 GB RAM).
  3. **Modular Plug-and-Play (`palipi/`)**: Core `palipi.PaLiPiEngine` hanya bergantung pada stdlib Python + `httpx` (tanpa coupling FastAPI/PyTorch/NumPy) sehingga dapat di-drop langsung ke repositori produksi.
  4. **Propose-Validate-Execute (PVE) + Confidence Abstention Gate**: PaLiPi tidak pernah memutasi tabel dapur secara langsung. Cutoff 08:30/15:00 WIB ditegakkan secara deterministik di `palipi/common.py`, dan aksi mutasi ber-confidence rendah (`min_token_prob < threshold`) otomatis dialihkan ke `NEEDS_REVIEW_CLARIFY` (sementara `ESCALATE_OWNER` tidak pernah di-abstain).

### B. Diagram Arsitektur AI End-to-End Terpadu (Full AI System Architecture)

```mermaid
flowchart LR
    classDef nodeStyle fill:#FFFFFF,stroke:#2563EB,stroke-width:1.5px,color:#0F172A;
    classDef neuralStyle fill:#EEF2FF,stroke:#4F46E5,stroke-width:2px,color:#1E1B4B;
    classDef hitlStyle fill:#FEF3C7,stroke:#D97706,stroke-width:1.5px,color:#78350F;
    classDef commitStyle fill:#F0FDF4,stroke:#16A34A,stroke-width:2px,color:#14532D;
    classDef dbStyle fill:#F1F5F9,stroke:#475569,stroke-width:1.5px,stroke-dasharray: 3 3,color:#0F172A;

    subgraph SG1 ["<b>1. Ingress &amp; Mutable Living Buffer</b>"]
        WA([Inbound WhatsApp]):::nodeStyle --> Dedup["Ingress Gateway<br/>(wamid Dedup)"]:::nodeStyle
        Dedup -.->|"Check UNIQUE(wamid)"| DB_Dedup[("DB: inbound_events<br/>[TEMP - FS CONTRACT]")]:::dbStyle
        Dedup --> IngestBuf["Living Buffer Engine"]:::nodeStyle
        IngestBuf <-->|"Append / Read"| DB_Buf[("DB: chat_threads<br/>[TEMP - FS CONTRACT]")]:::dbStyle
        IngestBuf --> MidInfer{"In-Flight<br/>Inferring?"}:::nodeStyle
        MidInfer -->|Yes| AbortSig["AbortController<br/>(Cancel &amp; Bump Epoch)"]:::nodeStyle
        MidInfer -->|No| Debounce["2.5s Trailing-Edge<br/>Debounce Window"]:::nodeStyle
        AbortSig --> Debounce
    end

    subgraph SG2 ["<b>2. Mode Router (Schedule + Override)</b>"]
        Debounce --> ModeSwitch{"Conversation<br/>Mode?"}:::nodeStyle
        ModeSwitch -.->|"Read setting"| DB_Config[("DB: system_settings<br/>[TEMP - FS CONTRACT]")]:::dbStyle
        ModeSwitch -->|"PASSIVE (Manual)"| PassiveObs["Passive Copilot<br/>(Package Buffered Episode)"]:::nodeStyle
        ModeSwitch -->|"AGENTIC (Scheduled / Override)"| AgentTwoStep["2-Step Agentic Reply Bot<br/>(Hydrate, Reply, Append)"]:::nodeStyle
    end

    subgraph SG3 ["<b>3. PaLiPi Neural Engine (palipi/)</b>"]
        PassiveObs --> Ground["Temporal Grounding<br/>(16-Day Calendar [D0]..[D15])"]:::neuralStyle
        AgentTwoStep --> Ground
        Ground --> SLM["Qwen3-1.7B LoRA (Q4_K_M GGUF)<br/>via llama-server (KV Prefix Cache)<br/>Compact JSON: {a, d, s, k, u, r}"]:::neuralStyle
        SLM --> Subsume["Deterministic Resolver (common.py)<br/>Tier 1: Hazard Preemption<br/>Tier 2: Cutoff 08:30/15:00 + Subsumption"]:::neuralStyle
        Subsume --> Gate["Confidence Abstention Gate (pipeline.py)<br/>min_token_prob &lt; threshold -&gt; CLARIFY"]:::neuralStyle
    end

    subgraph SG4 ["<b>4. HITL Queue &amp; Buffer Drain</b>"]
        Gate --> StagedDraft["Staged Decision Payload<br/>action + arguments + risk<br/>+ cutoff_rejected + abstained + probs"]:::hitlStyle
        StagedDraft --> UpsertQueue["UPSERT Draft<br/>(status: DRAFT_PENDING)"]:::hitlStyle
        UpsertQueue <-->|"UPSERT Draft"| DB_HITL[("DB: hitl_queue<br/>[TEMP - FS CONTRACT]")]:::dbStyle
        ReviewGUI["Admin Review GUI<br/>(Zero-Vomiting Rule)"]:::hitlStyle
        DB_HITL -.->|"Read Draft"| ReviewGUI
        ReviewGUI -->|"1-Click Approve"| CommitAll["Execute Commit:<br/>1. Write Manifest<br/>2. Send Outbox Receipt<br/>3. Drain Living Buffer"]:::commitStyle
        CommitAll -->|"INSERT / UPDATE"| DB_Manifest[("DB: catering_deliveries<br/>[TEMP - FS CONTRACT]")]:::dbStyle
        CommitAll -->|"DELETE / RESET"| DB_Buf
    end

    style SG1 fill:#F8FAFC,stroke:#94A3B8,stroke-width:1px
    style SG2 fill:#F8FAFC,stroke:#94A3B8,stroke-width:1px
    style SG3 fill:#EEF2FF,stroke:#818CF8,stroke-width:1.5px
    style SG4 fill:#FFFBEB,stroke:#FCD34D,stroke-width:1.5px
```

---

### C. Arsitektur Makro PaLiPi (Top-Level Macro Pipeline)

```mermaid
flowchart LR
    classDef comp fill:#F8FAFC,stroke:#2563EB,stroke-width:2px,color:#000;
    classDef hitl fill:#EEF2FF,stroke:#4F46E5,stroke-width:2px,color:#000;
    classDef store fill:#F0FDF4,stroke:#16A34A,stroke-width:2px,color:#000;

    S1["<b>Modul 1: Ingestion</b><br/>Mutable Living Buffer<br/>&amp; Debounce Engine"]:::comp -->
    S2["<b>Modul 2: PaLiPi Engine</b><br/>Qwen3-1.7B Q4_K_M<br/>&amp; Deterministic Cutoff"]:::comp -->
    S3["<b>Modul 3: HITL Staging</b><br/>DRAFT_PENDING Queue<br/>&amp; Digital Double GUI"]:::hitl -->
    S4["<b>Modul 4: Commit &amp; Drain</b><br/>Admin Confirmation<br/>&amp; Buffer Clear"]:::store
```

---

### D. Dekomposisi Sub-Pipeline

#### 1. Sub-Pipeline 1: Ingestion &amp; Mutable Living Buffer Lifecycle
```mermaid
flowchart LR
    classDef proc fill:#F8FAFC,stroke:#2563EB,stroke-width:1.5px,color:#000;
    classDef dec fill:#FFFFFF,stroke:#0D9488,stroke-width:1.5px,color:#000;
    classDef db fill:#F1F5F9,stroke:#475569,stroke-width:1.5px,stroke-dasharray: 3 3,color:#0F172A;
    classDef term fill:#FFFFFF,stroke:#002B49,stroke-width:2px,color:#000;

    WA([WhatsApp Bubble]):::term --> Dedup["Ingress: Dedup wamid &amp;<br/>remoteJid Ingress Timestamp"]:::proc
    Dedup -.->|"Verify unique"| DB_Dedup[("DB: inbound_events<br/>[TEMP - FS CONTRACT]")]:::db
    Dedup --> Append["Append to Living Buffer"]:::proc
    Append <-->|"Sync rows"| DB_Buf[("DB: chat_threads<br/>[TEMP - FS CONTRACT]")]:::db
    Append --> CheckActive{"Active infer<br/>in flight?"}:::dec
    CheckActive -->|Yes| Abort["AbortController:<br/>Cancel stale pass &amp; bump epoch"]:::proc
    CheckActive -->|No| Debounce["2.5s Trailing-Edge<br/>Debounce Window"]:::proc
    Abort --> Debounce
    Debounce --> ModeCheck{"Conversation<br/>Mode?"}:::dec
    ModeCheck -->|"PASSIVE (Admin)"| Pack["Package multi-turn<br/>dialogue episode"]:::proc
    ModeCheck -->|"AGENTIC (Bot)"| BotReply["Agentic LLM reply &amp;<br/>append to buffer"]:::proc
    BotReply --> Pack
    Pack --> OutP1([To PaLiPiEngine]):::term
```

#### 2. Sub-Pipeline 2: Two-Step Agentic Reply Bot Lifecycle (Admin-Scheduled / Override Window)
```mermaid
flowchart LR
    classDef proc fill:#F8FAFC,stroke:#2563EB,stroke-width:1.5px,color:#0F172A;
    classDef llm fill:#EEF2FF,stroke:#4F46E5,stroke-width:1.5px,color:#1E1B4B;
    classDef db fill:#F1F5F9,stroke:#475569,stroke-width:1.5px,stroke-dasharray: 3 3,color:#0F172A;
    classDef term fill:#FFFFFF,stroke:#002B49,stroke-width:2px,color:#000;

    InAg([From Mode Router: AGENTIC]):::term --> Step1["<b>Step 1: Intent &amp; Slot Pass</b><br/>(PaLiPiEngine.decide)<br/>{action, arguments, risk}"]:::llm
    Step1 --> SpecJSON["App-Layer Hydration Mapper:<br/>Maps action -&gt; {need_quota, need_cutoff, need_menu}"]:::proc
    SpecJSON --> Hydrate["<b>Deterministic Hydration (&lt;50ms)</b><br/>SQL Indexed Read Queries"]:::proc
    Hydrate <-->|"Fetch facts"| DB_Cust[("DB: customer_profiles &amp; packages<br/>[TEMP - FS CONTRACT]")]:::db
    Hydrate --> GroundContext["Ground Truth Context:<br/>Quota=4, Cutoff=Open, Allergy=Shrimp"]:::proc
    GroundContext --> Step2["<b>Step 2: Grounded Reply Generator</b><br/>(Conversational LLM)<br/>System Prompt + Ground Truth Context"]:::llm
    Step2 --> DispatchOut["Send WhatsApp Reply to User<br/>&amp; Append Bot Turn (role: assistant) to Buffer"]:::proc
    DispatchOut --> OutAg([Final PaLiPi Pass -&gt; HITL Staging]):::term
```

#### 3. Sub-Pipeline 3: PaLiPi Compact-JSON Extraction, Cutoff, &amp; Abstention Engine (`palipi/pipeline.py`)
```mermaid
flowchart LR
    classDef proc fill:#F8FAFC,stroke:#2563EB,stroke-width:1.5px,color:#000;
    classDef dec fill:#FFFFFF,stroke:#0D9488,stroke-width:1.5px,color:#000;
    classDef branch fill:#EEF2FF,stroke:#4F46E5,stroke-width:1.5px,color:#000;
    classDef term fill:#FFFFFF,stroke:#002B49,stroke-width:2px,color:#000;

    InP2([From Living Buffer]):::term --> Grounding["Calendar Serialization (common.py):<br/>WAKTU + [D0]..[D15] + Timestamped Turns"]:::proc
    Grounding --> ForwardPass["Qwen3-1.7B Q4_K_M (llama-server)<br/>KV Prefix Cache + Greedy JSON Decode<br/>{a, d:[offsets], s, k, u, r} + logprobs"]:::proc
    ForwardPass --> Subsumption{"Deterministic Resolver<br/>(common.resolve_decision)"}:::dec

    Subsumption -->|"Tier 1: a=ESCALATE_OWNER or<br/>(r=1 &amp; a!=NEEDS_REVIEW_CLARIFY)"| Tier1["action: ESCALATE_OWNER (P0)<br/>(NEVER abstained)"]:::branch
    Subsumption -->|"Tier 2: APPLY_SKIP / CANCEL_SKIP"| HasSlots{"Has dates &amp;<br/>valid session?"}:::dec
    HasSlots -->|No| Tier2Miss["tier set? RENEW_PACKAGE<br/>: NEEDS_REVIEW_CLARIFY"]:::branch
    HasSlots -->|Yes| CheckCutoff{"Cutoff Gatekeeper<br/>(08:30 lunch / 15:00 dinner;<br/>1-day both 08:30-14:59 -&gt; dinner)"}:::dec
    CheckCutoff -->|"Valid"| Tier2A["action: APPLY_SKIP / CANCEL_SKIP<br/>dates: ISO YYYY-MM-DD[]"]:::branch
    CheckCutoff -->|"Past Cutoff + tier set"| Tier2Renew["action: RENEW_PACKAGE<br/>(cutoff_rejected=false)"]:::branch
    CheckCutoff -->|"Past Cutoff (no tier)"| Tier2Rej["action: null<br/>(cutoff_rejected=true)"]:::branch
    Subsumption -->|"Tier 3: Other Intents"| Tier3["action: RENEW_PACKAGE / UPDATE_DIETARY<br/>/ NEEDS_REVIEW_CLARIFY / QUERY_ONLY / null"]:::branch

    Tier2Miss --> Abstain{"pipeline.py Abstention:<br/>Mutating Action &amp;<br/>min_token_prob &lt; threshold?"}:::dec
    Tier2A --> Abstain
    Tier2Renew --> Abstain
    Tier3 --> Abstain
    Abstain -->|Yes| Clarify["Override -&gt; NEEDS_REVIEW_CLARIFY<br/>abstained=true, abstained_from=orig"]:::branch
    Abstain -->|No| FinalOut["Emit Decision Dict"]:::proc
    Tier1 --> FinalOut
    Tier2Rej --> FinalOut
    Clarify --> FinalOut
    FinalOut --> OutP2([To HITL Staging Queue]):::term
```

#### 4. Sub-Pipeline 4: Strict HITL Staging &amp; Living Buffer Drain Lifecycle (Zero-Vomiting Rule)
```mermaid
flowchart LR
    classDef proc fill:#F8FAFC,stroke:#2563EB,stroke-width:1.5px,color:#000;
    classDef dec fill:#FFFFFF,stroke:#0D9488,stroke-width:1.5px,color:#000;
    classDef db fill:#F1F5F9,stroke:#475569,stroke-width:1.5px,stroke-dasharray: 3 3,color:#0F172A;
    classDef action fill:#F0FDF4,stroke:#16A34A,stroke-width:2px,color:#000;
    classDef term fill:#FFFFFF,stroke:#002B49,stroke-width:2px,color:#000;

    InP3([From PaLiPiEngine]):::term --> UpsertQueue["Dynamic SQL UPSERT Draft<br/>(status: DRAFT_PENDING)"]:::proc
    UpsertQueue --> DB_HITL[("DB: hitl_queue<br/>[TEMP - FS CONTRACT]")]:::db
    DB_HITL --> HITLGUI["Admin Reviews in HITL GUI<br/>(Digital Double + Dossier)"]:::proc
    DB_Buf[("DB: chat_threads [TEMP]<br/>(Buffer Retained)")]:::db -.->|"Render transcript"| HITLGUI

    HITLGUI --> AdminAction{"Admin Action<br/>(Zero-Vomiting)"}:::dec
    AdminAction -->|"Sesuai"| ApproveDirect["1-Click Approve"]:::action
    AdminAction -->|"Koreksi"| ManualEdit["Admin edits dates/session<br/>directly in GUI"]:::proc
    ManualEdit --> ApproveDirect

    ApproveDirect --> CommitManifest["1. Commit Deliveries<br/>2. Send Outbox Receipt<br/>3. Update hitl_queue = COMMITTED"]:::action
    CommitManifest --> DB_Delivery[("DB: catering_deliveries<br/>[TEMP - FS CONTRACT]")]:::db
    CommitManifest --> DrainBuffer["<b>DRAIN &amp; CLEAR Living Buffer</b><br/>(DELETE FROM chat_threads)"]:::proc
    DrainBuffer --> EndNode([Episode Finalized]):::term
```

---

### E. Skema Compact JSON &amp; Hirarki Resolusi (`palipi/common.py`)
Model mengeluarkan tepat 1 JSON ringkas (`27–40` token termasuk EOS pada 5.517 sampel, `enable_thinking=False`) tanpa teks tambahan:
```json
{"a":"APPLY_SKIP","d":[1],"s":"lunch","k":"unspecified","u":0,"r":0}
```
- `a`: `APPLY_SKIP` | `CANCEL_SKIP` | `UPDATE_DIETARY` | `RENEW_PACKAGE` | `ESCALATE_OWNER` | `NEEDS_REVIEW_CLARIFY` | `QUERY_ONLY` | `"None"` *(dipetakan `resolve_decision` menjadi JSON `null`)*
- `d`: Daftar integer offset hari `0..15` yang dipetakan deterministik ke tanggal ISO `YYYY-MM-DD` berdasarkan kalender `[D0]..[D15]`.
- `s`: `lunch` | `dinner` | `both` | `unspecified`
- `k`: `unspecified` | `hemat` | `nikmat` | `kenyang` | `bulanan` | `mingguan` | `ayam` | `protein` | `reguler` | `vegetarian`
- `u`: `0..4` (umur turn pelanggan penentu dari belakang; dipakai `decisive_clock()` untuk mengambil timestamp cutoff yang tepat).
- `r`: `0` (`SAFE_AUTOMATED`) atau `1` (`ESCALATE_TO_HUMAN`).

**Hirarki Resolusi Deterministik (`common.resolve_decision`)**:
1. **Tier 1 (P0 - Preemptive Safety)**: Jika `a == "ESCALATE_OWNER"` atau (`r == 1` dan `a != "NEEDS_REVIEW_CLARIFY"`), hasil selalu `ESCALATE_OWNER` dan tidak pernah ditahan oleh gerbang abstensi confidence.
2. **Tier 2 (P1 - Time-Sensitive Skip/Cancel)**: Jika `dates` kosong atau `session == "unspecified"`, fallback ke `RENEW_PACKAGE` (bila `k != "unspecified"`) atau `NEEDS_REVIEW_CLARIFY`. Pada runtime produksi (`palipi/pipeline.py`), `partition_cutoff_slots()` memvalidasi tiap slot `(date, meal)` secara independen (`lunch < 08:30 WIB`, `dinner < 15:00 WIB`): slot yang masih sah dipertahankan dalam `arguments.slots` (dengan `session = "mixed"` bila hari ini hanya tersisa `dinner` sedangkan hari berikutnya `both`), sementara slot yang kedaluwarsa dilaporkan di `rejected_slots` dengan `partial_cutoff = true` dan `needs_review = true`. Jika seluruh slot kedaluwarsa: bila `k != "unspecified"` diarahkan ke `RENEW_PACKAGE` (`cutoff_rejected = false`), selain itu `action = null` (`cutoff_rejected = true`).
3. **Tier 3 (P2 - Subscription / Dietary / Clarify / Query)** + **Fail-Safe Guardrails (`palipi/pipeline.py`)**:
   - **Sanitasi Control Token (`common.sanitize`)**: Menghapus `<|im_start|>`, `<|im_end|>`, `<|endoftext|>`, `<|im_sep|>`, `<think>`, `</think>` dari teks chat pelanggan sebelum serialisasi ChatML untuk mencegah prompt/turn injection.
   - **Fail-Safe Parse**: JSON terpotong/rusak atau enum kunci tidak valid tidak pernah diam-diam menjadi `None`; otomatis dialihkan ke `NEEDS_REVIEW_CLARIFY` dengan `risk = "ESCALATE_TO_HUMAN"`, `json_valid = false`, dan `needs_review = true`.
   - **Fail-Closed Confidence Gate**: Default `PALIPI_CONFIDENCE_THRESHOLD = 0.55` (dapat dimatikan eksplisit dengan `0.0`). Jika `completion_probabilities` tidak tersedia, `extract_confidence()` mengembalikan `(0.0, 0.0)` (fail-closed) sehingga aksi mutasi (`APPLY_SKIP`, `CANCEL_SKIP`, `UPDATE_DIETARY`, `RENEW_PACKAGE`) otomatis dialihkan ke `NEEDS_REVIEW_CLARIFY` (`abstained = true`). `ESCALATE_OWNER` tidak pernah di-abstain.

### F. Taksonomi &amp; Definisi Resmi Policy Intent

| Policy Intent | Deskripsi Semantik &amp; Operasional | Kriteria Pemicu (*Trigger Condition*) | Output Aksi Sistem |
|:---|:---|:---|:---|
| `APPLY_SKIP` | Permintaan libur makan / jeda pengiriman porsi. | Mahasiswa meminta penghentian kirim katering untuk tanggal &amp; sesi tertentu (misal: *"min besok siang libur dulu ya"*). | Offset `[D0]..[D15]` dikonversi ke ISO date &amp; divalidasi cutoff. |
| `CANCEL_SKIP` | Pembatalan libur makan (resume / un-skip). | Mahasiswa yang sebelumnya libur ingin kembali makan normal (misal: *"min gajadi libur ya besok, tetep kirim"*). | Tanggal diaktifkan kembali jika sebelum cutoff. |
| `UPDATE_DIETARY` | Perubahan preferensi makanan, pantangan, atau alergi. | Mahasiswa memperbarui status medis/pantangan makan (misal: *"min mulai besok jangan pake udang ya, alergi"*). | Draf HITL pembaruan profil diet tanpa memotong jadwal porsi. |
| `RENEW_PACKAGE` | Konfirmasi perpanjangan atau pembelian paket katering. | Mahasiswa ingin memperpanjang paket langganan (`hemat`, `nikmat`, `bulanan`, dll) dan/atau mengirim bukti transfer. | `tier` paket diekstrak; draf pembaruan kuota langganan. |
| `ESCALATE_OWNER` | Laporan insiden bahaya fisik, makanan basi, atau komplain kritis. | Benda asing berbahaya (staples, kaca, serangga), makanan basi/keracunan, atau ancaman eskalasi serius. | **Hak Veto Tertinggi (Preemptive)**: Mengalahkan aksi lain, never abstained, tiket P0 ke Owner. |
| `NEEDS_REVIEW_CLARIFY` | Niat belum bulat, ragu-ragu, informasi tidak lengkap, atau confidence rendah. | Mahasiswa ragu (*"liat ntar sorean ya min"*), tanggal/sesi ambigu, atau hasil abstensi confidence gate. | Draf HITL klarifikasi (`dates = []`). |
| `QUERY_ONLY` | Percakapan umum, pertanyaan non-transaksional, atau retraction. | Menanyakan menu, harga, ongkir, jam antar, sapaan ramah, atau pembatalan niat di tengah chat. | Dicatat ke log obrolan; tidak ada mutasi jadwal. |
| `None` (Rejection) | Permintaan skip/cancel sah namun melanggar batas jam cutoff / tanggal lampau. | Permintaan hari H dikirim pada/setelah 08:30 (siang) atau 15:00 (malam) WIB, tanggal < hari ini, atau multi-hari `both` >= 08:30 (tanpa `tier` renewal). | `action = null`, `cutoff_rejected = true`. |

### G. Arsitektur Dual-Mode, Living Draft Buffer, &amp; HITL GUI
1. **Propose-Validate-Execute (PVE)**: Baik mode Passive maupun Agentic dilarang memutasi langsung `catering_deliveries`; seluruh proposal masuk ke `hitl_queue` (`DRAFT_PENDING`).
2. **Mutable Living Buffer**: Balon chat terfragmentasi (*"Min"* -> *"Mau libur besok"* -> *"Eh jumat aja"*) dikumpulkan dalam `chat_threads` dengan *trailing-edge debounce* 2.5s, *AbortController* saat pesan susulan masuk, dan SQL `UPSERT` pada `hitl_queue`. Buffer hanya di-drain setelah admin menekan **1-Click Approve**.
3. **Dual-Mode Switching &amp; Two-Step Agentic Reply Bot**: Mode aktif mengikuti jadwal mingguan multi-aturan yang diatur Admin (`app_config['bot_schedule']`, bisa pagi/siang/malam/akhir pekan) serta Master Override (`AUTO` / `PASSIVE` / `AGENTIC`) di dasbor. Mode Agentic wajib menggunakan *Retrieve-then-Generate* (netral waktu, mundur otomatis saat Admin membalas) agar tidak berhalusinasi kuota/menu.
4. **Zero Alt-Tab HITL GUI**: Menyajikan cuplikan chat asli (*Digital Double*) + profil pelanggan (*Customer Dossier*) berdampingan dengan formulir pra-isi otomatis (*Automatic Pre-Filled Fields*) untuk verifikasi/edit inline &amp; 1-Click Approve.

---

## 2. Hasil Temuan Riset (Verified 600-Row Sealed Benchmark)

Seluruh model dievaluasi pada **600 skenario Held-Out Sealed Development Benchmark** yang identik (`datasets/sealed/sealed_eval_400.jsonl`, `multipolicy_sealed_100.jsonl`, `adversarial_sealed_100.jsonl`) tanpa kebocoran teks (`max_cosine_kept = 0.7129 < 0.72`). Karena 9 konfigurasi dibanding pada set yang sama, uji *blind* final pada chat riil anonim direncanakan pasca-integrasi. Angka tabel adalah evaluasi mentah (`threshold = 0.0`); `palipi/eval_gguf.py --threshold 0.55` turut mengevaluasi dengan gerbang abstensi aktif.

### A. Tabel Komparasi Multi-Model (600 Sealed Scenarios)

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

\* Baseline historis GPU-only (4-bit NF4, 1.123–1.457 ms pada GPU T4). Bukti laporan JSON mentah ikut ditrack di `reports/*.json`.

### B. Benchmark Latensi &amp; Memori Produksi (`palipi-qwen3-1.7b-q4_k_m.gguf`)
Dengan `-np 1`, `cache_prompt: true`, dan `engine.warmup()` saat boot, prefix `SYSTEM_PROMPT` (`311` token termasuk wrapper ChatML; `306` token body) tetap hangat di KV cache lintas seluruh pelanggan (`f_keep = 0.37` terverifikasi di log `llama-server`). *Catatan: angka CPU di bawah diukur pada laptop x86_64 i7-13620H; performa VPS ARM64 Oracle Cloud A1 dan antrean burst menjelang cutoff 08:30/15:00 wajib dibenchmark terpisah pada server target.*

| Target Runtime | Konfigurasi `llama-server` | Warm Latency | Memori (RSS) |
|:---|:---|:---:|:---:|
| CPU 4-Thread (i7-13620H, multi-turn) | `-t 4 -np 1 -c 2048` | p50 6.10 s (mean 6.33 s, p95 7.44 s) | 1.94 GiB idle / 2.98 GiB aktif (`1986` / `3049 MiB`) |
| CPU 4-Thread + Batch/FA (Live FastAPI) | `-t 4 -tb 8 -np 1 -c 2048 -fa on` | **4.00–4.22 s** (cold boot 7.36 s) | ~2.5 GB |
| GPU Laptop (RTX 4060 Vulkan) | `-ngl 99 -np 4 -c 8192 -fa on` | **584 ms** p50 (mean 917 ms) | ~1.8 GB VRAM |

### C. Temuan Kunci Riset
1. **Kualitas Data > Ukuran Model**: Membersihkan label cutoff/noise (`raw` -> `clean v1` -> `clean v2`) menaikkan `Qwen2.5-0.5B` dari `79.33%` -> `87.33%` (+8.00%), dan memungkinkan `Qwen3-1.7B` (`1.03 GiB` `Q4_K_M`) melampaui `Intern-Decision-4B` (`89.67%`) sebesar **+4.16% (bf16)** / **+2.00% (`Q4_K_M`)** tanpa butuh GPU.
2. **Encoder Klasik Gagal di Multi-Turn &amp; Negasi**: `IndoBERTweet` (110M) mentok di `63.17%` (`48.0%` adversarial, 11 missed hazards) karena kesulitan melacak ralat lintas turn dan negasi majemuk.
3. **Perbaikan Truncation Krusial**: Mengganti right-truncation ke `max_len=1536`, `truncation_side="left"`, dan `format_prompt()` yang mempertahankan turn terbaru menghasilkan 0% truncation pada seluruh 5.517 sampel dan `100.0%` valid JSON di seluruh 600 sampel uji.
4. **Penurunan Risiko Keselamatan**: Wrong mutations turun dari 78 (`IndoBERTweet`) / 73 (`raw`) menjadi **19 (bf16) / 22 (`Q4_K_M`)**, dan missed hazards turun dari 11–12 menjadi **3**.

---

## 3. Kontrak Integrasi Modular Plug-and-Play (PnP) &amp; Skema DB [TEMP]

### A. Migrasi PnP ke Production Repo
Untuk integrasi ke repository produksi, salin hanya:
- `palipi/__init__.py`, `palipi/common.py`, `palipi/pipeline.py` *(+ `palipi/serve_api.py` jika dipakai sebagai HTTP microservice)*
- `models/palipi-qwen3-1.7b-q4_k_m.gguf` (`1.03 GiB`)
- Dependensi runtime minimal: **`httpx`** (zero PyTorch, Transformers, atau NumPy).

### B. Kontrak Output Aktual (`PaLiPiEngine.decide()` &amp; `POST /v1/decision`)
```json
{
  "action": "APPLY_SKIP",
  "arguments": {
    "dates": ["2026-11-28"],
    "session": "lunch",
    "slots": [{"date": "2026-11-28", "session": "lunch"}],
    "tier": "unspecified",
    "turn_age": 0
  },
  "risk": "SAFE_AUTOMATED",
  "cutoff_rejected": false,
  "partial_cutoff": false,
  "rejected_slots": [],
  "needs_review": false,
  "abstained": false,
  "abstained_from": null,
  "json_valid": true,
  "min_token_prob": 0.8032,
  "mean_token_prob": 0.9614,
  "latency_ms": 4101.3,
  "raw_output": "{\"a\":\"APPLY_SKIP\",\"d\":[0],\"s\":\"lunch\",\"k\":\"unspecified\",\"u\":0,\"r\":0}"
}
```

### C. Draf Skema Tabel PostgreSQL Sementara [TEMP - FS CONTRACT]
Arsitektur DB murni single-instance PostgreSQL (tanpa Redis/RabbitMQ):
```sql
-- [TEMP] 1. Deduplikasi Pesan Masuk
CREATE TABLE IF NOT EXISTS inbound_events (
    wamid VARCHAR(128) PRIMARY KEY,
    remote_jid VARCHAR(64) NOT NULL,
    sender_name VARCHAR(128),
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- [TEMP] 2. Living Buffer Percakapan Aktif
CREATE TABLE IF NOT EXISTS chat_threads (
    id BIGSERIAL PRIMARY KEY,
    remote_jid VARCHAR(64) NOT NULL,
    sender_role VARCHAR(16) NOT NULL, -- 'customer' | 'admin' | 'bot' (map 'bot' -> 'assistant' saat kirim ke PaLiPiEngine)
    message_text TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_chat_threads_jid ON chat_threads(remote_jid, created_at ASC);

-- [TEMP] 3. Pengaturan Global & Switch Mode Operasional
CREATE TABLE IF NOT EXISTS system_settings (
    key VARCHAR(64) PRIMARY KEY,
    value JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- [TEMP] 4. Antrean Draf Review Human-In-The-Loop
CREATE TABLE IF NOT EXISTS hitl_queue (
    id BIGSERIAL PRIMARY KEY,
    remote_jid VARCHAR(64) NOT NULL,
    customer_id INT REFERENCES customer_profiles(id), -- tabel customer_profiles milik skema FS
    action_type VARCHAR(32),          -- 'APPLY_SKIP' | 'CANCEL_SKIP' | 'UPDATE_DIETARY' | dll.
    target_dates DATE[] NOT NULL DEFAULT '{}',
    session VARCHAR(16),
    confidence NUMERIC(4,3) NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'DRAFT_PENDING', -- 'DRAFT_PENDING' | 'COMMITTED' | 'PROCESSING_DEGRADED'
    gui_dossier JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_hitl_pending_draft
    ON hitl_queue (remote_jid) WHERE (status = 'DRAFT_PENDING');

-- [TEMP] 5. Manifes Produksi Dapur (Hanya Dimutasi Setelah Admin Approve)
CREATE TABLE IF NOT EXISTS catering_deliveries (
    id BIGSERIAL PRIMARY KEY,
    customer_id INT REFERENCES customer_profiles(id),
    delivery_date DATE NOT NULL,
    session VARCHAR(16) NOT NULL,     -- 'LUNCH' | 'DINNER'
    portion_count INT NOT NULL DEFAULT 1,
    status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE',
    dietary_notes TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_customer_delivery_slot UNIQUE(customer_id, delivery_date, session)
);
```

### D. Penanganan Kegagalan Model &amp; Retry Lifecycle di HITL GUI [TEMP]
Jika `llama-server` mengalami crash/timeout (HTTP 503):
- Prinsip **Zero-Vomiting** tetap berlaku: tiket masuk `hitl_queue` dengan status `PROCESSING_DEGRADED`, field AI kosong, namun **Digital Double chat &amp; Customer Dossier tetap tampil 100% utuh** agar admin dapat memproses manual tanpa menunggu pemulihan AI.

---

## 4. Kurasi Dataset `clean_v2` &amp; Protokol Anti-Kebocoran

### A. Komposisi Dataset Final (`datasets/`)
- `datasets/clean_train.jsonl`: **4.827 baris** terkurasi, terdeduplikasi, dan terverifikasi 100% `cutoff_ok`.
- `datasets/clean_val.jsonl`: **690 baris** validasi hasil *StratifiedGroupKFold* berbasis klaster kemiripan karakter TF-IDF (`sim_threshold = 0.72`).
- `datasets/sealed/`: **600 baris** uji tersegel permanen (`sealed_eval_400.jsonl`, `multipolicy_sealed_100.jsonl`, `adversarial_sealed_100.jsonl`).

### B. 4-Stage Sanitization &amp; Blind Zero-Leakage Gate (`reports/clean_dataset_audit.json`)
1. **Stage 1 — Deduplikasi &amp; Audit Cutoff (`2.680 -> 2.177`)**: Membuang `500` duplikat percakapan dan `3` baris pelanggaran cutoff deterministik (`08:30` lunch / `15:00` dinner WIB), serta memperbaiki `40` indeks `deciding_turn_index` yang hilang.
2. **Stage 2 — Temporal Date-Shifting &amp; Spoiler Stripping (`2.177 -> 4.243`)**: Menggeser kalender lintas 18 bulan berbeda (`2.066` sampel tergeser, `1.085` base shifted in-place, `834` original) agar model tidak menghafal tanggal tetap, serta menghapus `1.343` balasan admin yang membocorkan jawaban (*spoiler stripping*).
3. **Stage 3 — Targeted Gap Augmentation (`4.243 -> 5.533`)**: Penambahan `1.290` skenario tervalidasi (`0` dropped) untuk menutup kelemahan compound multi-policy, negasi kompleks, slang/typo IPB, dan adversarial prompt injection / subtle hazard.
4. **Stage 4 — Automated Blind Zero-Leakage Gate (`5.533 -> 5.517`)**: Membuang `16` sampel dengan char n-gram TF-IDF cosine >= 0.72 terhadap `datasets/sealed/*` tanpa inspeksi manusia (`max_cosine_kept = 0.7129`), lalu dipecah via *StratifiedGroupKFold* menjadi `4.827` train + `690` val.

### C. Lima Rubrik Wajib Validitas Data
1. **Turn Depth**: Percakapan multi-turn autentik mahasiswa IPB Dramaga (User <-> Admin, burst typing, slang alami).
2. **Temporal Monotonicity**: `turns[0].timestamp == clock`, timestamp monotonik tidak menurun.
3. **Deciding Turn Pointer**: `deciding_turn_index` menunjuk presisi ke balon `user` penentu keputusan final.
4. **Action &amp; Cutoff Truth**: Permintaan hari H >= 08:30 (lunch) / >= 15:00 (dinner) wajib `action = null`; bahaya fisik wajib `ESCALATE_OWNER`.
5. **Zero Synthetic Corruption**: JSONL valid tanpa token bocor atau template robotik.

---

## 5. Pelatihan LoRA &amp; Kuantisasi `Q4_K_M` GGUF

### A. Konfigurasi Training (`palipi/train_slm.py` &amp; `palipi/train_slm_colab.ipynb`)
- **Base Model**: `Qwen/Qwen3-1.7B` (dense causal decoder, `bf16` pada Colab Pro A100-SXM4-40GB).
- **Adapter &amp; Optimasi (`qwen3_17b_clean_v2`)**: LoRA (`r=32`, `alpha=64`, `lora_dropout=0.1`, target 7 proyeksi linear `q/k/v/o/gate/up/down_proj`), AdamW fused (`lr=1.5e-4`, `weight_decay=0.02`, cosine schedule 5% warmup), `batch_size=8`, `max_tokens=6000`, `grad_accum=4`, selama **2 epoch**.
- **Regularisasi &amp; Loss Masking**: Assistant-only cross-entropy loss (`labels = -100` untuk seluruh prompt), NEFTune (`alpha=5.0`), label smoothing (`0.03`).
- **Context Budget**: `max_len=1536`, `max_prompt_tokens=1440`, `truncation_side="left"`, turn-preserving `format_prompt()`.

### B. Merge &amp; Kuantisasi GGUF (`llama.cpp`)
1. Merge adapter `models/qwen3_17b_clean_v2` ke bobot dasar `Qwen/Qwen3-1.7B` (`merge_and_unload()`).
2. Konversi HF -> F16 GGUF via `convert_hf_to_gguf.py`.
3. Kuantisasi `llama-quantize ... Q4_K_M` -> `models/palipi-qwen3-1.7b-q4_k_m.gguf` (`1.03 GiB`).

---

## 6. Cara Menjalankan Pipeline, Uji, &amp; Evaluasi

```bash
# 1. Jalankan smoke + regression test modular PnP, security, partial cutoff & FastAPI (13 assertions, offline):
.venv/bin/python palipi/test_pipeline.py

# 2. Jalankan llama-server (CPU 4-thread):
llama-server \
  -m models/palipi-qwen3-1.7b-q4_k_m.gguf \
  --host 127.0.0.1 --port 8081 \
  -t 4 -tb 4 -c 2048 -np 1 -fa on --no-webui

# 3. Jalankan adapter FastAPI opsional (dengan startup KV warmup):
LLAMA_SERVER_URL=http://127.0.0.1:8081 \
PALIPI_CONFIDENCE_THRESHOLD=0.55 \
.venv/bin/uvicorn palipi.serve_api:app --host 0.0.0.0 --port 8000

# 4. Evaluasi ulang 600 skenario tersegel terhadap llama-server aktif
# (dengan -np 1 request antre serial; gunakan -np 4 -c 8192 untuk paralel penuh):
.venv/bin/python palipi/eval_gguf.py --url http://127.0.0.1:8081 --workers 4
```

---

## 7. Opsi Optimasi Lanjutan (Pasca-Integrasi)
1. **Kuantisasi `Q8_0` (`~1.73 GiB`)**: Karena Oracle Cloud Ampere A1 memiliki 24 GB RAM, `models/qwen3_17b_clean_v2/` disimpan untuk re-kuantisasi ke `Q8_0` bila ingin memulihkan selisih ~2.1% antara `Q4_K_M` (`91.67%`) dan `bf16` (`93.83%`).
2. **Kalibrasi Threshold Abstensi**: Menyetel `PALIPI_CONFIDENCE_THRESHOLD` berdasarkan distribusi `min_token_prob` produksi untuk menekan wrong mutations mendekati 0.
3. **Context Hydration**: Menyuntikkan sisa kuota pelanggan dari PostgreSQL sebelum commit HITL.

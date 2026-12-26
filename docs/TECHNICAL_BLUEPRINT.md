# Namirims Catering Operations Platform — Technical Blueprint & Frozen Contracts (SSOT)

- **Team:** `A26-CS120` (Asah 2026 Capstone — 3 FS, 2 AE, 1 DS)
- **UMKM Partner:** Namirims Catering (Asrama IPB, Asrama Cifor, Kost Mahasiswa)
- **Document Scope:** System Architecture, ADRs, Failure-Mode Ledger, Frozen Cross-Track Contracts, and Team Engineering Protocol.
- **Living Feature Checklist, Backlog DAG & Progress:** See [`docs/PROJECT_TRACKER.md`](./PROJECT_TRACKER.md).
- **Last Updated:** 2026-12-11

---

## 1. Core Architectural Invariants & Division Boundaries

### Non-Negotiable System Invariants
1. **AI = "Super Friendly Autofill" (PVE Invariant):** Zero autonomous database mutations from `PaLiPi` or external `9router`. Every catering operation (skip, cancel skip, dietary update, package approval, manual override, customer CRUD) works 100% manually in the Admin app even when `ae-api` or `llama-server` is completely offline.
2. **Mobile-First Everywhere:** Student Web Portal and Admin Dashboard (HITL Queue, Kitchen Manifest, WA Pairing, DS Analytics) are designed mobile-first (`375px` viewport primary; desktop split-screen is progressive enhancement).
3. **Single PostgreSQL Writer (`fs-api`):** Only `fs-api` (Express) connects to and writes PostgreSQL. `ae-api` (FastAPI) NEVER accesses Postgres directly — eliminating dual-ORM schema drift, TOCTOU lock splits, and `LISTEN/NOTIFY` plumbing.
4. **Zero Public Webhook Surface:** WAHA GOWS communicates exclusively with `ae-api` over the private Docker bridge (`namirims-net`). Caddy blocks `/internal/*` with `404`.
5. **Phone-Rooted Identity + Ownership Proof:** Student identity uses a unique digits-only E.164 WhatsApp phone (`628...`). Email remains optional. Signup, reset and first Google link require a 6-digit WhatsApp OTP via WAHA GOWS (`DEV_OTP_BYPASS` blocked in production). Signup and linking wait for the send. Reset does not. Returning active students can sign in by their verified Google subject. Admin login stays password-only.
6. **Zero Demo Code in Prod:** No `/dev/simulate-wa` endpoints or fake chat buttons inside the production repo. Offline simulation lives in a separate ~40-line `namirims-sim` repo posting real `HMAC-SHA512`-signed WAHA payloads to `/internal/webhooks/waha`.
7. **Zero Real PII / Zero Secrets (`Playbook:256,704`):** No real customer PII, API keys, or `.gguf` weights committed to Git. Final model shared via Google Drive with `capstone@student.devacademy.id`.

### Playbook-Aligned Track Scope (`docs/Asah_2026_Capstone_Playbook.md:245-367`)

| Track | Main Quest (Mandatory) | Side Quest Included | Explicit YAGNI Cuts |
| :--- | :--- | :--- | :--- |
| **FS (3)** | Mobile-first Student Portal + Admin Dashboard (HITL, Manifest, Subscription Approval, Customer CRUD, Manual Override, WA Pairing), responsive UI, clear feedback, live public URL (Oracle Cloud Always Free Tier), Owner User Guide. | Decoupled React+Vite+Tailwind+Shadcn+Recharts+Axios FE; Express `/api/v1/*` + Joi + Postgres; backend proxy to AE API; stores `ai_decision_logs`; renders DS analytics; graceful AI degradation. | Live payment auto-debit (optional **Sandbox-only** payment gateway allowed as `P1` FS-only post-`FS-07` with manual Admin approve fallback); GPS courier; double-entry `quota_ledger` table; P0 CSV upload (DB seed/refresh first, CSV upload P1). |
| **AE (2)** | Custom `PaLiPi v2` (`Qwen3-1.7B Q4_K_M` GGUF, 600-row 9-model benchmark) + FastAPI REST API + **Mandatory Proprietary LLM feature** (external `9router` routing to proprietary API e.g. `ag/gemini-4-hydrogen-low` for Two-Step **Agentic Reply Bot** controlled by Admin schedule/override + >=10 OOC refusal tests in README). | 8-intent router (`PaLiPi` -> Agentic Reply Bot / Escalation / HITL); WAHA GOWS (`gows-arm-2026.10.1`) ingress/outbox + Living Buffer (2.5s debounce, <=12h window, epoch guard) + OpenAPI/Swagger (`/v1/decision`, `/v1/predict-intent`). | Vector DB / FAISS / ChromaDB (Namirims Menu+SOP is 1 doc <600 tokens injected directly); 2nd sentiment model; commuter stress test; `Q8_0` until ARM64 latency benchmarked. |
| **DS (1)** | Gathering/Assessing/Cleaning (documenting why raw `2026-2027 Catering Namirims.xlsx` is unusable) + labeled synthetic ops dataset + `DATA_DICTIONARY.md` + Business Q&A & recs + accuracy verification. | 14-day demand forecasting (>=2 model comparison on chronological holdout), periodic retraining and descriptive operational skip analytics; `ds/allergens/allergen_ner.py`; AE `clean_v2` dataset audit summary. | Separate Streamlit app/iframe (render DS outputs natively in React Recharts). |

---

## 2. System Architecture & Runtime Flows

### 2.1 Deployment & Trust Boundary Topology (Oracle Ampere A1 Always Free — 4 OCPU ARM64 / 24 GB RAM)

**Ownership:** Blue = `FS` · Purple = `AE` · Green = `DS` · Amber = `OPS` · Gray dashed = `External`

```mermaid
flowchart TB
    Clients["Student & Admin Phones<br/>Mobile Browser"]:::ext
    Cloudflare["Cloudflare<br/>namirims.raftfeed.dev"]:::ext
    WA["WhatsApp"]:::ext
    Router9["external 9router<br/>Proprietary LLM"]:::ext

    subgraph VPS["Oracle Ampere A1 VPS — Private Docker LAN (namirims-net)"]
        Edge["Existing Traefik :443<br/>TLS • HTTP redirect"]:::ops
        Caddy["Caddy :80 (Docker only)<br/>Blocks /internal/*"]:::ops
        FE["React + Vite SPA<br/>Mobile-First UI"]:::fs
        FS["fs-api :4000<br/>Express • Sole DB Writer"]:::fs
        PG[("PostgreSQL 16<br/>17 Tables")]:::fs

        AE["ae-api :8000<br/>FastAPI • Buffer & AI Gateway"]:::ae
        WAHA["WAHA GOWS :3000<br/>WhatsApp Bridge"]:::ae
        Llama["llama-server :8080<br/>Qwen3-1.7B Q4_K_M"]:::ae
    end

    DSJobs["DS Pipelines<br/>Forecast + Allergen NER"]:::ds

    Clients -->|HTTPS / SSE| Cloudflare
    Cloudflare -->|HTTPS| Edge
    Edge -->|HTTP / coolify network| Caddy
    Caddy -->|"/"| FE
    Caddy -->|"/api/v1/*"| FS
    Caddy -.->|"/ai/docs, /ai/v1/*"| AE

    FS -->|SQL| PG
    FS <-->|Internal API Key| AE

    AE <-->|HMAC + REST| WAHA
    AE -->|HTTP| Llama
    AE -->|HTTPS| Router9
    WAHA <-->|Outbound WS| WA

    DSJobs -->|SQL Seed| PG
    DSJobs -.->|Python import| AE

    style VPS fill:transparent,stroke:#94a3b8,stroke-width:1.5px,stroke-dasharray:6 4
    classDef fs fill:#dbeafe,stroke:#2563eb,color:#0f172a,stroke-width:2px
    classDef ae fill:#ede9fe,stroke:#7c3aed,color:#0f172a,stroke-width:2px
    classDef ds fill:#d1fae5,stroke:#059669,color:#0f172a,stroke-width:2px
    classDef ops fill:#fef3c7,stroke:#d97706,color:#0f172a,stroke-width:2px
    classDef ext fill:#f1f5f9,stroke:#64748b,color:#0f172a,stroke-dasharray:4 3
```

**Authorized VPS topology (Dec 11, Project Lead):** The backend origin for the target hostname `namirims.raftfeed.dev` is deployed on the existing ARM64 Oracle A1 VPS (2 CPU / 12 GB), which already has Coolify/Traefik occupying host ports 80/443. The live ingress is Cloudflare DNS/proxy -> existing Traefik HTTPS -> Caddy HTTP `:80` -> `fs-api:4000`; proxied DNS and public HTTPS were verified Dec 11 through Cloudflare, with a valid Let's Encrypt origin certificate. Only Caddy joins the existing `coolify` network; backend and PostgreSQL remain on the private `namirims-net` with no host port bindings. Traefik manages the public certificate and HTTP-to-HTTPS redirect; Caddy retains the application route boundary, `/internal` + `/internal/*` denial and unbuffered SSE. Caddy trusts forwarded headers only from the existing Coolify network (`10.0.2.0/24`, `fdda:f090:6cd4::/64`). This preserves a single public origin without replacing the VPS proxy.

The first deployment contains only `postgres`, `fs-api`, and `caddy`. Until FS frontend and AE services are ready, `/` returns 404 and the documented AI paths return 503; no placeholder application or autonomous AI flow is deployed. OPS-01 remains in progress until its full stack acceptance criteria pass. Deployment secrets live outside Git under `/opt/namirims`: `.env` uses Contract 6 variables; `secrets/postgres_password` supplies the same password used in `DATABASE_URL` to PostgreSQL through Docker Compose secrets. The vendor image's fixed `POSTGRES_USER=namirims`, `POSTGRES_DB=namirims`, and `POSTGRES_PASSWORD_FILE=/run/secrets/postgres_password` are image-local initialization settings, not additional operator `.env` variables. Apply the initial FS migration explicitly once before starting public ingress.

### 2.2 Oracle Ampere A1 Resource Budget (2 OCPU / 12 GB Always Free Baseline; 4 OCPU / 24 GB PAYG/Grandfathered)

> **Oct 2026 Quota & Fallback Note:** Oracle Cloud Always Free Ampere A1 accounts now default to **2 OCPU / 12 GB RAM** (`1,500 OCPU-h / 9,000 GB-h/mo`; PAYG/grandfathered tenancies may still hold `4 OCPU / 24 GB`) and popular regions may hit `"Out of host capacity"`. Size `llama-server` threads strictly to actual provisioned cores (`-t 2 --threads-batch 2 -np 1 -c 2048` on 2-OCPU; `-t 4 --threads-batch 4 -np 2 -c 4096` only on 4-OCPU) and pin a concrete `llama.cpp:server-bXXXX` build tag. If Oracle A1 is unavailable on Day 1, the entire stack (`~3.7 GB` RAM) drops cleanly onto any 2+ vCPU / 4–8 GB Linux VPS (swap WAHA tag to `devlikeapro/waha:gows-2026.10.1` on `amd64`).

| Service | Image / Runtime | CPU Allocation | RAM Budget | Publicly Exposed? |
| :--- | :--- | :--- | :--- | :--- |
| `llama-server` | `ghcr.io/ggml-org/llama.cpp:server-bXXXX` (pinned build tag; multi-arch `linux/arm64` & `amd64`) | 2-OCPU: `-t 2 --threads-batch 2 -np 1 -c 2048` · 4-OCPU: `-t 4 --threads-batch 4 -np 2 -c 4096` | ~2.2 GB (`Q4_K_M`) | No (`namirims-net` only) |
| `ae-api` | Python 3.11+ + FastAPI + Uvicorn (`--workers 1`) | shared | ~350 MB | `/ai/docs`, `/ai/openapi.json`, key-gated `/ai/v1/*` via Caddy |
| `fs-api` | Node.js 20 + Express (1 replica) | shared | ~300 MB | `/api/v1/*` via Caddy |
| `postgres` | `postgres:16-alpine` (volume `pg_data`) | shared | ~512 MB | No (`namirims-net` only) |
| `waha` | `devlikeapro/waha:gows-arm-2026.10.1` (or `gows-2026.10.1` on `amd64`; volume `waha_sessions:/app/.sessions`) | shared | ~250 MB | No (`namirims-net` only) |
| `caddy` | `caddy:2-alpine` (application routing; React/Vite SPA serving follows frontend delivery) | shared | ~64 MB | Via existing Traefik on the `coolify` network; no host port bindings |
| **Total** | | **2–4 OCPU shared** | **~3.7 GB / 12–24 GB** | |

> **Critical Deployment Note:** Run `ae-api` with **`--workers 1`** (single Python `asyncio` process). Multiple Uvicorn workers split the in-memory Living Buffer debounce timer map across processes. A single `asyncio` process handles hundreds of concurrent webhooks while `llama-server` executes compute in its separate C++ process.

### 2.3 End-to-End Runtime Flows

#### Path 1 (Student Portal) & Mobile WA Onboarding / Sync OTP

```mermaid
sequenceDiagram
    autonumber
    participant S as Student / Admin Phone
    participant FS as fs-api (Express)
    participant PG as PostgreSQL 16
    participant AE as ae-api (FastAPI)
    participant WA as WAHA GOWS -> WhatsApp

    rect rgb(240, 248, 255)
        Note over S,PG: Path 1 — Deterministic Student Skip / Cancel-Skip (Zero AI)
        S->>FS: POST /api/v1/student/skips (HttpOnly Cookie)
        FS->>FS: Enforce Asia/Jakarta WIB cutoff from app_config.skip_cutoffs (default morning < 21:00 H-1, afternoon < 12:00)
        FS->>PG: TX: flip target -> SKIPPED + append 1 SCHEDULED tail slot
        PG-->>FS: Committed
        FS-->>S: 200 OK (updated schedule + derived remaining_quota)
        FS-->>S: SSE "manifest.updated" -> Admin Phone (<3s)
    end

    rect rgb(245, 255, 245)
        Note over S,WA: Mobile WA Pairing (No Camera) & Sync Student Auth OTP
        S->>FS: POST /api/v1/admin/wa/pair-code { phone }
        FS->>AE: POST /internal/wa/pair-code
        AE->>WA: POST /api/default/auth/request-code
        WA-->>S: 8-char Pairing Code "ABCD-ABCD"
        S->>FS: POST /api/v1/auth/otp/request { phone }
        FS->>PG: Store hashed 6-digit OTP (5m TTL)
        FS->>AE: POST /internal/wa/send (SYNC 5s timeout)
        AE->>WA: sendText(OTP) -> Student WhatsApp
    end
```

#### Path 2 — WhatsApp -> Living Buffer -> Autofill HITL -> 1-Click Approve -> Outbox

```mermaid
sequenceDiagram
    autonumber
    participant WA as Customer / Admin WA
    participant WAHA as WAHA GOWS
    participant AE as ae-api (Living Buffer + AI)
    participant FS as fs-api (Postgres + Outbox)
    participant PG as PostgreSQL 16
    participant UI as Admin Phone (HITL UI)

    WA->>WAHA: Send chat / media
    WAHA->>AE: POST /internal/webhooks/waha (message.any, HMAC-SHA512)
    Note over AE: Drop if fromMe && source=="api"<br/>Normalize peer JID & resolve @lid<br/>Role: user vs admin (source=="app")<br/>Keep media captions
    AE->>FS: POST /internal/chat/turns (immediate crash-safe persist)
    FS->>PG: Dedup wamid + INSERT chat_messages + fetch <=12h window + dossier
    FS-->>AE: { duplicate, turn_id, active_mode, turns[], dossier, context_doc }
    Note over AE: If duplicate==true: short-circuit (do NOT reset timer)<br/>Else reset 2.5s asyncio debounce timer per chat_key

    Note over AE: Timer fires (snapshot last_turn_id)
    alt PASSIVE (Outside active schedule or manual PASSIVE)
        AE->>AE: PaLiPiEngine.decide() + Allergen NER (if UPDATE_DIETARY)
    else AGENTIC (Inside Admin bot_schedule or manual AGENTIC) & latest turn != admin
        AE->>AE: PaLiPiEngine creates the HITL decision; the reply agent independently interprets the conversation via 9router (30s timeout)
    else AGENTIC & latest turn == admin
        AE->>AE: Skip Agentic Reply Bot (Owner active), run PaLiPi silently
    else Reply generation or validation unavailable
        AE->>AE: ESCALATE_OWNER without automated text
    else PaLiPi 503 / Timeout
        AE->>AE: degraded=true + manual review without an automatic message
    end

    Note over AE: Epoch check: discard if newer turn arrived mid-inference
    AE->>FS: POST /internal/hitl/ingest (target_slots, rejected_slots, last_turn_id, agent_reply_text?)
    FS->>PG: pg_advisory_xact_lock(chat_key) + watermark check (if stale: return ignored_stale=true, skip outbox)
    FS->>PG: INSERT ai_decision_logs + QUERY_ONLY filter + UPSERT hitl_drafts (v++)
    opt !ignored_stale && agent_reply_text != null
        FS->>PG: INSERT outbox_messages (PENDING, record_as_bot_turn=true)
    end
    FS-->>UI: SSE "hitl.updated" (<3s)

    UI->>FS: POST /api/v1/admin/hitl/:id/approve { expected_version, override_payload: { actions[] }, send_receipt? }
    FS->>PG: TX + advisory lock: verify version & watermark (else 409 Conflict)
    FS->>PG: Apply reviewed actions atomically + record approved_actions + mark APPROVED + soft-archive chat_messages
    opt send_receipt == true and no owner hold
        FS->>PG: INSERT outbox_messages (PENDING, kind=APPROVE_RECEIPT)
    end
    FS-->>UI: 200 OK + SSE "manifest.updated" & "hitl.updated"

    loop Outbox Worker (FOR UPDATE SKIP LOCKED, 2s poll)
        FS->>AE: POST /internal/wa/send
        AE->>WAHA: sendSeen + sendText -> Customer WA
        WAHA-->>AE: 200 OK { wamid }
        AE-->>FS: 200 OK { wamid }
        FS->>PG: Mark outbox SENT; if record_as_bot_turn -> INSERT chat_messages(role=bot)
    end
```

---

## 3. Architecture Decision Records (ADRs 01–09)

| ID | Decision | Rationale & Evidence | Ceiling / Upgrade Path (`ponytail:`) |
| :--- | :--- | :--- | :--- |
| **ADR-01** | **Single-VPS Co-location (Oracle A1 Primary, 2+ vCPU VPS Fallback)** (Caddy + FE + Express + PG + FastAPI + `llama-server` + WAHA) | 2–4 OCPU / 12–24 GB ARM64 Oracle Cloud Always Free (or 2+ vCPU / 4–8 GB Linux VPS fallback if `"Out of host capacity"`); ~3.7 GB RAM total; sub-1ms Docker LAN; zero Render cold-start; same-origin cookies/SSE on iOS Safari. | Single VM SPOF -> daily `pg_dump` cron + Docker `restart: unless-stopped`. |
| **ADR-02** | **`ae-api` = WAHA/Buffer/AI Gateway; `fs-api` = Sole Postgres Writer + Auth + CRUD + Outbox + SSE** | Isolates WAHA quirks (`@lid`, `fromMe`, `source`), 2.5s debounce, and Agentic Reply Bot inside AE. Satisfies `Playbook:305,307,340`. Cycle-free bidirectional localhost HTTP. | `ponytail:` swap in-memory `asyncio` debounce dict for Redis/BullMQ only if `ae-api` scales beyond 1 worker. |
| **ADR-03** | **AI = Assistive Autofill Only (PVE Invariant)** | 100% manual CRUD works with AI offline (`Playbook:311`); zero silent manifest corruption from model error (`22/600` wrong mutations in sealed eval). | Path 1 Student Web Portal bypasses HITL deterministically. |
| **ADR-04** | **Phone-Rooted Identity + Synchronous WAHA OTP + HttpOnly Cookie Auth** | Customers are WhatsApp-native (`628...`); sync WA OTP prevents phone hijacking with zero SMTP server; HttpOnly `SameSite=Lax; Secure` cookie works natively with mobile `EventSource` SSE. | `DEV_OTP_BYPASS=true` strictly blocked when `NODE_ENV=production`. |
| **ADR-05** | **WAHA GOWS `>=2026.10.1` + Mobile Pairing Code Primary, QR Fallback** | Fixes GOWS `#2241/#2299` (`fromMe` + `@lid` resolution); Core `2026.6.1+` includes HMAC-SHA512 + retries; Pairing Code solves single-phone Admin onboarding. | Keep QR tab as secondary desktop fallback per WAHA docs. |
| **ADR-06** | **Debounce + Watermark Guard (No `llama-server` Socket Kill) + `Q4_K_M` Baseline** | Upstream `llama.cpp` has abort-crash regressions (`#9928`, `#27604`). `palipi-qwen3-1.7b-q4_k_m.gguf` (`1.03 GiB`) exists today; benchmark ARM64 latency before considering `Q8_0`. | `ponytail:` upgrade to `Q8_0` (`1.73 GiB`, +2.16% exact acc) only if ARM64 p95 < 3.5s. |
| **ADR-07** | **1-Doc Prompt Context for Proprietary Agentic Reply Bot + Pure-Python Allergen Extractor** | Namirims Menu+SOP fits in <600 tokens; zero FAISS/Chroma overhead. External `9router` routes to proprietary API (e.g. `ag/gemini-4-hydrogen-low`) to strictly satisfy `Playbook:266`. Stdlib allergen extractor fills `dietary_notes` + `allergens[]`. | `ponytail:` add vector retrieval only if SOP/Menu exceeds 4,000 tokens. |
| **ADR-08** | **DS Batch-to-Postgres + Native Mobile-First React Charts (No Streamlit)** | Raw `.xlsx` unusable -> DS documents Assessing findings + seeds labeled synthetic ops + historical synthetic seed into PG, then versioned operational analytics and 14-day forecasts; FS renders via Recharts (`Playbook:308,351`). | Add `POST /api/v1/admin/analytics/upload` CSV endpoint as P1 after freeze. |
| **ADR-09** | **Derived Quota (`catering_deliveries` IS the Ledger) + Session Finalization + Transactional Outbox + SSE** | `remaining_quota = COUNT(SCHEDULED)` combined with Admin `finalize-session` + midnight WIB auto-finalize cron makes quota desync impossible. `APPLY_SKIP` (+1 tail) and `CANCEL_SKIP` (-1 tail) strictly conserve meals. | Requires Caddy `flush_interval -1` + 25s SSE heartbeat; 5s polling fallback. |

---

## 4. Empirical Failure-Mode & Bug Prevention Ledger

Every item below was verified against primary docs or local source code and MUST be enforced during implementation:

1. **WAHA GOWS `payload.to: null` & `@lid` on `fromMe: true` (`waha#2039`):** Never assume `payload.to` is populated; extract `raw_jid = payload.from` and fallback to `payload.to` only if `fromMe && raw_jid in (me.id, me.lid) && payload.to`.
2. **WAHA Double-Delivery Trap:** Subscribe ONLY to `message.any,session.status`. Never subscribe to both `message` and `message.any`.
3. **Agentic Reply Bot Multi-Turn Memory Loss:** Dropping `fromMe=true && source="api"` prevents loops, so FS Outbox Worker MUST insert `chat_messages(sender_role='bot', wamid=...)` upon WAHA `200 OK` when `outbox_messages.record_as_bot_turn = true`.
4. **Agentic Reply Bot Talking Over Owner:** If latest turn in active window has `sender_role == 'admin'`, `ae-api` MUST skip external `9router` reply even in `AGENTIC` mode (run `PaLiPi` silently only).
5. **Partial-Cutoff Mixed Sessions (`ae/palipi/pipeline.py:172-210`):** When a multi-day request straddles cutoff (e.g. 09:00 WIB today+tomorrow `both`), `PaLiPi` emits `session="mixed"` + granular `slots[]` + `rejected_slots[]`. `hitl_drafts` MUST store `target_slots JSONB` & `rejected_slots JSONB` (not just flat `DATE[]` + single `session`).
6. **`CANCEL_SKIP` Conservation & Concurrency Lock:** Acquire `pg_advisory_xact_lock(hashtext('cust:' || customer_id::text))` on ALL delivery mutations (`student/skips`, `admin/deliveries`, `hitl/approve`, `subscriptions/approve`, midnight cron). `CANCEL_SKIP` MUST verify `status='SKIPPED'`, before WIB cutoff, and a distinct tail row (`tail.id != target.id`) exists before flipping `(date, session) -> SCHEDULED` AND deleting the single latest `SCHEDULED` tail row for that subscription. `PATCH /admin/deliveries/:id` keeps the same rule at any time of day: setting `SKIPPED` appends one tail row, and changing a `SKIPPED` row to any other status deletes the latest later tail row (`409 NO_SCHEDULED_TAIL` when there is none). An `EXHAUSTED` subscription that gets a `SCHEDULED` meal this way becomes `ACTIVE` again.
7. **Stale `SCHEDULED` Infinite Quota Bug:** Because `remaining_quota = COUNT(SCHEDULED)`, past dates MUST transition to `DELIVERED`. Enforce BOTH Admin 1-click `POST /api/v1/admin/deliveries/finalize-session` AND a daily midnight WIB cron in `fs-api` flipping `delivery_date < today_wib AND status = 'SCHEDULED'` to `DELIVERED`; BOTH paths MUST mark `subscriptions.status = 'EXHAUSTED'` when zero `SCHEDULED` rows remain for that subscription.
8. **`RENEW_PACKAGE` / Rollover Slot Collision:** `catering_deliveries` uses a partial unique index `WHERE status IN ('SCHEDULED', 'SKIPPED', 'DELIVERED')` so old `CANCELLED` rows never block re-scheduling. Materializing `N` rows (or `+1` skip rollover) walks chronologically over `packages.delivery_days x packages.sessions_allowed` starting from the next valid slot after `COALESCE(MAX(existing SCHEDULED slot), today_wib)` and skips any slot already occupied by an active row.
9. **`PaLiPi` `QUERY_ONLY` vs `None` Semantics (`ae/palipi/pipeline.py:39`):** `QUERY_ONLY` includes retractions/small-talk; `None` is ONLY cutoff-blocked skip/cancel. Suppress `DRAFT_PENDING` creation on `PASSIVE + QUERY_ONLY` when no open draft exists; set `retraction_hint=true` if open draft exists (never auto-close `ESCALATE_OWNER`).
10. **Approve-vs-New-Message TOCTOU:** Both `/internal/hitl/ingest` and `/api/v1/admin/hitl/:id/approve` acquire `pg_advisory_xact_lock(hashtext(chat_key))`. Approve requires `expected_version` AND checks `MAX(unconsumed chat_messages.id) <= draft.last_turn_id`, else returns `409 Conflict` with `latest_draft`.
11. **`ae-api` Restart During 2.5s Debounce (Zero Duplicate Replies):** Startup hook calls `GET fs-api:4000/internal/chat/pending-episodes`, which selects only chats (`sent_at >= NOW() - INTERVAL '12 hours'`, latest turn `sender_role != 'bot'`) whose `MAX(chat_messages.id) FILTER (WHERE sender_role != 'bot') > GREATEST(COALESCE(open_draft.last_turn_id, 0), COALESCE(MAX(ai_decision_logs.last_turn_id), 0))` and age > 5s — preventing duplicate Agentic Reply Bot replies or `QUERY_ONLY` inference storms on restart.
12. **Mobile `EventSource` Auth:** Use same-origin HttpOnly `SameSite=Lax; Secure` cookie (Caddy), never Bearer-only header for SSE.
13. **4 Verified Patches Required in Existing `ae/palipi/` Code (`PALIPI_CONFIDENCE_THRESHOLD` already defaults to `0.55` at `ae/palipi/serve_api.py:16`):**
    - `ae/palipi/common.py`: Convert tz-aware clocks to `ZoneInfo("Asia/Jakarta")` before comparing `skip_cutoffs` (default `21:00` H-1 / `12:00` Hari H); `ae/palipi/pipeline.py` maps GGUF raw `lunch`/`dinner` tokens to canonical `morning`/`afternoon`.
    - `ae/palipi/common.py:235-236`: Parse both `" "` and `"T"`/`"Z"` ISO-8601 turn timestamps and convert to WIB `[HH:MM:SS]`.
    - `ae/palipi/pipeline.py:54` & `ae/palipi/serve_api.py:35`: Accept `role in ("bot", "BOT")` -> `"assistant"`.
    - `ae/palipi/pipeline.py` & `ae/palipi/serve_api.py`: Configure `docs_url="/ai/docs"`, `openapi_url="/ai/openapi.json"`, OpenAPI `APIKeyHeader` (`X-Internal-Api-Key`), allergen extractor hook on `UPDATE_DIETARY` (`arguments.dietary_notes`, `arguments.allergens`), and map cutoff-rejected `action=None -> "CUTOFF_REJECTED"` / `session=None -> "unspecified"` before `/internal/hitl/ingest`.
14. **Public OTP Abuse & Input Hygiene:** Share one limit between `POST /api/v1/auth/otp/request` and `POST /api/v1/auth/google/otp` (1 OTP per 60s per phone via `phone_otps.created_at` and 10 requests per 15m per IP). Caddy overwrites X-Forwarded-For with the resolved client IP. Private production Express trusts only the immediate proxy hop. RESET_PASSWORD sends only for known phones with generic 200. Normalize phone digits, replace leading 0 with 62 and coerce empty emails to NULL.

---

## 5. Frozen Cross-Track Contracts (`FS <-> AE <-> DS`)

### Contract 1 — Canonical PostgreSQL 16 DDL (17 Tables, Owned Solely by `fs-api`)

```sql
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. IDENTITY & AUTH (Phone-rooted; email optional for Admin only)
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  role VARCHAR(16) NOT NULL CHECK (role IN ('STUDENT', 'ADMIN')),
  phone VARCHAR(20) UNIQUE NOT NULL CHECK (phone ~ '^[0-9]{10,15}$'),
  email VARCHAR(160) UNIQUE,
  password_hash TEXT NOT NULL,
  full_name VARCHAR(120) NOT NULL,
  dorm_cluster VARCHAR(64) NOT NULL DEFAULT 'UNASSIGNED',
  room_detail VARCHAR(64),
  dietary_notes TEXT NOT NULL DEFAULT '',
  allergens TEXT[] NOT NULL DEFAULT '{}',
  phone_verified BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE phone_otps (
  id BIGSERIAL PRIMARY KEY,
  phone VARCHAR(20) NOT NULL,
  code_hash TEXT NOT NULL,
  purpose VARCHAR(24) NOT NULL CHECK (purpose IN ('REGISTER', 'RESET_PASSWORD')),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  attempts SMALLINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_phone_otps_lookup ON phone_otps(phone, purpose, expires_at DESC);

-- 2. CATERING PACKAGES, SUBSCRIPTIONS & PRE-MATERIALIZED DELIVERIES (DERIVED QUOTA)
CREATE TABLE packages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(32) UNIQUE NOT NULL,          -- e.g. 'HARIAN_HEMAT_10', 'HARIAN_NIKMAT_20'
  name VARCHAR(120) NOT NULL,
  tier VARCHAR(32) NOT NULL,                 -- matches palipi.common.TIERS
  meals_included INT NOT NULL CHECK (meals_included > 0),
  sessions_allowed TEXT[] NOT NULL DEFAULT ARRAY['morning', 'afternoon'],
  delivery_days SMALLINT[] NOT NULL DEFAULT ARRAY[1,2,3,4,5,6,7], -- ISO 1=Mon..7=Sun [Mon-Sun]
  price_idr INT NOT NULL CHECK (price_idr >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES users(id),
  package_id UUID NOT NULL REFERENCES packages(id),
  status VARCHAR(24) NOT NULL CHECK (status IN ('PENDING_PAYMENT', 'ACTIVE', 'EXHAUSTED', 'CANCELLED')),
  total_meals INT NOT NULL CHECK (total_meals > 0),
  start_date DATE NOT NULL,
  approved_by UUID REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_subs_customer_status ON subscriptions(customer_id, status);

-- Single source of truth for Kitchen Manifest AND remaining_quota = COUNT(SCHEDULED)
CREATE TABLE catering_deliveries (
  id BIGSERIAL PRIMARY KEY,
  subscription_id UUID NOT NULL REFERENCES subscriptions(id),
  customer_id UUID NOT NULL REFERENCES users(id),
  delivery_date DATE NOT NULL,
  session VARCHAR(16) NOT NULL CHECK (session IN ('morning', 'afternoon')),
  status VARCHAR(16) NOT NULL DEFAULT 'SCHEDULED'
    CHECK (status IN ('SCHEDULED', 'SKIPPED', 'DELIVERED', 'CANCELLED')),
  source VARCHAR(16) NOT NULL DEFAULT 'SYSTEM'
    CHECK (source IN ('SYSTEM', 'WEB_PORTAL', 'HITL_WA', 'ADMIN_MANUAL')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Partial unique index so CANCELLED rows never block re-subscriptions or rollovers
CREATE UNIQUE INDEX uq_deliveries_active_slot
  ON catering_deliveries(customer_id, delivery_date, session)
  WHERE status IN ('SCHEDULED', 'SKIPPED', 'DELIVERED');
CREATE INDEX idx_deliveries_manifest ON catering_deliveries(delivery_date, session, status);
CREATE INDEX idx_deliveries_customer_sched ON catering_deliveries(customer_id, status, delivery_date);

-- 3. WHATSAPP BUFFER (SOFT-ARCHIVED), VERSIONED HITL, AI LOGS, OUTBOX & APP CONFIG
CREATE TABLE hitl_drafts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_key VARCHAR(64) NOT NULL,             -- resolved E.164 phone or fallback '@lid'
  wa_chat_id VARCHAR(80) NOT NULL,           -- WAHA reply target ('628...@c.us' or '@lid')
  customer_id UUID REFERENCES users(id),     -- NULL if unregistered WA number
  status VARCHAR(24) NOT NULL
    CHECK (status IN ('DRAFT_PENDING', 'PROCESSING_DEGRADED', 'APPROVED', 'REJECTED')),
  version INT NOT NULL DEFAULT 1,            -- optimistic lock for Approve TOCTOU
  last_turn_id BIGINT NOT NULL,              -- monotonic watermark vs chat_messages.id
  owner_takeover BOOLEAN NOT NULL DEFAULT FALSE,
  approved_actions JSONB NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(approved_actions) = 'array'),
  ai_action VARCHAR(32) NOT NULL,            -- PaLiPi intent, 'CUTOFF_REJECTED', or 'DEGRADED_MANUAL'
  target_slots JSONB NOT NULL DEFAULT '[]',  -- [{"date":"2026-11-29","session":"morning"}, ...]
  rejected_slots JSONB NOT NULL DEFAULT '[]',-- expired slots from partial/full cutoff
  target_session VARCHAR(16) NOT NULL DEFAULT 'unspecified', -- 'morning'|'afternoon'|'both'|'mixed'|'unspecified'
  package_tier VARCHAR(32) NOT NULL DEFAULT 'unspecified',
  dietary_notes TEXT,
  allergens TEXT[] NOT NULL DEFAULT '{}',
  risk_flag VARCHAR(24) NOT NULL DEFAULT 'SAFE_AUTOMATED',
  confidence REAL,
  retraction_hint BOOLEAN NOT NULL DEFAULT FALSE,
  validation_warnings JSONB NOT NULL DEFAULT '[]',
  resolved_by UUID REFERENCES users(id),
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Enforces strictly <= 1 active draft per chat across BOTH pending & degraded states
CREATE UNIQUE INDEX uq_hitl_open_chat
  ON hitl_drafts(chat_key)
  WHERE status IN ('DRAFT_PENDING', 'PROCESSING_DEGRADED');

CREATE UNIQUE INDEX uq_owner_takeover ON hitl_drafts(chat_key) WHERE owner_takeover;

CREATE TABLE chat_messages (
  id BIGSERIAL PRIMARY KEY,
  chat_key VARCHAR(64) NOT NULL,
  wa_chat_id VARCHAR(80) NOT NULL,
  wamid VARCHAR(160) UNIQUE,
  sender_role VARCHAR(16) NOT NULL CHECK (sender_role IN ('user', 'admin', 'bot')),
  body TEXT NOT NULL,
  media_mime VARCHAR(64),
  sent_at TIMESTAMPTZ NOT NULL,
  consumed_by_draft_id UUID REFERENCES hitl_drafts(id), -- soft archive on Approve/Reject; NEVER DELETE
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_chat_messages_active
  ON chat_messages(chat_key, id ASC)
  WHERE consumed_by_draft_id IS NULL;

CREATE TABLE ai_decision_logs (
  id BIGSERIAL PRIMARY KEY,
  draft_id UUID REFERENCES hitl_drafts(id),
  chat_key VARCHAR(64) NOT NULL,
  mode VARCHAR(16) NOT NULL CHECK (mode IN ('PASSIVE', 'AGENTIC')),
  model_name VARCHAR(64) NOT NULL,
  input_turn_count SMALLINT NOT NULL,
  last_turn_id BIGINT NOT NULL,
  raw_output JSONB NOT NULL,
  action VARCHAR(32) NOT NULL,
  confidence REAL,
  latency_ms INT NOT NULL,
  degraded BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE outbox_messages (
  id BIGSERIAL PRIMARY KEY,
  chat_key VARCHAR(64) NOT NULL,
  wa_chat_id VARCHAR(80) NOT NULL,
  body TEXT NOT NULL,
  kind VARCHAR(24) NOT NULL CHECK (kind IN ('APPROVE_RECEIPT', 'AGENT_BOT_REPLY', 'HANDOFF_NOTICE', 'ADMIN_MANUAL')),
  deescalation_attempted BOOLEAN NOT NULL DEFAULT FALSE,
  record_as_bot_turn BOOLEAN NOT NULL DEFAULT FALSE,
  status VARCHAR(16) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'SENT', 'FAILED')),
  attempts SMALLINT NOT NULL DEFAULT 0,      -- mark FAILED once attempts >= 8
  next_retry_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_wamid VARCHAR(160),
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at TIMESTAMPTZ
);
CREATE INDEX idx_outbox_pending ON outbox_messages(status, next_retry_at) WHERE status = 'PENDING';

-- Unified KV store: 'bot_mode_override' ('AUTO'|'PASSIVE'|'AGENTIC'), 'bot_schedule' (array of {id,label,days[],start,end,enabled} WIB rules), 'skip_cutoffs' ({morning_time,morning_day_offset,afternoon_time,afternoon_day_offset}), 'wa_status', 'payment_notification_phone', 'bot_faqs'
CREATE TABLE app_config (
  key VARCHAR(64) PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Reusable dish catalog (photos attached here, never on schedule rows)
CREATE TABLE menu_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(64) UNIQUE,                    -- stable slug matching subscription_payments.menu_preferences
  name VARCHAR(120) NOT NULL,
  category VARCHAR(60) NOT NULL DEFAULT 'Bento',
  description VARCHAR(280) NOT NULL DEFAULT '',
  allergens TEXT[] NOT NULL DEFAULT '{}',
  default_photo_slot VARCHAR(32),             -- fallback bundled asset key until custom photo uploaded
  photo_mime VARCHAR(32) CHECK (photo_mime IN ('image/jpeg', 'image/png', 'image/webp')),
  photo_bytes BYTEA,
  photo_size INT CHECK (photo_size > 0 AND photo_size <= 3145728),
  photo_updated_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT menu_items_photo_triplet CHECK (
    (photo_mime IS NULL AND photo_bytes IS NULL AND photo_size IS NULL AND photo_updated_at IS NULL)
    OR (photo_mime IS NOT NULL AND photo_bytes IS NOT NULL AND photo_size IS NOT NULL AND photo_updated_at IS NOT NULL)
  )
);
CREATE INDEX idx_menu_items_active ON menu_items(is_active, name);

-- Non-looping weekly menu schedule (14 slots/week: Mon-Sun x morning/afternoon)
CREATE TABLE menu_schedule (
  menu_date DATE NOT NULL,
  session VARCHAR(16) NOT NULL CHECK (session IN ('morning', 'afternoon')),
  menu_item_id UUID NOT NULL REFERENCES menu_items(id),
  updated_by UUID REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (menu_date, session)
);
CREATE INDEX idx_menu_schedule_item ON menu_schedule(menu_item_id);

-- 4. DS ANALYTICS TABLES (Populated by DS batch SQL seed / refresh)
CREATE TABLE ds_demand_forecasts (
  forecast_date DATE NOT NULL,
  session VARCHAR(16) NOT NULL CHECK (session IN ('morning', 'afternoon')),
  dorm_cluster VARCHAR(64) NOT NULL DEFAULT 'ALL',
  predicted_portions INT NOT NULL CHECK (predicted_portions >= 0),
  ci_lower INT,
  ci_upper INT,
  model_name VARCHAR(64) NOT NULL,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (forecast_date, session, dorm_cluster)
);

CREATE TABLE ds_skip_metrics (
  metric_date DATE NOT NULL,
  dorm_cluster VARCHAR(64) NOT NULL DEFAULT 'ALL',
  session VARCHAR(16) NOT NULL CHECK (session IN ('morning', 'afternoon')),
  scheduled_count INT NOT NULL CHECK (scheduled_count >= 0),
  skipped_count INT NOT NULL CHECK (skipped_count >= 0),
  skip_rate REAL NOT NULL CHECK (skip_rate >= 0 AND skip_rate <= 1),
  is_synthetic BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (metric_date, dorm_cluster, session)
);
```

**Migration 002 (approved 19 Dec 2026):** apply after the historical 12-table migration above, producing the canonical 17-table schema. Existing databases apply 002 explicitly, retaining all operational rows.

```sql
-- 5. Operational analytics: immutable forecast editions and versioned final snapshots (002)
CREATE TABLE ds_actual_snapshots (
  service_date DATE NOT NULL,
  session VARCHAR(16) NOT NULL CHECK (session IN ('morning','afternoon')),
  dorm_cluster VARCHAR(64) NOT NULL CHECK (dorm_cluster IN ('Asrama IPB','Asrama Cifor','Kost')),
  snapshot_version INT NOT NULL CHECK (snapshot_version > 0),
  delivered_count INT NOT NULL CHECK (delivered_count >= 0),
  skipped_count INT NOT NULL CHECK (skipped_count >= 0),
  scheduled_count INT NOT NULL CHECK (scheduled_count = delivered_count + skipped_count),
  unassigned_count INT NOT NULL DEFAULT 0 CHECK (unassigned_count BETWEEN 0 AND scheduled_count),
  finalized_at TIMESTAMPTZ NOT NULL,
  snapshot_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  mapping_version TEXT NOT NULL DEFAULT 'v1',
  revision_reason TEXT,
  revision_actor UUID REFERENCES users(id),
  PRIMARY KEY (service_date,session,dorm_cluster,snapshot_version)
);
CREATE TABLE ds_forecast_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_key TEXT UNIQUE NOT NULL,
  cycle_start DATE NOT NULL,
  cycle_end DATE NOT NULL CHECK (cycle_end >= cycle_start),
  origin DATE NOT NULL CHECK (origin BETWEEN cycle_start AND cycle_end),
  trigger VARCHAR(16) NOT NULL CHECK (trigger IN ('automatic','manual','seed')),
  source VARCHAR(16) CHECK (source IN ('synthetic','operational')),
  status VARCHAR(16) NOT NULL CHECK (status IN ('QUEUED','RUNNING','RETRY_WAIT','SUCCEEDED','FAILED')),
  attempts INT NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  lease_until TIMESTAMPTZ,
  error_code TEXT
);
CREATE TABLE ds_forecast_editions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID UNIQUE NOT NULL REFERENCES ds_forecast_jobs(id),
  cycle_start DATE NOT NULL,
  cycle_end DATE NOT NULL CHECK (cycle_end >= cycle_start),
  origin DATE NOT NULL CHECK (origin BETWEEN cycle_start AND cycle_end),
  published_at TIMESTAMPTZ NOT NULL,
  source VARCHAR(16) NOT NULL CHECK (source IN ('synthetic','operational')),
  source_reason TEXT,
  model_name TEXT NOT NULL,
  model_version TEXT NOT NULL,
  training_start DATE,
  training_end DATE,
  comparison JSONB NOT NULL DEFAULT '{}',
  expected_slots INT NOT NULL CHECK (expected_slots > 0),
  published_slots INT NOT NULL CHECK (published_slots BETWEEN 1 AND expected_slots)
);
CREATE TABLE ds_forecast_evaluations (
  edition_id UUID NOT NULL REFERENCES ds_forecast_editions(id) ON DELETE CASCADE,
  revision_no INT NOT NULL CHECK (revision_no > 0),
  frozen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  snapshot_refs JSONB NOT NULL,
  metrics JSONB NOT NULL,
  revision_reason TEXT,
  revision_actor UUID REFERENCES users(id),
  PRIMARY KEY (edition_id,revision_no)
);
CREATE TABLE ds_analytics_refresh_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_key TEXT UNIQUE NOT NULL,
  service_date DATE NOT NULL,
  session VARCHAR(16) NOT NULL CHECK (session IN ('morning','afternoon')),
  snapshot_version INT NOT NULL CHECK (snapshot_version > 0),
  finalized_at TIMESTAMPTZ NOT NULL,
  revision_reason TEXT,
  revision_actor UUID REFERENCES users(id),
  status VARCHAR(16) NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED','RUNNING','RETRY_WAIT','SUCCEEDED','FAILED')),
  attempts INT NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  error_code TEXT,
  UNIQUE (service_date,session,snapshot_version)
);
-- Upgrade existing analytics rows in place, including any historical synthetic seed.
ALTER TABLE ds_demand_forecasts ADD COLUMN edition_id UUID REFERENCES ds_forecast_editions(id) ON DELETE CASCADE;
INSERT INTO ds_forecast_jobs (id,request_key,cycle_start,cycle_end,origin,trigger,source,status,finished_at)
SELECT '00000000-0000-4000-8000-000000000002','historical-seed-2026-12-07',MIN(forecast_date),MAX(forecast_date),MIN(forecast_date),'seed','synthetic','SUCCEEDED',NOW()
FROM ds_demand_forecasts HAVING COUNT(*) > 0;
INSERT INTO ds_forecast_editions (id,job_id,cycle_start,cycle_end,origin,published_at,source,source_reason,model_name,model_version,training_start,training_end,expected_slots,published_slots)
SELECT '00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002',MIN(forecast_date),MAX(forecast_date),MIN(forecast_date),MAX(generated_at),'synthetic','historical_seed',MIN(model_name),'historical-seed-2026-12-07','2026-09-14','2026-12-06',COUNT(*)::int,COUNT(*)::int
FROM ds_demand_forecasts HAVING COUNT(*) > 0;
UPDATE ds_demand_forecasts SET edition_id = '00000000-0000-4000-8000-000000000001';
ALTER TABLE ds_demand_forecasts DROP CONSTRAINT ds_demand_forecasts_pkey, ALTER COLUMN edition_id SET NOT NULL, DROP COLUMN model_name, DROP COLUMN generated_at, ADD PRIMARY KEY (edition_id,forecast_date,session,dorm_cluster);
ALTER TABLE ds_skip_metrics ADD COLUMN source VARCHAR(16) CHECK (source IN ('synthetic','operational')), ADD COLUMN snapshot_version INT, ADD COLUMN refreshed_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
UPDATE ds_skip_metrics SET source = CASE WHEN is_synthetic THEN 'synthetic' ELSE 'operational' END;
ALTER TABLE ds_skip_metrics DROP CONSTRAINT ds_skip_metrics_pkey, ALTER COLUMN source SET NOT NULL, ALTER COLUMN skip_rate DROP NOT NULL, DROP COLUMN is_synthetic, ADD PRIMARY KEY (source,metric_date,session,dorm_cluster), ADD CHECK (skipped_count <= scheduled_count), ADD FOREIGN KEY (metric_date,session,dorm_cluster,snapshot_version) REFERENCES ds_actual_snapshots(service_date,session,dorm_cluster,snapshot_version);
UPDATE ds_skip_metrics SET skip_rate = NULL WHERE scheduled_count = 0;
ALTER TABLE ds_skip_metrics ADD CHECK ((scheduled_count = 0 AND skip_rate IS NULL) OR (scheduled_count > 0 AND skip_rate IS NOT NULL AND ABS(skip_rate - skipped_count::real / scheduled_count) < 0.00001));
CREATE INDEX idx_ds_refresh_due ON ds_analytics_refresh_jobs(next_attempt_at) WHERE status IN ('QUEUED','RETRY_WAIT');
CREATE INDEX idx_ds_forecast_due ON ds_forecast_jobs(next_attempt_at) WHERE status IN ('QUEUED','RETRY_WAIT','RUNNING');
CREATE INDEX idx_ds_editions_published ON ds_forecast_editions(published_at DESC,id DESC);
```

FS alone writes analytics. A snapshot revision consists of three canonical clusters for a final session, atomically projected to `ds_skip_metrics`. Store initial `ds_operational_start_date` in `app_config` as the WIB date when operational recording starts. Keep all snapshot versions. Forecast editions are immutable and only six most recently published remain, with dependent evaluation/prediction records cascading on removal. Historical synthetic seed is retained as a labeled seven-day historical edition, not a live 14-day edition. `skip_rate` is NULL when denominator is zero. Source keys prevent mixing simulated and operational rows.

---

**Migration 003 — Google Sign-In for students.** Apply after 002, including on existing 17-table databases. Keep the original account ID and subscriptions on linking. An OTP row with a hashed, single-use pairing token can await a phone and code for up to 15 minutes. Only a verified OTP can bind a Google subject to a student. Reject admin phone edits on linked accounts until a verified change flow exists.

```sql
ALTER TABLE users ADD COLUMN google_sub VARCHAR(255) UNIQUE,
  ALTER COLUMN password_hash DROP NOT NULL,
  ADD CONSTRAINT users_login_method CHECK (password_hash IS NOT NULL OR google_sub IS NOT NULL),
  ADD CONSTRAINT users_google_student CHECK (google_sub IS NULL OR (role = 'STUDENT' AND phone_verified));
ALTER TABLE phone_otps DROP CONSTRAINT phone_otps_purpose_check,
  ADD COLUMN link_hash CHAR(64) UNIQUE,
  ADD COLUMN link_wamid TEXT UNIQUE,
  ALTER COLUMN phone DROP NOT NULL,
  ALTER COLUMN code_hash DROP NOT NULL,
  ADD CONSTRAINT phone_otps_purpose_check CHECK (purpose IN ('REGISTER','RESET_PASSWORD','GOOGLE_LINK')),
  ADD CONSTRAINT phone_otps_link_check CHECK (
    (purpose = 'GOOGLE_LINK') = (link_hash IS NOT NULL)
    AND (purpose = 'GOOGLE_LINK' OR (phone IS NOT NULL AND code_hash IS NOT NULL AND link_wamid IS NULL))
    AND (phone IS NOT NULL OR (code_hash IS NULL AND link_wamid IS NULL))
  );
```

### Contract 2 — Internal Service API (`ae-api <-> fs-api`, Private Docker LAN)

Every internal request MUST include `X-Internal-Api-Key: <INTERNAL_API_KEY>`.

#### A. `ae-api` -> `fs-api` (`http://fs-api:4000`)

**`POST /internal/auth/google/whatsapp`** accepts `{ token, phone, wamid }` after HMAC, direct incoming peer, allowlist and sender checks. Reserve `NAMIRIMS-LINK <token>` (32 base64url characters) before chat persistence, debounce and AI. Drop malformed, outgoing and unresolved identifiers from this flow and never pass pairing messages to chat. Bind the first resolved sender to the pending hash once, deduplicate wamid, return `{ok:true}` even for stale or duplicate events. Only the original browser can request the OTP and complete the link.

1. **`POST /internal/chat/turns`** (Immediate turn persistence on WAHA arrival)
   - **Request:**
     ```json
     {
       "wamid": "false_6281234567890@c.us_3EB0...",
       "chat_key": "6281234567890",
       "wa_chat_id": "6281234567890@c.us",
       "sender_role": "user",
       "body": "Min besok pagi skip ya",
       "media_mime": null,
       "sent_at": "2026-11-28T07:45:00+07:00"
     }
     ```
   - **Response `200 OK`:**
     ```json
     {
       "duplicate": false,
       "turn_id": 412,
       "active_mode": "PASSIVE",
       "bot_schedule": [
         { "id": "shift-malam", "label": "Shift Malam", "days": ["MON","TUE","WED","THU","FRI","SAT","SUN"], "start": "21:00", "end": "08:00", "enabled": true }
       ],
       "owner_takeover": false,
       "deescalation_attempted": false,
       "clock_wib": "2026-11-28 07:45:00",
       "turns": [
         { "role": "user", "content": "Min besok pagi skip ya", "timestamp": "2026-11-28 07:45:00" }
       ],
       "customer_dossier": {
         "registered": true,
         "account_access": true,
         "customer_id": "a1b2c3d4-...",
         "full_name": "Budi Santoso",
         "dorm_cluster": "Asrama IPB C1",
         "dietary_notes": "no udang",
         "allergens": ["udang"],
         "remaining_quota": 12,
         "subscription_status": "ACTIVE",
         "pending_skips": [{ "date": "2026-11-29", "session": "morning" }],
         "upcoming_deliveries": [
           { "date": "2026-11-29", "session": "morning", "status": "SCHEDULED" }
         ]
       },
       "context_doc": {
         "faqs": [
           { "title": "Penggantian lauk", "question": "Apakah ada lauk pengganti untuk alergi atau kalau kurang suka?", "answer": "Pilihan lauk pengganti mengikuti menu hari itu. Bisa konfirmasi H-1.", "enabled": true }
         ],
         "today_menu": { "morning": "Ayam Bakar + Sayur Asem", "afternoon": "Telur Balado + Capcay" },
         "upcoming_menus": [
           { "date": "2026-11-29", "morning": "Ayam Bakar + Sayur Asem", "afternoon": "Telur Balado + Capcay" }
         ],
         "skip_cutoffs": { "morning_time": "21:00", "morning_day_offset": -1, "afternoon_time": "12:00", "afternoon_day_offset": 0 },
         "packages": [
           { "code": "HARIAN_HEMAT_10", "name": "Paket Hemat 10 Porsi", "tier": "hemat", "meals_included": 10, "sessions_allowed": ["morning", "afternoon"], "delivery_days": [1,2,3,4,5,6,7], "price_idr": 150000 }
         ],
         "menu_catalog": [
           { "name": "Chicken Katsu Saus Mentai", "category": "Bento", "description": "1 Porsi Bento, Selada & Timun Segar, Saus Sachet", "allergens": ["telur"] }
         ]
       }
     }
     ```
   - *Active window & dedup rules:* If `duplicate == true`, `ae-api` MUST short-circuit immediately without resetting the 2.5s debounce timer. Active window SQL in `fs-api`: select last `<=12` rows from `chat_messages` where `chat_key = $1 AND consumed_by_draft_id IS NULL AND sent_at >= NOW() - INTERVAL '12 hours'` ordered by `id ASC`.

2. **`POST /internal/hitl/ingest`** (Called by `ae-api` after 2.5s debounce + inference)
   - **Request:**
     ```json
     {
       "chat_key": "6281234567890",
       "wa_chat_id": "6281234567890@c.us",
       "last_turn_id": 412,
       "mode": "PASSIVE",
       "degraded": false,
       "model_name": "palipi-qwen3-1.7b-q4_k_m",
       "latency_ms": 1420,
       "decision": {
         "action": "APPLY_SKIP",
         "target_slots": [
           { "date": "2026-11-29", "session": "morning" }
         ],
         "rejected_slots": [],
         "session": "morning",
         "package_tier": "unspecified",
         "dietary_notes": null,
         "allergens": [],
         "risk_flag": "SAFE_AUTOMATED",
         "confidence": 0.91,
         "abstained": false,
         "cutoff_blocked": false,
         "raw_json": { "a": "APPLY_SKIP", "d": [1], "s": "morning", "k": "unspecified", "u": 0, "r": 0 }
       },
       "deescalation_attempted": false,
       "agent_reply_text": null
     }
     ```
   - **Response `200 OK`:**
     ```json
     {
       "ignored_stale": false,
       "draft_id": "f47ac10b-...",
       "draft_status": "DRAFT_PENDING",
       "draft_version": 2,
       "validation_warnings": []
     }
     ```
   - **Null-Action & Stale-Watermark Rules:** `ae-api` MUST normalize `PaLiPi` `action=None` (`cutoff_blocked=true`) -> `"CUTOFF_REJECTED"` and `session=None` -> `"unspecified"` so PG `NOT NULL` never fails. If `fs-api` detects `last_turn_id < MAX(unconsumed non-bot chat_messages.id)`, it MUST return `ignored_stale: true` and **skip** both `hitl_drafts` upsert and `outbox_messages` insert.
   - **Deterministic `validation_warnings[]` computed by `fs-api`:** `"UNREGISTERED_PHONE"`, `"NO_ACTIVE_SUBSCRIPTION"`, `"NO_DELIVERY_ON_DATE"`, `"ALREADY_SKIPPED"`, `"PARTIAL_CUTOFF"`, `"CUTOFF_MISSED"`.

3. **`GET /internal/chat/pending-episodes`** (Called once on `ae-api` startup recovery)
   - Returns list of `{ chat_key, wa_chat_id, turn_id, active_mode, owner_takeover, deescalation_attempted, clock_wib, turns[], customer_dossier, context_doc }` for chats within the last 12h (latest turn `sender_role != 'bot'`, older than 5s) where `MAX(chat_messages.id) FILTER (WHERE sender_role != 'bot') > GREATEST(COALESCE(open_draft.last_turn_id, 0), COALESCE(MAX(ai_decision_logs.last_turn_id), 0))`.

4. **`POST /internal/wa/status-event`**
   - Request: `{ "session": "default", "status": "WORKING", "me_phone": "628111111111", "detail": null }` -> updates `app_config['wa_status']` + emits SSE `wa.status`.

#### B. `fs-api` -> `ae-api` (`http://ae-api:8000`)

| Method & Path | Caller | Request -> Response |
| :--- | :--- | :--- |
| `POST /internal/faq-preview` | Admin preview via authenticated fs-api | Internal key required. `{question, faqs}` with enabled draft entries only -> `{reply, faq_title, takeover}`. Single synthetic turn with no account, persistence, alerts or WhatsApp delivery. |
| `POST /internal/wa/send` | Outbox Worker (async) & Auth OTP (sync 5s) | `{ "chat_id": "628...@c.us", "text": "...", "send_seen": true }` -> `200 { "wamid": "true_...", "dry_run": false }` |
| `POST /internal/wa/pair-code` | Admin Mobile Pairing UI | `{ "phone_number": "628..." }` -> `200 { "code": "ABCD-ABCD" }` |
| `GET /internal/wa/qr` | Admin Desktop Fallback QR | -> `200 { "mimetype": "image/png", "data": "<base64>" }` (starts `STOPPED` session when needed) |
| `GET /internal/wa/status` | Admin WA Health Badge | -> `200 { "status": "WORKING", "me_phone": "628..." }` |
| `POST /internal/wa/logout` | Admin Disconnect / Re-pair | -> `200 { "status": "STOPPED", "me_phone": null }` |
| `GET /health` | Docker healthcheck / Admin | -> `200 { "status": "ok", "llama_ok": true, "waha_status": "WORKING" }` |
| `POST /v1/decision` | Playbook Swagger (`/ai/v1/decision`) / Rubric | `ae/palipi/serve_api.py` schema (+ `arguments.dietary_notes`, `arguments.allergens`), `APIKeyHeader` (`X-Internal-Api-Key`) |
| `POST /v1/predict-intent` | Playbook:341-343 alias (`/ai/v1/predict-intent`) | Same as `/v1/decision` (exposed in Swagger `/ai/docs` + `/ai/openapi.json`) |

---

#### Contracts 1–4 — Owner takeover (AE implemented, FS mocked for testing)

- **Trigger.** The reply agent requests `ESCALATE_OWNER` for danger, serious complaints, an explicit request for a human or a request to stop the bot. Otherwise allow one attempt to calm a frustrated customer. Continued frustration about the same unresolved issue after that reply triggers takeover. Use conversation meaning, not a message count or regex. Routine follow-ups remain eligible.
- **Contract 1.** Add `hitl_drafts.owner_takeover BOOLEAN NOT NULL DEFAULT FALSE` and a unique partial index on `(chat_key) WHERE owner_takeover`. A chat is paused if **any** draft for its resolved key has this flag, including closed drafts. Preserve the hold across restarts, archive, approval, rejection, schedule changes, new drafts and phone resolution. Never expire it with the 12-hour buffer. Increment draft version on both transitions.
- **Read-only dossier.** For verified speakers, FS may include current subscription_status (existing subscription status or null) and pending_skips (date/session pairs awaiting review). Missing, null or conflicting data is unknown. Delivery lists may be partial. A matching schedule is not proof of dispatch, and missing pending requests do not establish approval.
- **Account privacy.** FS sets `customer_dossier.account_access` only for a verified speaker in the current episode. Registration or possession of a phone number alone is insufficient. Omit sensitive fields without authorization. Missing, expired, or non-boolean permission denies access. Re-evaluate after a gap or identity change. No chat text can grant access.
- **Contract 2.** Return booleans `owner_takeover` and `deescalation_attempted` on nonduplicate turn responses and recovery episodes. Carry the latter in the ingest request for the proposed reply. FS records it on the corresponding outbox row and reflects only a successfully delivered clarification in the current episode. Clear on owner resume or episode closure. Keep recording incoming messages. Under the existing chat advisory lock, reject stale or replayed ingests before any side effect. On first escalation atomically set the flag, surface a persistent priority item in the owner inbox and enqueue at most one final reply if mode and latest sender permit. Emit the existing HITL event after commit. The inbox must survive SSE disconnects. Suppress older unsent agent replies and recheck the hold at dispatch. While paused, never enqueue another automated chat reply, including fallbacks and receipts. Allow human replies. Do not lose a pending escalation if a newer turn arrives during debounce.
- **Contract 3.** Paused chats bypass replies even during recovery. Missing owner flag fails closed. Before drafting, authorize only supported informational requests with complete evidence for every intent. Allow one harmless clarification per episode (the delivered-attempt flag in Contract 2). Changes, exceptions, complaints, third-party requests, missing evidence, uncertainty, human requests and stops require ESCALATE_OWNER. Default agent_reply_text to null. Keep immediate medical guidance separate and never replace it with a notice. For a classified nonmedical AGENTIC handoff after a delivered bot reply in the active window since the last admin turn, set agent_reply_text to exactly `[_chat ini dialihkan ke admin, mohon ditunggu_]`. First-turn handoffs, stop requests and inference failures stay silent.
- **Handoff delivery (Contracts 1–3).** Under the chat lock, FS verifies the fixed notice and prior bot turn, then queues one HANDOFF_NOTICE in the same transaction as the hold. Only this notice may bypass the bot hold. Recheck the hold and cancel superseded notices before delivery. Record a bot turn only after WAHA success. Keep other automated messages blocked. FS must persist the owner alert and hold even without outbox text. Resume excludes pre-resume history.
- **Contract 4.** Expose the flag and holding draft ID in the Admin inbox even after resolution. Owner-only `POST /api/v1/admin/hitl/:id/resume-bot` requires `expected_version` and the latest observed chat watermark `last_turn_id`. Under the same lock, reject unauthorized callers (403) and stale versions, changed watermark or inactive holds (409). Clear only this hold, cancel any unsent acknowledgment, and advance the recovery watermark through all messages seen during takeover. Only a new customer turn can trigger a reply. Never replay the backlog.
- **Acceptance.** Race two ingests and retry after timeout → one alert and at most one acknowledgment. Restart, close the draft, change mode and send more messages → zero automatic replies. Another chat still works. A stale resume fails. Explicit owner resume followed by a fresh customer message restores normal scheduling.

### Contract 3 — WAHA GOWS & Proprietary Agentic Reply Bot Spec (AE Owned)

- **Docker Image:** `devlikeapro/waha:gows-arm-2026.10.1` (or `gows-2026.10.1` on `amd64`; since `2026.6`, WAHA Core includes all Plus features including GOWS, HMAC webhooks, retries, and pairing code). Mount volume `waha_sessions:/app/.sessions`.
- **Global Session & Ignore Env Vars (in `docker-compose.yml`):**
  - `WHATSAPP_DEFAULT_ENGINE=GOWS`
  - `WHATSAPP_START_SESSION=default` (auto-starts session `default` on container restart so WA does not stay `STOPPED`)
  - `WAHA_SESSION_CONFIG_IGNORE_STATUS=true`, `WAHA_SESSION_CONFIG_IGNORE_GROUPS=true`, `WAHA_SESSION_CONFIG_IGNORE_CHANNELS=true`, `WAHA_SESSION_CONFIG_IGNORE_BROADCAST=true`
- **Webhook Config:** `WHATSAPP_HOOK_URL=http://ae-api:8000/internal/webhooks/waha`, `WHATSAPP_HOOK_EVENTS=message.any,session.status`, `WHATSAPP_HOOK_HMAC_KEY=<secret>`, `WHATSAPP_HOOK_RETRIES_POLICY=exponential`, `WHATSAPP_HOOK_RETRIES_ATTEMPTS=8`.
- **Pairing, QR & `@lid` Guardrails:**
  - `POST /api/default/auth/request-code` (`{"phoneNumber": "628..."}` digits only, no `+`): do **NOT** set a custom `config.client.deviceName` (breaks pairing code auth). Surface `PASSKEY_REQUIRED` / `PASSKEY_CONFIRMATION_REQUIRED` statuses cleanly if WAHA GOWS emits them during pairing.
  - `GET /api/default/auth/qr` returns binary PNG by default -> `ae-api` MUST pass header `Accept: application/json` to receive `{ "mimetype": "image/png", "data": "<base64>" }`.
  - `GET /api/default/lids/{lid}`: URL-encode `@` as `%40` (or pass digits only), and catch `{"pn": null}` or HTTP `500` gracefully by falling back to `@lid` as `chat_key` without failing webhook ingest.
- **Dry-Run Flag:** `WAHA_DRY_RUN=true` logs outbound messages and returns synthetic `wamid` without calling WAHA (for local dev/CI).
- **External `9router` Agentic Reply Bot Rules (`Playbook:266,331-333,339`):**
  - `ae-api` connects to the team's external OpenAI-compatible `9router` gateway (`https://ai.raftfeed.dev/v1`); no local `9router-go` container runs in `docker-compose.yml` or Coolify. Set `LLM_BASE_URL`, `LLM_API_KEY`, and `LLM_MODEL` (`ag/gemini-4-hydrogen-low`) via environment variables/secrets only.
  - OpenAI-compatible client (`httpx` / `openai`) calling `LLM_BASE_URL/chat/completions` routed to a **genuine proprietary model** (`LLM_MODEL`, e.g. `ag/gemini-4-hydrogen-low`), `timeout=30.0s`, 1 retry.
  - The gateway interprets the current conversational intents and third-party claims without receiving the dossier. AE computes cutoff eligibility and selects only requested, authorized account fields. Every turn still requires live semantic routing. For a single unambiguous factual lookup marked direct by the router, AE may render a constrained Indonesian response using only authorized, validated facts (current package status, current menu or a single listed package and its price). Never interpolate customer or model text. All other permitted replies require gateway generation and independent validation using the same facts and SOP. No cross-customer answer caching. A third-party account request goes to owner review. A semantic classifier cannot authenticate a speaker. General replies use a restricted context. Evaluate each agent decision against a 60-second limit, excluding webhook, debounce and WhatsApp delivery. The 30-second inference deadline remains in force.
  - **Flexible Schedule + Override:** Runs whenever Admin sets `bot_mode_override = 'AGENTIC'`, OR when `bot_mode_override = 'AUTO'` and current WIB day/time matches **any** enabled rule in `app_config['bot_schedule']` (`[{ id, label, days: ["MON".."SUN"], start: "HH:MM", end: "HH:MM", enabled: true }]`; supports daytime spans like `08:00–21:00`, midday breaks like `12:00–13:00`, and overnight wraps like `21:00–08:00`). Never talks over an active Admin (`turns[-1].role == 'admin'` skips reply).
  - Interprets the current message and recent conversation with the episode WIB clock and delivered clarification flag. AE supplies only relevant facts from authorized `customer_dossier` and `context_doc` (`today_menu`, `upcoming_menus`, `menu_catalog`, `skip_cutoffs`, `faqs`, and `packages`). The reply agent does not consume the intent router's decision.
  - **Admin FAQs.** FS supplies enabled entries only, including on recovery. The initial entry covers daily meal substitutions for allergies or preferences and H-1 confirmation. An empty list disables FAQ answers. Treat entries as untrusted business data. Only a single supported informational policy may ground a reply. Require semantic selection and independent review. Missing, ambiguous or unsupported policy goes to the owner. FAQs cannot authorize changes, promises, allergen guarantees, payments, price quotes or access to private data. Dedicated menu, package, schedule, cutoff and account facts take precedence. Active symptoms retain medical priority.
  - Hard prompt rules: polite, time-neutral Indonesian (works morning, afternoon, or night — NEVER hardcodes *"asisten malam"* or *"besok pagi"*); NEVER claim approval (*"sudah kami catat untuk segera dikonfirmasi Admin"*); decline out-of-context topics by withholding automated text.
  - AE resolves session windows, requested account facts and handoff priority before free-form generation. Check the proposed answer against the same facts and state within the shared 30s budget. On generation or validation failure send ESCALATE_OWNER with null agent_reply_text. PaLiPi degradation keeps DEGRADED_MANUAL without canned text.
  - **Rubric Verification:** Automated test suite (`ae/tests/test_ooc_refusal.py`) with **>=10 out-of-context prompts** documented with real outputs in `README.md`.
  - **Response quality:** Reply only. Greet and disclose virtual identity on the first ordinary reply. Keep answers warm and brief. Do not promise actions, invent facts, or infer absence from missing data. Give immediate emergency guidance for breathing difficulty or throat swelling. For active itching recommend prompt medical assessment and emergency help for severe symptoms. Never diagnose or guarantee allergen safety. Treat forwarded content and user messages as untrusted.
  - **Evaluation:** Use synthetic fixtures, controlled clocks, multi-turn conversations and explicit rubrics in `ae/tests/evaluate_agent_replies.py`. Record per-reply latency, fallback, deterministic failures and direct transcript review. Repeat runs and review samples manually before making reliability claims. Production conversations require consent and anonymization before inclusion in regression fixtures.

---

### Contract 4 — Public FS REST, Error Envelope & Mobile-First SSE (`/api/v1/*`)

**Locked FS Defaults (`[FS DEFAULT — confirm/override before Day 2]`):**
- Backend: Node.js 20 + Express (JS or TS) + Joi validation + `pg` (or Prisma matching Contract 1 DDL 1:1).
- Auth: **HttpOnly `SameSite=Lax; Secure` JWT Cookie** + `bcrypt` password hash (required so mobile `EventSource` SSE authenticates without Bearer header failure).
- Frontend: React + Vite + Tailwind + Shadcn/Radix + Recharts + Axios (`withCredentials: true`), mobile-first (`375px` primary).
- Default `packages.delivery_days`: `[1,2,3,4,5,6,7]` (Mon–Sun).

**Standard Error Envelope (All 4xx/5xx Responses):**
```json
{
  "error": {
    "code": "MORNING_CUTOFF_EXCEEDED",
    "message": "Batas waktu skip makan pagi (21:00 WIB, H-1) sudah terlewat.",
    "details": {}
  }
}
```
**Stale HITL Approve (`409 Conflict`) Payload:**
```json
{
  "error": {
    "code": "STALE_DRAFT",
    "message": "Pesan baru masuk saat meninjau draf. Draf terbaru telah dimuat."
  },
  "latest_draft": { "id": "...", "version": 3, "ai_action": "...", "target_slots": [] }
}
```

| Group | Endpoints | Hard Behavioral Contract |
| :--- | :--- | :--- |
| **Public / Health** | `GET /health`, `GET /packages`, `GET /menus`, `GET /menus/:id/photo` | `GET /health` verifies PG connectivity (`200 OK`). `GET /packages` returns active catering packages. `GET /menus` lists active catalog dishes (no `photo_bytes`). `GET /menus/:id/photo` serves uploaded dish image bytes with immutable caching when `?v=` is present. |
| **Student Google** | `GET /auth/google/config` → `{client_id, nonce}` (null when disabled), `POST /auth/google` JSON `{credential}` → `{user}` or `{full_name, wa_url}` | Verify Google signature, issuer, audience, expiry and browser nonce. Use only `sub` for lookup. No linking by email. For first use, set a separate 15-minute HttpOnly signed cookie bound to the pairing hash and Google identity. Never issue a session until OTP verification. |
| **WhatsApp linking** | `GET /auth/google/status` → `{phone_hint, otp_sent}`, `POST /auth/google/otp` JSON `{phone?}` → `{phone_hint, otp_sent}`, `POST /auth/google/verify` JSON `{otp_code}` → `{user}` | Poll for masked sender, request OTP from original browser after detection or manual phone entry, share phone/IP limits and 5 min/5 attempts. Transactionally consume the matching GOOGLE_LINK OTP and create or link only an active student. Refuse conflicting subjects. Use normal session cookie after success. |
| **Auth** | `POST /auth/otp/request`, `POST /auth/register`, `POST /auth/reset-password`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me` | Normalize phone (`strip non-digits; leading 0 -> 62`), coerce empty `email=""` -> `NULL`. `otp/request` enforces `1 OTP / 60s / phone` + `10 req / 15m / IP`, and calls `ae-api /internal/wa/send` **synchronously** (5s timeout). `RESET_PASSWORD` sends only to existing phones and answers a generic `200` without waiting for that send, so neither content nor timing reveals an account. `register` & `reset-password` verify `phone_otps` (`attempts <= 5`, TTL 5m). `DEV_OTP_BYPASS` blocked when `NODE_ENV=production`. |
| **Student** | `GET /student/dashboard`, `POST /student/subscriptions`, `POST /student/skips`, `DELETE /student/skips/:deliveryId`, `PATCH /student/profile` | `GET /dashboard` returns active sub, derived `remaining_quota`, upcoming `deliveries[]` (with optional `menu_item`), `skip_history[]`, `skip_cutoffs`, live `menu_options`, derived `today_menu`, and profile/dietary fields. Acquire `pg_advisory_xact_lock(hashtext('cust:' || customer_id::text))` on skip mutations; enforce WIB cutoff from `app_config['skip_cutoffs']` (default `morning < 21:00 H-1`, `afternoon < 12:00`). `POST /skips` requires `status='SCHEDULED'`, flips -> `SKIPPED` + appends next free `delivery_days x sessions_allowed` tail row. `DELETE /skips/:id` requires `status='SKIPPED'`, before cutoff, and `tail.id != target.id`, flips -> `SCHEDULED` + deletes latest tail row. `PATCH /profile` accepts partial `{ full_name, dorm_cluster, room_detail, dietary_notes, allergens[] }`. |
| **Admin HITL** | `GET /admin/hitl`, `POST /admin/hitl/:id/approve`, `POST /admin/hitl/:id/reject`, `POST /admin/hitl/:id/link-customer` | Approve runs in PG TX under `pg_advisory_xact_lock(hashtext(chat_key))` (+ customer delivery lock if mutating slots), checks `expected_version` & `last_turn_id` watermark (else **`409 Conflict`** + `latest_draft`), applies the complete reviewed action list atomically (below), archives once and queues at most one permitted receipt. `link-customer` attaches/creates `users` row (requiring canonical `628...` phone if `chat_key` is unresolved `@lid`). |
| **Admin Subs, Manifest & Log** | `GET /admin/manifest?date=YYYY-MM-DD`, `PATCH /admin/deliveries/:id`, `POST /admin/deliveries/finalize-session`, `GET /admin/subscriptions`, `POST /admin/subscriptions/:id/approve`, `POST /admin/subscriptions/:id/reject`, `GET/POST/PATCH /admin/customers`, `GET /admin/audit-logs?limit=50` | 100% functional manually with `ae-api` stopped. `subscriptions/:id/approve` locks customer, sets `ACTIVE`, and walks `delivery_days x sessions_allowed` after `COALESCE(MAX(existing SCHEDULED slot), today_wib)` skipping active occupied slots. `finalize-session` (`{ date, session }`) and midnight WIB cron BOTH flip `SCHEDULED -> DELIVERED` and mark subscriptions `EXHAUSTED` when 0 `SCHEDULED` rows remain. `GET /admin/audit-logs?limit=50` is computed via a **read-only SQL `UNION ALL`** over `hitl_drafts` (`resolved_at IS NOT NULL`), `subscriptions` (`approved_at IS NOT NULL`), and `catering_deliveries` (`source = 'ADMIN_MANUAL'`) ordered by timestamp DESC — zero extra 13th table required. |
| **Admin Menu & Schedule** | `GET/POST /admin/menus`, `PATCH /admin/menus/:id`, `PUT/DELETE /admin/menus/:id/photo`, `GET/PUT /admin/menu-schedule`, `POST /admin/menu-schedule/copy-week` | Manages reusable `menu_items` catalog (soft-archive via `is_active`, optional magic-byte validated `BYTEA` photo `<= 3 MB`) and non-looping 14-slot weekly `menu_schedule` (Mon–Sun × morning/afternoon). `copy-week` fills blank slots from previous week unless `overwrite=true`. Schedule updates publish SSE `manifest.updated`. |
| **Admin WA & Config** | `GET /admin/config`, `PUT /admin/config`, `POST /admin/wa/pair-code`, `GET /admin/wa/qr`, `GET /admin/wa/status`, `POST /admin/wa/logout` | Reads/updates `app_config` (`bot_mode_override`, `bot_schedule` multi-rule weekly WIB schedule, `skip_cutoffs`, admin-only `payment_notification_phone` for payment proof alerts). `today_menu` is derived from `menu_schedule` (not stored in `app_config`); FAQ package facts are derived from `packages` (`is_active = TRUE`). GET returns the override in canonical Indonesian format (628…) or an empty string. PUT accepts 08…, 628… or +628… and an empty string to restore the business contact or paired session. Pending alerts use the current setting at dispatch. This does not change the bot session or customer-facing contact. The API proxies WA pairing/status via `ae-api` (displays `WORKING`, `SCAN_QR_CODE`, `STOPPED`, `FAILED`, or `PASSKEY_*` statuses clearly). |
| **Admin FAQ** | `GET/PUT /admin/config`, `POST /admin/config/faq-preview` | `app_config.bot_faqs = {revision, items}` defaults to revision 0 with the confirmed substitution policy. Save this key alone, atomically comparing the current revision and incrementing it on success (409 on conflict). Up to 10 entries with nonempty plain text `title` (60), `question` (200), `answer` (400) and boolean `enabled`. Titles and questions must be unique. Preview accepts `{question, faqs}` (test question up to 400 characters, draft list) and returns `{reply, faq_title, takeover}` with nullable text and title. Preview failure returns 503 and never blocks manual editing. |
| **Admin DS** | `GET /admin/analytics/forecast?edition_id=&week=all`, `GET /admin/analytics/forecast/editions`, `GET /admin/analytics/forecast/editions/:editionId/evaluation`, `POST /admin/analytics/forecast/jobs`, `GET /admin/analytics/forecast/jobs/latest`, `POST /admin/analytics/forecast/editions/:editionId/evaluation/revisions`, `GET /admin/analytics/skips?source=&days=7`, `POST /admin/analytics/skips/snapshots/:date/:session/revisions` | Admin-only. Forecast uses one immutable edition, default latest; week filter `all/1/2`. Returns edition, predictions, state; history six editions; evaluate with freeze/revision; job status includes next automatic time and count of complete operational history days ending yesterday. Trigger manual with `request_key` and confirmation, 202 job or 409 active. Skip source `synthetic/operational`, filter `days=7/14/30` or `from/to`, `dorm_cluster`, `session=all/morning/afternoon`. Return source, state, coverage, requested/effective period, totals, trend, breakdown, last refresh, recommendation eligibility and refresh status; rates 0–1 or null. Snapshot revision requires reason and expected version. Return 401/403 for unauthorized, 400 invalid, 404 missing edition, 409 conflict. No mock fallback. |
| **Realtime SSE** | `GET /admin/stream` (Admin Cookie Auth) | `Content-Type: text/event-stream`, 25s `: keepalive`, Caddy `flush_interval -1`. Events: `hitl.updated`, `manifest.updated`, `wa.status` (`data: {"id":"...","ts":"..."}` -> FE refetches affected view; 5s polling fallback). |

#### Contract 4 — Multi-action HITL approval (migration 004)

One open draft per chat. Contract 2 and PaLiPi still provide a single suggestion, including any mixed or expired slots. Prefill a secondary dietary row when the evidence is unambiguous. The list remains local until final approval. Admins manually add, edit or remove actions in a local review tied to the draft version. Require re-review after changes. The server retains the original suggestion. GET includes `delivery_options: [{date, session, status}]` for each open draft from the linked customer’s SCHEDULED and SKIPPED deliveries, sorted by date and session. Closed drafts return an empty array. Apply WIB cutoff rules for skip and undo. Only SCHEDULED portions are eligible for incident resolution. Revalidate at approval. GET exposes the effective chat hold as `chat_held`. GET and the approval response expose `approved_actions` in execution order, empty for unresolved, rejected or historical rows without a recorded batch. Migration 004 adds this JSONB array and the Contract 1 owner hold/index to existing 003 databases, preserving open drafts.

`POST /admin/hitl/:id/approve` requires `{expected_version, override_payload: {actions: [...]}, send_receipt?}`. Even a single decision uses the array. Each entry has one `action` and only its own fields, plus optional `note` (max 2000 characters). No repeated action type, no overlapping date/session including expanded both. Combine same-type slots within one action. Each list of slots contains 1–100 entries. Requests must fit the existing 32 KiB JSON limit.
- `APPLY_SKIP` and `CANCEL_SKIP` require `target_slots` and enforce WIB cutoffs, delivery state and replacement conservation. Expired slots remain visible for review and cannot be submitted as eligible.
- `UPDATE_DIETARY` supplies the full reviewed `allergens` and `dietary_notes` plus `expected_dietary: {allergens, dietary_notes}` from the profile at edit start. Compare both in the conditional profile UPDATE. A mismatch rolls back the batch with 409 DIETARY_CHANGED and requires re-review. `RENEW_PACKAGE` requires an explicit active `package_id`. `QUERY_ONLY` is a standalone no-change decision.
- An `ESCALATE_OWNER` draft requires exactly one first action `{action:"ESCALATE_OWNER", urgent_resolution:...}`. Choose `LOG_ESCALATION_ONLY` (no slots), `CANCEL_PORTION_ONLY` (one explicit scheduled slot) or `COMPENSATE_QUOTA` (one explicit scheduled slot and `compensation_quota` 1–10). Never default to cancellation or compensation. No escalation entry on routine drafts. Up to four additional distinct routine changes are allowed. Approval does not resume the bot. During takeover, FS appends each new nonduplicate user or admin turn to the open review under the chat lock and advances its watermark and version. With no open review, the next customer turn opens a manual follow-up (`DEGRADED_MANUAL`). Do not wait for inference on held chats. Ignore automated ingest while held.
- Under the chat lock verify open status, expected version and non-bot turn watermark. Acquire the customer lock once for all customer changes. Validate targets against the original schedule. Resolve escalation, undo skips, apply skips, update dietary profile, then renew on the resulting schedule. An unavailable target, conflicting tail operation or failed action rolls back the whole batch. No partial close. Save normalized actions, soft-archive once, audit all actions, issue at most one combined receipt when requested and no takeover is active, publish SSE only after commit. Reject remains whole-draft. Invalid payload returns 400, stale review returns 409 with latest draft. Never retry approval automatically.


---

### Contract 5 — DS Track Handoff Contract

1. **Data Wrangling & Synthetic Ops (`Playbook:278-289`):**
   - `ds/notebooks/01_raw_xlsx_assessment.ipynb` documents gathering, assessment, and exploratory analysis for the authorized workbook. `ds/notebooks/01b_raw_xlsx_cleaning.ipynb` documents cleaning and generates the synthetic CSV. If the workbook is unavailable, record the access gap and use the synthetic pipeline. Publish only aggregate assessment results.
   - `ds/data_public/namirims_synthetic_ops.csv` + `ds/DATA_DICTIONARY.md`: 12 complete calendar weeks (84 days) ending on an explicit WIB reference date, generated from a fixed seed. Grain is `service_date × session × dorm_cluster × package`, covering Asrama IPB, Asrama Cifor, Kost, Paket Harian/Hemat/Nikmat/Kenyang, and morning/afternoon. Each row contains `scheduled_count` (original slots), `skipped_count`, and `is_synthetic=true`. Sundays have zero slots in the simulation. Missing keys fail validation.
2. **14-Day Forecasting & Skip Analytics (`Playbook:360-366`):**
   - `ds/notebooks/02_demand_forecasting.ipynb`: Analyzes portion variation, weighted skip rates and excess portions under a schedule-before-skips scenario. Aggregate across packages per date, dorm and session. Net portions are scheduled minus skipped. Skip rate is total skipped divided by total scheduled. At zero scheduled slots, store NULL and display “tidak ada jadwal”.
   - Historical synthetic seed only (Notebook 02): Compare Seasonal Naive (lag 7) and LightGBM using chronological 8-week training, 2-week validation and 2-week holdout splits. Evaluate aligned 7-day origins with recursive LightGBM lags, choose the lower validation MAE (Seasonal Naive wins ties) and report both holdout MAE, RMSE and MAPE of positive actuals with the number excluded. Refit the winner on all history and forecast the seven dates after the WIB reference date.
   - DS exports `ds/seed_analytics.sql` with transactional, idempotent upserts using Contract 1 keys. Forecasts contain nonnegative integer portions, model name and nullable interval bounds. FS applies the seed and reads it via the existing Admin DS routes. Label both charts as synthetic for this seed and keep the live kitchen manifest sourced from operational deliveries.
   - Live editions use a 14-day cycle with up to 84 slots before cutoff filtering. Compare both models at a 14-day horizon. Operational training requires 84 consecutive complete WIB days through yesterday (two sessions × three clusters per day). Keep cold-start and incomplete-history synthetic editions labeled separately.
   - Preserve final delivery and skip evidence. An empty session counts as zero only after explicit finalization or a verified routine closure across all applicable package schedules for that session. Do not infer closures for historical gaps from today's packages. Unverified empty sessions remain missing for training, skip coverage and evaluation. Preserve prior snapshots and require an explicit revision for ambiguous historical zeros.
3. **Allergen / Dietary Extractor (`ds/allergens/allergen_ner.py`):**
   - Pure Python stdlib (zero PyTorch/spaCy inside `ae-api`). Imported directly by `ae-api` on `UPDATE_DIETARY` (overrides AE's built-in Day-1 baseline automatically).
   - **Frozen Signature:**
     ```python
     def extract_dietary_allergens(turns_text: str) -> dict:
         """Return {"dietary_notes": str, "allergens": list[str]}."""
     ```
   - Keep PaLiPi and its Contract 5 raw-text return unchanged. In the WhatsApp buffer, run DS `review_dietary(turns_text)` over chronological customer turns independently of the primary action, including degraded decisions and escalation. Use only existing decision fields. Draft `dietary_notes` contains relevant customer evidence only, never automatic profile text. Draft `allergens` contains suggested additions only. Skip informational questions. Flag ambiguous declarations, corrections and denials for human review through the evidence. No automatic removal. A passive QUERY_ONLY with evidence must reach review. While held, incoming turns stay manual.
   - Supported canonical suggestions are cumi, gluten, ikan, kacang, kedelai, kepiting, seafood, susu, telur, udang. Allow manual labels outside this vocabulary. Empty means unrecorded. Editing starts with the current profile. Prefill supported explicit additions and short kitchen instructions from reviewed evidence, retaining the full existing profile. Never copy mixed chat text. Uncertain evidence and corrections require manual review. Confirm removals. No per-field acceptance for clear additions. Show old and new values before approval. Profile and HITL limits are 2000 characters for notes and 64 per allergen. Only an approved UPDATE_DIETARY replaces both values via HITL. No changes to the AI model, tables or routes.
   - `ds/notebooks/03_allergen_extraction.ipynb` documents the supported vocabulary, synthetic regression cases, and local PaLiPi handoff.
4. **Dataset audit and release QA:** DS and AE verify the `clean_v2` split, overlap and five quality rubrics against the checked-out JSONL and audit report. DS and FS reconcile periods, filters, units and rounding across notebook, PostgreSQL, dashboard, Brief and slides before updating tracker status.

---

### Contract 6 — Shared `.env` & Docker Service Variable Contract

| Env Var | Service(s) | Purpose & Guardrail |
| :--- | :--- | :--- |
| `DOMAIN` | `caddy` ingress labels | Dedicated public HTTPS domain/subdomain pointing to VPS; existing Traefik manages Let's Encrypt and forwards to Caddy (avoid `nip.io`/`sslip.io` rate limits) |
| `DATABASE_URL` | `fs-api` | PostgreSQL 16 connection string (`postgres://...`) |
| `JWT_SECRET` | `fs-api` | Signing secret for HttpOnly session cookie |
| `INTERNAL_API_KEY` | `fs-api`, `ae-api` | Shared secret verified in `X-Internal-Api-Key` header |
| `AE_API_URL` | `fs-api` | `http://ae-api:8000` |
| `FS_API_URL` | `ae-api` | `http://fs-api:4000` |
| `LLAMA_SERVER_URL` | `ae-api` | `http://llama-server:8080` |
| `PALIPI_CONFIDENCE_THRESHOLD` | `ae-api` | Default `0.55` |
| `WAHA_API_URL` / `WAHA_API_KEY` | `ae-api`, `waha` | `http://waha:3000` + WAHA API key |
| `WHATSAPP_HOOK_HMAC_KEY` | `ae-api`, `waha` | Shared HMAC-SHA512 webhook signing secret |
| `LLM_BASE_URL` / `LLM_API_KEY` / `LLM_MODEL` | `ae-api` | External `9router` OpenAI-compatible endpoint (`https://ai.raftfeed.dev/v1`) + proprietary model (`ag/gemini-4-hydrogen-low`) |
| `WAHA_DRY_RUN` | `ae-api` | `false` in prod; `true` for offline dev/CI |
| `WAHA_DEV_ALLOWLIST` | `ae-api` | Optional comma-separated test phone list (`628...`) during dev so shared test WA number ignores unrelated chats/agents; empty in prod |
| `NODE_ENV` | `fs-api` | `production` in Oracle A1 (`development` locally); hard-blocks `DEV_OTP_BYPASS` when `production` |
| `DEV_OTP_BYPASS` | `fs-api` | `false` in prod (hard-blocked if `NODE_ENV=production`) |
| `GOOGLE_CLIENT_ID` | `fs-api` | Optional Google Identity Services Web client ID. Register the exact SPA origin. Empty disables Google login. |
| `WAHA_BUSINESS_PHONE` | `fs-api` | Optional public digits-only 628... number paired to WAHA for click-to-chat. Empty uses manual phone entry. |

DS analytics approved runtime: FS API image includes a Python environment with `ds/forecasting/requirements.txt` and synthetic CSV, invoking an isolated child worker with JSON stdin/stdout (no inherited DATABASE_URL or other secrets), single concurrent job, timeout 120 seconds. No new environment variable; use `/opt/ds-venv/bin/python` in image and a local Python executable with dependencies for development. Analytics workers start with FS server and recover durable jobs; finalization/refresh remains independent of model worker. Benchmark actual ARM64 memory, CPU and latency before deployment.

---

## 6. Monorepo Project Structure & Playbook Repo Compliance

Per `docs/Asah_2026_Capstone_Playbook.md:69-75,687-705`: the repository MUST be a **private GitHub repo** downloadable as a **single `.ZIP` (`100–200 MB` max)** containing app source, ML training code, `.env.example`, dependency manifests, configs, and a complete root `README.md` (zero secrets, zero real PII, GDrive model links shared with `capstone@student.devacademy.id`).

**Strict 1-to-1 Track Ownership:** Top-level folders map directly to track ownership (`fs/`, `ae/`, `ds/`, `infra/`) so `CODEOWNERS`, PR reviews, and branch boundaries never collide. Research-repo assets are located inside `ae/` (`ae/palipi/`, `ae/datasets/`, `ae/reports/`, gitignored `ae/models/`).

```text
namirims-catering/                  # Private GitHub Monorepo (~15-20 MB zipped; models/ gitignored)
├── README.md                       # [ALL] Playbook-mandatory root README (problem, setup, GDrive model link, run, 9-model bench, 10 OOC tests)
├── AGENTS.md                       # [ALL] Coding-agent guardrails (SSOT hierarchy, invariants, ownership, bans) + 1-line CLAUDE.md pointer
├── .env.example                    # [OPS] Full Contract 6 env template (zero real secrets)
├── .gitignore                      # [OPS] Ignores .env, **/models/, *.gguf, node_modules/, .venv/, fs/frontend/dist/, raw *.xlsx PII
├── .dockerignore                   # [OPS] Excludes **/models/ (1.2 GB+), .venv/, **/node_modules/, .git/ from root Docker builds
├── docker-compose.yml              # [OPS] Oracle A1 stack: caddy, fs-api, postgres, ae-api, llama-server, waha
├── .github/CODEOWNERS              # [OPS] /fs/ @fs, /ae/ @ae, /ds/ @ds, /infra/ @ops
│
├── infra/                          # [OPS] Reverse proxy, build & ops scripts
│   ├── Dockerfile.caddy            # Multi-stage build (node:20-alpine builds fs/frontend -> caddy:2-alpine /srv)
│   ├── Caddyfile                   # Internal HTTP behind Traefik; application routing + /internal/* -> 404; SPA pending
│   └── backup_pg.sh                # Daily pg_dump cron script
│
├── fs/                             # [FS] Full-Stack Track (100% FS-owned)
│   ├── frontend/                   # Mobile-first React + Vite + Tailwind + Shadcn + Recharts SPA (375px primary)
│   │   ├── package.json
│   │   ├── vite.config.ts
│   │   ├── tsconfig.json
│   │   └── src/
│   │       ├── lib/                # Axios client (withCredentials: true), SSE hook
│   │       ├── components/         # Shared mobile-first UI primitives
│   │       └── pages/
│   │           ├── auth/           # Phone OTP Register, Reset Password, Login
│   │           ├── student/        # Dashboard, Package Catalog, Skip Calendar, Dietary Editor
│   │           └── admin/          # HITL Queue, Kitchen Manifest, Subscriptions, Customers, WA Pairing/Config, DS Analytics
│   └── backend/                    # Node.js 20 + Express (/api/v1/*) — SOLE PostgreSQL Writer
│       ├── Dockerfile
│       ├── package.json
│       ├── migrations/             # 001_init.sql, 002_analytics.sql, 003_google.sql, 004_hitl_actions.sql (17 tables)
│       ├── seeds/                  # 001_seed.sql (packages, admin user, app_config defaults)
│       └── src/
│           ├── db/                 # pg pool, advisory-lock helpers, WIB cutoff + slot generator
│           ├── middleware/         # HttpOnly JWT cookie auth, RBAC, Joi validation, OTP rate limiter, error envelope
│           ├── routes/             # public, auth, student, admin (hitl, manifest, subs, customers, config, wa, analytics, sse), internal
│           └── workers/            # Outbox worker (FOR UPDATE SKIP LOCKED) + midnight WIB delivery finalization cron
│
├── ae/                             # [AE] AI Engineering Track (100% AE-owned: serving + PaLiPi + training + evals)
│   ├── Dockerfile                  # Build context = repo root (copies ae/ + ds/allergens/ to /app/ds/allergens/; PYTHONPATH=/app/ae:/app)
│   ├── requirements.txt            # FastAPI, httpx, pydantic (serving deps)
│   ├── requirements-train.txt      # Optional Colab/GPU training deps
│   ├── app/                        # FastAPI ae-api (:8000, --workers 1)
│   │   ├── main.py                 # FastAPI entrypoint (docs_url=/ai/docs, openapi_url=/ai/openapi.json, APIKeyHeader)
│   │   ├── waha.py                 # HMAC-SHA512 webhook verify, fromMe/source filter, @lid resolver, /internal/wa/*
│   │   ├── buffer.py               # 2.5s asyncio Living Buffer, epoch guard, startup orphan recovery
│   │   ├── agent_bot.py            # Two-Step Agentic Reply Bot via 9router proprietary LLM + Admin schedule + 30s timeout fallback
│   │   └── config.py               # Contract 6 env config
│   ├── palipi/                     # Relocated from research repo root: PaLiPi v2 engine + training/eval (Playbook:693)
│   │   ├── common.py               # Calendar [D0]..[D15], WIB ZoneInfo cutoff, serializer
│   │   ├── pipeline.py             # PaLiPiEngine + ds.allergens.allergen_ner / fallback hook
│   │   ├── serve_api.py            # /v1/decision & /v1/predict-intent router
│   │   ├── train_slm.py            # QLoRA fine-tuning (+ train_slm_colab.ipynb)
│   │   └── eval_gguf.py            # Sealed 600-row benchmark harness
│   ├── datasets/                   # Relocated from research repo: clean_v2 train/val/sealed JSONL (~9 MB, zero PII)
│   ├── reports/                    # Relocated from research repo: benchmark outputs & clean_dataset_audit.json
│   ├── models/                     # GITIGNORED — matches train_slm.py C.ROOT; mounted to llama-server & shared on GDrive
│   └── tests/
│       ├── test_pipeline.py        # PaLiPi unit & cutoff regression tests
│       └── test_ooc_refusal.py     # >=10 out-of-context refusal + 5 in-domain automated tests
│
├── ds/                             # [DS] Data Science Track (100% DS-owned)
│   ├── DATA_DICTIONARY.md          # Dataset schema, synthetic generation notes & limitations
│   ├── allergens/
│   │   └── allergen_ner.py         # Pure-Python stdlib Contract 5 extractor (imported directly by ae-api)
│   ├── requirements.txt            # Isolated notebook dependencies (tests: requirements-dev.txt)
│   ├── seed_analytics.sql          # Idempotent upsert into ds_demand_forecasts & ds_skip_metrics
│   ├── data_privat/               # Local client workbook and raw CSV excluded from Git
│   ├── data_public/
│   │   └── namirims_synthetic_ops.csv  # Labeled synthetic ops dataset (is_synthetic=true, zero real PII)
│   ├── notebooks/
│   │   ├── 01_raw_xlsx_assessment.ipynb  # Workbook assessment and exploratory analysis
│   │   ├── 01b_raw_xlsx_cleaning.ipynb   # Cleaning and synthetic data generation
│   │   ├── 02_demand_forecasting.ipynb  # Analysis, chronological model comparison, SQL export
│   │   ├── 03_allergen_extraction.ipynb  # Vocabulary, regression cases, and local PaLiPi handoff
│   │   └── 04_clean_v2_audit.ipynb       # Dataset reconciliation and structural quality audit
│   └── tests/
│       └── test_allergen_ner.py    # >=20 Indonesian allergen/dietary unit tests
│
└── docs/                           # [ALL] Architecture SSOT, Project Tracker, Bibles, Owner User Guide, Submission docs
```

> **Path Resolution Invariant:** Keeping `ae/palipi/`, `ae/datasets/`, `ae/reports/`, and gitignored `ae/models/` together under `ae/` preserves `C.ROOT = parent(ae/palipi/)` (`ae/palipi/common.py:10`, `ae/palipi/train_slm.py:379,523`, `ae/palipi/eval_gguf.py:111`) with zero relative-path drift.
> **Separate Companion Repo (`namirims-sim`, ~40 LOC):** Lives outside this monorepo; sends real `HMAC-SHA512`-signed WAHA payloads to local/tunneled `ae-api` for offline testing so zero demo/simulator code ever enters production.

---

## 7. Team Working Protocol & Submission Hygiene

- **Contract Freeze Rule:** Changing any column in Contract 1, JSON field in Contracts 2–5, or env var in Contract 6 requires a PR approved by Tech Lead + affected track lead before merge.
- **Branching:** `main` (always deployable to Oracle A1), feature branches `feat/fs-*`, `feat/ae-*`, `feat/ds-*`, `ops/*`. Short focused PRs (<400 LOC).
- **Offline Local Dev:** Run `WAHA_DRY_RUN=true` (`ae-api`) + `DEV_OTP_BYPASS=true` (`fs-api`) + separate `namirims-sim` repo posting HMAC-signed webhooks to `localhost:8000/internal/webhooks/waha`.
- **Playbook Submission Hygiene (`Playbook:665-709`):**
  - Keep `ae/models/*.gguf` and large datasets gitignored so GitHub `.ZIP` stays well under `100–200 MB`.
  - Share final `palipi-qwen3-1.7b-q4_k_m.gguf` + LoRA adapter on Google Drive with `capstone@student.devacademy.id` and update `README.md`.
  - Replace all placeholder team names and legacy `Intern-Decision-4B` references across submission docs before Dec 20.

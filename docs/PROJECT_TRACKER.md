# Namirims Catering — Master Feature Checklist, Backlog DAG & Progress Tracker

- **Team:** `A26-CS120` (Asah 2026 Capstone — 3 FS, 2 AE, 1 DS)
- **Technical Architecture & Frozen Contracts:** See [`docs/TECHNICAL_BLUEPRINT.md`](./TECHNICAL_BLUEPRINT.md).
- **Last Updated:** 2026-12-19

---

## 0. Tech Lead Final Decision Sign-Off (`CONF-01..05`)

Lock or override before Day-2 sprint kickoff:

- [x] **CONF-01 (FE Hosting / Mobile Cookies):** **LOCKED** — Serve React+Vite SPA directly from **Caddy on Oracle A1** (`infra/Dockerfile.caddy`) on the same domain as `/api/v1/*` (guarantees same-origin HttpOnly cookies + SSE on iOS Safari).
- [x] **CONF-02 (Git Repo Topology):** **LOCKED (Ownership-First Monorepo)** — Single private GitHub monorepo (`fs/`, `ae/`, `ds/`, `infra/`, `docs/` — `ae/palipi/`, `ae/datasets/`, `ae/reports/` inside `ae/`) matching Playbook single `.ZIP` (`100–200 MB`), plus separate tiny `namirims-sim` repo for offline webhook simulation.
- [x] **CONF-03 (External 9router Proprietary LLM):** **LOCKED** — Standard OpenAI-compatible `POST /v1/chat/completions` via external `9router` (`https://ai.raftfeed.dev/v1`, `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL=ag/gemini-4-hydrogen-low`) satisfying `Playbook:266`. No local `9router-go` container in Compose/Coolify.
- [x] **CONF-04 (Dev/Demo WA Number & Demo Window):** **LOCKED** — Pair WAHA GOWS with Tech Lead's secondary WA number during dev & video recording (guarded by `WAHA_DEV_ALLOWLIST` so it never collides with existing personal AI assistant agent); pair Owner's phone only during controlled UMKM demo. *(Action item: confirm exact Final Survey window — `Playbook:660` Dec 14–21 vs `Playbook:935` Dec 24–31 — with Asah cohort committee.)*
- [x] **CONF-05 (Allergen NER Fallback):** **LOCKED** — AE ships a ~20-line stdlib Indonesian allergen baseline inside `ae/palipi/pipeline.py` on Day 1; `ds/allergens/allergen_ner.py` overrides automatically on drop-in.

---

## 1. Master Feature Checklist

> **Core Rule:** Every P0 feature MUST work cleanly on mobile (`375px`) and desktop. Every Admin operation MUST work 100% manually even when AI services are offline.

### 1.1 Authentication, Identity & RBAC (`[FS]` + `[AE]`)
- [ ] **F-AUTH-01 (`P0` `[FS]`):** Phone-rooted Student Registration (`628...` normalized, no email required) with synchronous 6-digit WhatsApp OTP verification (`POST /api/v1/auth/otp/request` -> `ae-api /internal/wa/send`, 5s timeout, 5m TTL, max 5 attempts, rate-limited `1/60s/phone` & `10/15m/IP`).
- [ ] **F-AUTH-02 (`P0` `[FS]`):** Password reset via WhatsApp OTP (`POST /api/v1/auth/reset-password`, `purpose='RESET_PASSWORD'`, sends only to registered phones with generic `200 OK`).
- [ ] **F-AUTH-03 (`P0` `[FS]`):** HttpOnly `SameSite=Lax; Secure` JWT cookie Login/Logout/`GET /auth/me` with `bcrypt` hashing and strict `STUDENT` vs `ADMIN` RBAC route guards (`401`/`403`).
- [x] **F-AUTH-04 (`P0` `[FS]`):** Non-prod `DEV_OTP_BYPASS=true` toggle hard-blocked whenever `NODE_ENV=production`.

Google Sign-In extends F-AUTH-01 and F-AUTH-03 for students. First use requires a WhatsApp OTP after click-to-chat or manual number entry. Local checks cover simulated Google and WhatsApp responses with PostgreSQL 16. Live Google origin, WAHA delivery and track approvals remain pending.

### 1.2 Student Web Portal — Mobile-First (`[FS]`)
- [ ] **F-STU-01 (`P0` `[FS]`):** Student Dashboard showing active subscription, derived `remaining_quota` (`COUNT(SCHEDULED)`), upcoming meal calendar, skip history (`skip_history[]`), and profile/dietary summary.
- [ ] **F-STU-02 (`P0` `[FS]`):** Package Catalog & Subscription Request form (`POST /api/v1/student/subscriptions` -> `PENDING_PAYMENT` awaiting Admin approval).
- [x] **F-STU-03 (`P0` `[FS]`):** Interactive Skip Calendar (`POST /api/v1/student/skips`) enforcing deterministic `Asia/Jakarta` WIB cutoff from `app_config['skip_cutoffs']` (default `morning < 21:00 H-1`, `afternoon < 12:00`) + atomic `+1` tail rollover slot on next valid `delivery_days` (default Mon–Sun `[1..7]`).
- [x] **F-STU-04 (`P0` `[FS]`):** Cancel Skip (`DELETE /api/v1/student/skips/:deliveryId`) before cutoff flipping `SKIPPED -> SCHEDULED` + removing the single latest `SCHEDULED` tail row (strict meal conservation).
- [x] **F-STU-05 (`P0` `[FS]`):** Self-service Profile & Dietary Editor (`PATCH /api/v1/student/profile`) updating `full_name`, `dorm_cluster`, `room_detail`, `dietary_notes`, and `allergens[]`.

### 1.3 Admin Kitchen Manifest & Operations — Mobile-First (`[FS]`)
- [ ] **F-ADM-01 (`P0` `[FS]`):** Live Kitchen Manifest (`GET /api/v1/admin/manifest?date=YYYY-MM-DD`) showing total portions per session (`morning`/`afternoon`), grouped by `dorm_cluster` (Asrama IPB, Asrama Cifor, Kost), with highlighted dietary/allergen badges.
- [x] **F-ADM-02 (`P0` `[FS]`):** Manual Delivery Override (`PATCH /api/v1/admin/deliveries/:id`) to toggle any meal (`SCHEDULED`/`SKIPPED`/`DELIVERED`/`CANCELLED`) with `ae-api` offline.
- [x] **F-ADM-03 (`P0` `[FS]`):** Session Finalization: 1-click "Mark Session Delivered" (`POST /api/v1/admin/deliveries/finalize-session`) + automatic midnight WIB cron flipping past `SCHEDULED` rows to `DELIVERED` & marking zero-meal subscriptions `EXHAUSTED`.
- [ ] **F-ADM-04 (`P0` `[FS]`):** Pending Subscription Queue (`GET /api/v1/admin/subscriptions` + `approve`/`reject`) that activates subscriptions and pre-materializes `N` `SCHEDULED` rows after `COALESCE(MAX(existing SCHEDULED date), today_wib)`.
- [ ] **F-ADM-05 (`P0` `[FS]`):** Customer Directory & CRUD (`GET/POST/PATCH /api/v1/admin/customers`) including quick manual registration for WhatsApp-only customers.
- [ ] **F-ADM-06 (`P0` `[FS]`):** Realtime SSE stream (`GET /api/v1/admin/stream`) pushing `hitl.updated`, `manifest.updated`, `wa.status` (<3s UI refresh, 25s heartbeat, 5s polling fallback).
- [ ] **F-ADM-07 (`P0` `[FS]`):** Admin WA Onboarding & Settings Tab: Mobile 8-char Pairing Code (`ABCD-ABCD` copy flow, no camera), Desktop QR fallback tab, live WAHA `WORKING` badge, Bot Mode Override (`AUTO`/`PASSIVE`/`AGENTIC`), **Weekly Multi-Rule Active Schedule (`bot_schedule` day/time spans + toggles)**, **Skip Cutoff Panel (`skip_cutoffs`)**, and SOP/FAQ editor (`PUT /api/v1/admin/config`). Weekly menu planner & dish catalog live inside `Daftar Masak` tabs (`Hari Ini` | `Jadwal Menu` | `Katalog Menu`).
- [ ] **F-ADM-08 (`P0` `[FS]`):** Admin Activity & Transaction History log (`GET /api/v1/admin/audit-logs?limit=50`) computed via read-only SQL `UNION ALL` over `hitl_drafts`, `subscriptions`, and `catering_deliveries` (zero extra 13th table; see `TECHNICAL_BLUEPRINT.md` Contract 4).
- [ ] **F-ADM-09 (`P1` `[FS]`):** Manifest CSV export & optional `POST /api/v1/admin/analytics/upload` CSV refresh.
- [ ] **F-PAY-01 (`P1` `[FS]` — Optional):** Sandbox-only payment gateway checkout & signed webhook activating `PENDING_PAYMENT -> ACTIVE` via existing locked slot-materializer (strictly post-`FS-07`, manual Admin approve remains P0 fallback).

### 1.4 Admin HITL Review Queue ("Super Friendly Autofill") — Mobile-First (`[FS]` + `[AE]`)
- [ ] **F-HITL-01 (`P0` `[FS]`):** Mobile-first HITL Queue cards (stacked on `375px`, side-by-side on desktop): Digital Double chat transcript + Customer Dossier (dorm, quota, allergies) + one AI suggestion plus editable manual actions and combined impact.
- [ ] **F-HITL-02 (`P0` `[FS]`):** Support granular `target_slots[]` (including partial-cutoff `session="mixed"`), visible `rejected_slots[]` notice, `validation_warnings[]` badges, `retraction_hint` banner, `P0` red banner for `ESCALATE_OWNER`, and `PROCESSING_DEGRADED` manual mode when AI is offline.
- [ ] **F-HITL-03 (`P0` `[FS]`):** `RENEW_PACKAGE` HITL card shows AI-detected tier + `package_id` selector so 1-click Approve activates subscription and schedules `N` rollover-safe meals immediately.
- [ ] **F-HITL-04 (`P0` `[FS]`):** Quick-Link / Quick-Register flow (`POST /api/v1/admin/hitl/:id/link-customer`) for unregistered WhatsApp senders (`customer_id = NULL`).
- [x] **F-HITL-05 (`P0` `[FS]`):** Atomic multi-action 1-Click Approve TX (`expected_version` + `last_turn_id` watermark under `pg_advisory_xact_lock`, returns `409 Conflict` + `latest_draft` on stale approve), soft-archives `chat_messages` (never deletes), and optionally enqueues one combined, hold-aware `APPROVE_RECEIPT` WhatsApp confirmation.
- [x] **F-HITL-06 (`P0` `[FS]`):** Reject draft action (`POST /api/v1/admin/hitl/:id/reject`, soft-archives turns, leaves manifest untouched).

### 1.5 WhatsApp Gateway, Living Buffer, `PaLiPi` & Agentic Reply Bot (`[AE]` + `[FS]`)
- [ ] **F-AI-01 (`P0` `[AE]`):** WAHA GOWS (`gows-arm-2026.10.1` / `gows-2026.10.1` on `amd64`) ingress on private Docker LAN with `WHATSAPP_START_SESSION=default`, `WAHA_SESSION_CONFIG_IGNORE_*=true` (groups/status/broadcast/channels), `HMAC-SHA512` verification, `message.any` + `session.status` only, bot-echo drop (`fromMe && source=="api"`), URL-encoded `@lid` resolution with safe fallback, `Accept: application/json` QR header, no custom `deviceName` (preserves Pairing Code), and media caption capture (`[MEDIA:<mime>]`).
- [ ] **F-AI-02 (`P0` `[AE]` + `[FS]`):** Crash-safe Living Buffer: immediate turn persist (`POST /internal/chat/turns`, `wamid` dedup, `<=12h` window), 2.5s `asyncio` trailing-edge debounce per `chat_key`, turn-watermark epoch guard, and startup orphan recovery (`GET /internal/chat/pending-episodes`).
- [ ] **F-AI-03 (`P0` `[AE]`):** Patched `PaLiPiEngine` (`Qwen3-1.7B Q4_K_M` via ARM64 `llama-server`) with WIB `ZoneInfo` cutoffs, ISO-8601 `T`/`Z` timestamps, `role="bot"` support, `X-Internal-Api-Key` auth, `0.55` confidence abstention gate, and `UPDATE_DIETARY` allergen extraction.
  - [ ] **TODO · Multipolicy pipeline redesign (P0, deferred).** Passive-mode GGUF replay captured all requested changes in only 1 of 12 mixed transcripts. Allergy reports involving shrimp and breathing difficulty missed escalation. Revisit intent representation and safety routing across the full transcript. Verify each requested action, session, cutoff and escalation through live inference → ingestion → review, including reversed message order. Keep fixture-based UI tests separate from model acceptance tests.
- [ ] **F-AI-04 (`P0` `[AE]` + `[FS]`):** Passive-Mode `QUERY_ONLY` noise filter (logs to `ai_decision_logs`, suppresses card creation if no open draft; sets `retraction_hint=true` on existing non-hazard draft).
- [x] **F-AI-05 (`P0` `[AE]`):** Two-Step Agentic Reply Bot (active on Admin-configured weekly `bot_schedule` rules or manual `AGENTIC` override — any time of day): Step 1 `PaLiPi` intent/slot extraction -> Step 2 external `9router` proprietary LLM grounded, time-neutral reply with Customer Dossier + 1-doc Menu/SOP, PVE phrasing (never claims approved), skips reply if latest turn is `admin`, 30s timeout + manual owner review without an automated reply.
- [x] **F-AI-06 (`P0` `[AE]`):** Out-of-Context (OOC) Refusal Guardrail verified by automated test suite (>=10 OOC prompts + outputs documented in `README.md`).
- [ ] **F-AI-07 (`P0` `[FS]`):** Transactional Outbox Worker (`FOR UPDATE SKIP LOCKED`, exponential backoff capped at `attempts >= 8 -> FAILED`) sending `APPROVE_RECEIPT` and `AGENT_BOT_REPLY` via `ae-api /internal/wa/send` and recording `chat_messages(sender_role='bot')` only after WAHA `200 OK`.
- [ ] **F-AI-08 (`P0` `[AE]`):** OpenAPI / Swagger UI at `/ai/docs` + `/ai/openapi.json` exposing key-gated `/ai/v1/decision` and `/ai/v1/predict-intent` (`APIKeyHeader`, `Playbook:341-343`).

### 1.6 Data Science Analytics & Allergen NER (`[DS]` + `[FS]`)
- [x] **F-DS-01 (`P0` `[DS]`):** Workbook [assessment](../ds/notebooks/01_raw_xlsx_assessment.ipynb) and [cleaning](../ds/notebooks/01b_raw_xlsx_cleaning.ipynb) document why the available form responses cannot establish daily portions or skip rates.
- [x] **F-DS-02 (`P0` `[DS]`):** Explicitly labeled synthetic operational dataset (`ds/data_public/namirims_synthetic_ops.csv`, `is_synthetic=true`) + `ds/DATA_DICTIONARY.md` + verified [Business Q&A findings and kitchen recommendations](../ds/notebooks/02_demand_forecasting.ipynb) for the simulation.
- [ ] **F-DS-03 (`P0` `[DS]`):** 14-Day Kitchen Demand Forecast with automatic retraining, comparing >=2 models on chronological holdout (MAE, RMSE, MAPE, limitations) + historical synthetic seed and automatic descriptive Skip Analytics from final snapshots.
- [ ] **F-DS-04 (`P0` `[FS]`):** Mobile-first Admin DS Analytics tab rendering a 14-day forecast edition, history/evaluation, and operational or synthetic weighted skip charts with source, period, coverage and filters.
- [x] **F-DS-05 (`P0` `[DS]`):** [Stdlib allergen extractor](../ds/allergens/allergen_ner.py) matches Contract 5 and supports ten canonical labels. [Notebook 03](../ds/notebooks/03_allergen_extraction.ipynb) records 50 passing synthetic cases and the local PaLiPi handoff.
- [ ] **F-DS-06 (`P0` `[DS]`):** AE `clean_v2` dataset audit summary + final metrics accuracy verification across notebook, DB, slides, and Brief (`Playbook:285,354-359`).

### 1.7 Infrastructure, Security & Capstone Deliverables (`[OPS]` + All Tracks)
- [ ] **F-INF-01 (`P0` `[OPS]`):** Single-VPS Docker Compose stack (Oracle Ampere A1 `2–4 OCPU / 12–24 GB` primary or `2+ vCPU / 4–8 GB` Linux VPS fallback; `caddy`, `fs-api`, `postgres`, `ae-api`, pinned `llama-server`, `waha`), dedicated HTTPS domain via Caddy (avoid `nip.io`/`sslip.io`), `/internal/* -> 404`, `waha_sessions` volume, daily `pg_dump` cron.
- [ ] **F-INF-02 (`P0` `[OPS]`):** Separate `namirims-sim` repo (~40-line HMAC-SHA512 webhook sender CLI) — zero sim code in prod repo.
- [ ] **F-INF-03 (`P0` `[ALL]`):** Final Capstone Package by Dec 20 23:59 WIB (Project Brief PDF, Slides, 10-min Video, Owner User Guide PDF, GDrive model shared with `capstone@student.devacademy.id`, GitHub `.ZIP` `100–200 MB`, zero real PII/secrets) + individual 360 Feedback by Dec 22 17:00 WIB.

### Explicit Out-of-Scope / YAGNI Cuts (Do Not Build)
- Live production payment / auto-debit (FS may optionally add a **Sandbox-only** payment gateway strictly as `P1` post-`FS-07`, isolated to `fs/`, keeping manual Admin approve fallback & zero impact on `ae/`/`ds/`); GPS live courier tracking; financial P&L accounting; separate Streamlit dashboard; Vector DB (FAISS/ChromaDB); 2nd sentiment classification model; commuter stress test; `Q8_0` swap before ARM64 latency benchmark; double-entry `quota_ledger` table.

---

## 2. Asah 2026 Playbook Rubric Compliance (`docs/Asah_2026_Capstone_Playbook.md:245-367`)

### Main Quest (Mandatory)
- [ ] **FS Main:** Real UMKM problem solved, >=2 working core features (Student Portal + Admin Manifest/HITL), clear loading/success/error UI feedback, mobile+desktop live public URL (Oracle Cloud Always Free), Owner User Guide, zero dead buttons/secrets/real PII.
- [x] **AE Main:** Problem & before/after in README, custom fine-tuned `Qwen3-1.7B` (`clean_v2`) + preprocessing + 9-model benchmark table in README, **proprietary LLM API feature (external `9router` -> `ag/gemini-4-hydrogen-low` Agentic Reply Bot)**, FastAPI REST API integrated with Express backend.
- [ ] **DS Main:** Business questions formulated, Gathering/Assessing/Cleaning documented (raw `.xlsx` audit + clearly labeled synthetic data), analysis + recommendations, usable output handed off to FS & AE (`ds_demand_forecasts`, `ds_skip_metrics`, `ds/allergens/allergen_ner.py`), accuracy cross-checked.

### Side Quest (Value-Add Included)
- [ ] **FS Side:** Decoupled Vite+React+Tailwind+Shadcn+Axios FE + Express `/api/v1/*` + Joi + PostgreSQL; backend proxy to AE; stores `ai_decision_logs`; renders DS charts; graceful AI failure boundary; App Mockup (`P1`); deployed on free tier.
- [ ] **AE Side:** Class balance + hyperparameter/eval documentation in README; 8-intent router (`PaLiPi` -> Agentic Reply Bot / Escalation / HITL); structured prompt + >=10 OOC refusal tests in README; WhatsApp integration (WAHA GOWS); live OpenAPI/Swagger (`/ai/docs`); local open-source SLM bonus (`llama-server`).
- [ ] **DS Side:** Interactive business charts embedded in web app; `DATA_DICTIONARY.md` + `clean_v2` split/leakage doc; >=2 forecasting models compared on chronological holdout + integrated into web dashboard.

---

## 3. Critical Path Dependency Graph (Blocking Backlog DAG)

**Ownership:** Blue = `FS` · Purple = `AE` · Green = `DS` · Amber = `OPS` · Gray = `Milestone`

```mermaid
flowchart LR
    subgraph P1["Day 1-2 (Nov 28-30): Foundations"]
        OPS01["OPS-01<br/>Oracle A1 Compose"]:::ops
        OPS02["OPS-02<br/>namirims-sim CLI"]:::ops
        AE01["AE-01<br/>Patch ae/palipi/"]:::ae
        FS01["FS-01<br/>12-Table DDL + Express"]:::fs
        DS01["DS-01<br/>Assessing + Synthetic Ops"]:::ds
    end

    subgraph P2["Day 3-6 (Dec 1-6): Mid-Checkpoint Loop"]
        FS02["FS-02<br/>Cookie Auth + OTP Stub"]:::fs
        FS03["FS-03<br/>AE Callbacks + Outbox"]:::fs
        AE02["AE-02<br/>WAHA + 2.5s Buffer"]:::ae
        FS04["FS-04<br/>Mobile Student Portal"]:::fs
        AE03["AE-03<br/>Agentic Reply Bot + 10 OOC Tests"]:::ae
        M1(("MID-CHECKPOINT<br/>Dec 4-6")):::mile
    end

    subgraph P3["Day 7-12 (Dec 5-10): HITL, Ops & Freeze"]
        DS02["DS-02<br/>14-Day Forecast + Skip Analytics"]:::ds
        DS03["DS-03<br/>ds/allergens/allergen_ner.py"]:::ds
        AE04["AE-04<br/>Recovery + Bench + Docs"]:::ae
        FS05["FS-05<br/>Admin HITL + 409 TX"]:::fs
        FS06["FS-06<br/>Manifest + Subs + SSE"]:::fs
        FS07["FS-07<br/>WA Pairing + Settings"]:::fs
        FS08["FS-08<br/>DS Recharts Tab"]:::fs
        M2(("FEATURE FREEZE<br/>Dec 10")):::mile
    end

    subgraph P4["Day 13-22 (Dec 11-22) & UMKM Demo"]
        AE05["AE-05<br/>GDrive + Doc Sync"]:::ae
        DS04["DS-04<br/>clean_v2 Audit + QA"]:::ds
        OPS03["OPS-03<br/>Failure Drill + Mentoring"]:::ops
        OPS04["OPS-04<br/>Brief, Guide, Video, ZIP"]:::ops
        OPS05["OPS-05<br/>UMKM Demo + Survey"]:::ops
    end

    OPS01 --> OPS02
    OPS01 --> FS01
    OPS01 --> AE02
    AE01 --> AE02
    FS01 --> FS02
    FS01 --> FS03
    FS03 --> AE02
    FS02 --> FS04
    AE02 --> AE03

    FS04 --> M1
    AE03 --> M1
    DS01 --> M1

    DS01 --> DS02
    DS01 --> DS03
    AE03 --> AE04
    DS03 --> AE04
    FS03 --> FS05
    AE02 --> FS05
    FS02 --> FS06
    FS06 --> FS07
    AE02 --> FS07
    DS02 --> FS08
    FS01 --> FS08

    AE04 --> M2
    FS05 --> M2
    FS07 --> M2
    FS08 --> M2

    AE04 --> AE05
    DS02 --> DS04
    AE04 --> DS04
    M2 --> OPS03
    OPS03 --> OPS04
    AE05 --> OPS04
    DS04 --> OPS04
    OPS04 --> OPS05

    style P1 fill:transparent,stroke:#94a3b8,stroke-width:1.5px,stroke-dasharray:6 4
    style P2 fill:transparent,stroke:#94a3b8,stroke-width:1.5px,stroke-dasharray:6 4
    style P3 fill:transparent,stroke:#94a3b8,stroke-width:1.5px,stroke-dasharray:6 4
    style P4 fill:transparent,stroke:#94a3b8,stroke-width:1.5px,stroke-dasharray:6 4
    classDef fs fill:#dbeafe,stroke:#2563eb,color:#0f172a,stroke-width:2px
    classDef ae fill:#ede9fe,stroke:#7c3aed,color:#0f172a,stroke-width:2px
    classDef ds fill:#d1fae5,stroke:#059669,color:#0f172a,stroke-width:2px
    classDef ops fill:#fef3c7,stroke:#d97706,color:#0f172a,stroke-width:2px
    classDef mile fill:#f1f5f9,stroke:#475569,color:#0f172a,stroke-width:2px
```

---

## 4. Track Blocking Backlogs & Progression Status

Status values: `TODO` | `IN_PROGRESS` | `BLOCKED` | `DONE`

### 4.1 Infrastructure & Tech Lead (`OPS`)

**Dec 19 Coolify deployment checkpoint:**
- **Live Public URL:** `https://namirims.raftfeed.dev` (DNS A record -> VPS `129.225.2.162`, valid Let's Encrypt TLS via Coolify Traefik -> Caddy).
- **Coolify Topology (`Namirims-Catering` -> `production`):**
  - `namirims` (`docker-compose.coolify.yml`): `namirims-db` (`postgres:16-alpine`), `migrate`, `fs-api`, `caddy` — **Running (healthy)**.
  - `namirims-ae` (`docker-compose.ae.coolify.yml`): `llama-server`, `waha`, `ae-api` — pre-configured on shared `namirims-net` with synced `INTERNAL_API_KEY`; pending GGUF upload to `/opt/namirims/models/` + `LLM_BASE_URL`/`LLM_API_KEY` (9router) before Deploy.
- **CI/CD (`.github/workflows/deploy.yml`):** Native `ubuntu-24.04-arm` builds & pushes `ghcr.io/gimigkk/namirims-api:latest`, `ghcr.io/gimigkk/namirims-web:latest`, and `ghcr.io/gimigkk/namirims-ae:latest` on push to `main`, triggering Coolify webhooks. Both pull requests and `main` first run `.github/workflows/ci.yml`; nothing is published unless every job passes. See [`TESTING_STRATEGY.md`](./TESTING_STRATEGY.md).
- **Production DB Seed State (`namirims-db`):** `users=1` (admin), `packages=1` (`REGULER`), `ds_demand_forecasts=42`, `ds_skip_metrics=504`, `app_config=5`.
- **Verified Live Endpoints:** `GET /` -> `200`, `GET /api/v1/health` -> `200`, `GET /api/v1/packages` -> `200`, `GET /api/v1/auth/me` -> `401`, `GET /api/v1/admin/manifest` -> `401`, `GET /internal/chat/turns` -> `404`.
- **FE Handoff:** Use `https://namirims.raftfeed.dev/api/v1` with `withCredentials: true` (same-origin HttpOnly JWT cookies). Manual Student/Admin workflows run independently of `namirims-ae`.
- **AE Handoff:** Upload `palipi-qwen3-1.7b-q4_k_m.gguf` to `/opt/namirims/models/` on VPS, set `LLM_BASE_URL` & `LLM_API_KEY` in `namirims-ae` env vars, deploy `namirims-ae`, then pair WAHA via Admin WA Setup.

*(Historical Dec 11 checkpoint: `/opt/namirims` backend-only stack + `namirims.raftfeed.dev` Cloudflare DNS/TLS was verified prior to the Dec 19 Coolify deployment.)*

| ID | Status | Task | Target | Depends On | Unblocks | Priority | Acceptance Criteria (DoD) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **OPS-01** | `IN_PROGRESS` | Provision Single-VPS `docker-compose.yml` (Oracle A1 `2–4 OCPU` primary or `2+ vCPU / 4–8 GB` Linux VPS fallback; `caddy`, `postgres:16`, `waha:gows-arm-2026.10.1` / `gows-2026.10.1`, pinned `llama-server` sized to actual cores, `ae-api`, `fs-api`) + `Caddyfile` + `.env.example` | Nov 30 | CONF-01..03 | AE-02, FS-01 | **P0** | Dedicated HTTPS domain resolves via Caddy; `/internal/*` returns 404 publicly; `llama-server` serves `Q4_K_M` on `:8080`; `waha` starts `default` session (`WHATSAPP_START_SESSION=default`) & `waha_sessions` persists across restart. |
| **OPS-02** | `TODO` | Create separate `namirims-sim` repo (~40-line HMAC-SHA512 WAHA webhook sender CLI) | Dec 01 | OPS-01 | AE-02, FS-05 | **P0** | Sends customer, `fromMe+app`, media-only, and burst turns to local/tunneled `ae-api`. Zero sim code in prod repo. |
| **OPS-03** | `TODO` | Full E2E failure-mode drill + Security/PII audit + daily `pg_dump` cron + Advisor Mentoring (by Dec 13) | Dec 13 | AE-04, FS-05, FS-07, FS-08 | OPS-04 | **P0** | Verified: AI-down manual fallback, 409 Approve race, `CANCEL_SKIP` conservation, midnight delivery finalization, zero secrets/PII in repo/logs. |
| **OPS-04** | `TODO` | Final Deliverables Package (Brief PDF, Slides, 10-min Video, **P0 Owner User Guide PDF** co-authored with FS, GDrive model shared with `capstone@student.devacademy.id`, GitHub ZIP <=200MB) + 360 Feedback (Dec 20–22) | Dec 20 | OPS-03, AE-05, DS-04 | Submission | **P0** | All Playbook Main + Side Quest items verified green before Dec 20 23:59 WIB; 360 Feedback submitted by Dec 22 17:00 WIB. |
| **OPS-05** | `TODO` | Controlled Namirims UMKM Demo & Final Survey *(confirm exact window Dec 14–21 vs Dec 24–31 with Asah cohort committee)* | Dec 24–31* | OPS-04 | Exit | **P0** | Owner pairs WA via mobile Pairing Code, runs live skip + HITL approve + manifest check, submits survey. |

### 4.2 AI Engineering Track (`AE`)
| ID | Status | Task | Target | Depends On | Unblocks | Priority | Acceptance Criteria (DoD) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **AE-01** | `DONE` | Patch `ae/palipi/common.py`, `ae/palipi/pipeline.py`, `ae/palipi/serve_api.py` (WIB `ZoneInfo`, ISO `T`/`Z` ts, `bot` role, `X-Internal-Api-Key`, `UPDATE_DIETARY` allergen extractor hooking `ds/allergens/allergen_ner.py` + `CONF-05` fallback, `/ai/docs` + `/ai/openapi.json`; verified `0.55` threshold) | Nov 30 | None | AE-02 | **P0** | Verified Dec 06: 15/15 assertions in `ae/tests/test_pipeline.py` passed (UTC->WIB cutoff pass/reject + rollover, ISO `T`/`Z` turn format, `role="bot"`, DS allergen extraction + fallback, `401`/`200` `X-Internal-Api-Key`, `/ai/docs` + `/ai/openapi.json`) and 59/59 `ds/tests/` passed. |
| **AE-02** | `IN_PROGRESS` | Build `ae-api` WAHA GOWS Gateway + Living Buffer (`POST /internal/webhooks/waha`, HMAC-SHA512, `fromMe/source` filter, `@lid` resolver, media caption, duplicate `wamid` short-circuit, 2.5s `asyncio` debounce + epoch guard, `CUTOFF_REJECTED` normalization, `target_slots`/`rejected_slots` ingest, `/internal/wa/*`, `WAHA_DRY_RUN`) | Dec 03 | AE-01, OPS-01, FS-03 | AE-03, FS-05, FS-07 | **P0** | Dec 06: `ae/app/{main,waha,buffer}.py` + `ae/Dockerfile` implemented; `ae/tests/test_ae_app.py` verified 3-msg burst -> 1 PaLiPi + 1 ingest, dedup short-circuit, bot-echo drop, `@lid` fallback, degraded fallback, and dry-run pair-code on Python 3.11 & 3.14. Pending live WAHA GOWS + `fs-api` E2E verification on VPS (`OPS-01`). |
| **AE-03** | `DONE` | Build Two-Step Agentic Reply Bot via external `9router` proprietary model (Admin-configurable weekly multi-rule `bot_schedule` + `AUTO`/`PASSIVE`/`AGENTIC` override; Step 1 `PaLiPi` -> dossier + 1-doc Menu/SOP -> Step 2 grounded time-neutral Indonesian reply, PVE wording, skip if latest turn is `admin`, 30s timeout + fallback) + **>=10 OOC refusal test suite** | Dec 06 | AE-02 | Mid-Checkpoint, Playbook:266 | **P0** | Dec 19: Verified live on external `9router` (`https://ai.raftfeed.dev/v1`, `ag/gemini-4-hydrogen-low`, `response_format: json_object`, `max_tokens: 4096`, `timeout: 30.0`, cutoff `00:00/12:00 WIB`). `test_ooc_refusal.py`: **16/16 passed** (`189.83s`); unit tests (`test_ae_app.py`, `test_reply_evaluation.py`): **30/30 passed**. |
| **AE-04** | `IN_PROGRESS` | Add `ae-api` startup orphan recovery (`GET /internal/chat/pending-episodes`), integrate DS `ds/allergens/allergen_ner.py`, run live ARM64 latency benchmark on Oracle A1 (`Q4_K_M` vs optional `Q8_0`), expose read-only Swagger `/ai/docs` | Dec 09 | AE-03, DS-03 | Freeze (Dec 10) | **P0** | Dec 06: startup orphan recovery, DS `allergen_ner.py` hook, and `/ai/docs` + `/ai/openapi.json` implemented & unit-tested. Dec 27 empirical gap: live `palipi-qwen3-1.7b-q4_k_m.gguf` misclassified `"mau langganan paket mingguan"` as `QUERY_ONLY` and `"mau beli paket mingguan, udh transfer"` as `NEEDS_REVIEW_CLARIFY` (`clean_train.jsonl` uses legacy `PAKET_*` tier names and only `5/249` payment-mention turns are labeled `ESCALATE_OWNER`, `19/4827` contain `beli`/`daftar`). Needs `clean_v3` retrain if `PASSIVE` mode must catch casual new-buyer/transfer phrasings. Pending live VPS latency benchmark (`p50`/`p95`) in `docs/AE_BIBLE.md`. |
| **AE-05** | `TODO` | Share final GGUF + LoRA on GDrive (`capstone@student.devacademy.id`) & sync `README.md`, `PRODUCT_BIBLE.md`, `AE_BIBLE.md`, and `Project Plan` | Dec 14 | AE-04 | OPS-04 | **P0** | GDrive link verified accessible; zero stale `Intern-Decision-4B` or `[TEMP]` DDL references left in submission docs. |

### 4.3 Full Stack Track (`FS`)
| ID | Status | Task | Target | Depends On | Unblocks | Priority | Acceptance Criteria (DoD) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **FS-01** | `DONE` | Confirm `[FS DEFAULT]` choices, initialize Express + 12-table PG16 SQL migration + seed (`packages`, Admin user, `app_config` defaults) + Joi & standard error envelope middleware | Nov 30 | OPS-01 | FS-02..FS-08 | **P0** | Verified Dec 11 locally: JavaScript + Express 5 + `pg` + Joi; canonical DDL migrates an empty PG16 database transactionally, with exactly 12 tables and no metadata table. Initial migration rejects nonempty schemas; seed accepts operator-supplied admin/packages via stdin, hashes passwords, and preserves existing credentials/settings on replay. Node 20: 16/16 tests, lint, syntax build, and npm audit (0 vulnerabilities) passed. Docker image runs as non-root; `/api/v1/health` returns 200 with DB available and 503 after DB stops. DS seed loads/replays as 42 forecasts + 504 skip rows. README has setup/seed/check instructions. Backend origin and Cloudflare DNS/public TLS verified live Dec 11 (OPS-01 checkpoint); FS-02..FS-08 remain pending. |
| **FS-02** | `TODO` | Implement Phone-Rooted Auth & RBAC (HttpOnly `SameSite=Lax; Secure` cookie JWT, `bcrypt`, sync WAHA 6-digit OTP + `POST /auth/reset-password`, `1/60s/phone` + IP rate limit, `DEV_OTP_BYPASS` non-prod guard, Admin/Student guards — built against Contract 2 stub, wired live to `AE-02` Dec 3) | Dec 02 | FS-01 | FS-04, FS-06 | **P0** | Unauthenticated `/admin/*` returns 401; student gets 403 on admin routes; signup & reset verify OTP; rate limit returns 429. |
| **FS-03** | `TODO` | Build Internal AE Callbacks (`POST /internal/chat/turns`, `POST /internal/hitl/ingest` with advisory lock + `target_slots`/`rejected_slots` + `QUERY_ONLY` filter + stale-outbox guard + `validation_warnings`, `GET /internal/chat/pending-episodes` using `ai_decision_logs` watermark, `POST /internal/wa/status-event`) + **Outbox Worker** (`FOR UPDATE SKIP LOCKED`, cap `attempts >= 8`, `record_as_bot_turn`) | Dec 02 | FS-01 | AE-02, FS-05 | **P0** | Idempotent on duplicate `wamid`; stale `last_turn_id` skips draft & outbox; Outbox retries failures & writes `sender_role='bot'` only after WAHA 200 OK. |
| **FS-04** | `TODO` | Build Mobile-First **Student Web Portal** (Auth/OTP, Dashboard with derived quota, skip history & profile/dietary edit, Package Request, Interactive Skip Calendar with WIB `00:00`/`12:00` cutoff + rollover/cancel-skip conservation) | Dec 05 | FS-02 | Mid-Checkpoint | **P0** | Works on `375px` mobile; skip after 00:00 morning rejected; skip + cancel-skip conserves exact `SCHEDULED` count. |
| **FS-05** | `TODO` | Build Mobile-First **Admin HITL Queue** (Digital Double transcript, Customer Dossier, editable action list with `target_slots` + `rejected_slots` + `package_id` for renewals, `P0` hazard banner, `PROCESSING_DEGRADED` manual mode, **1-Click Approve TX with `expected_version` `409` guard**, Reject, Quick-Link unregistered phone) | Dec 08 | FS-03, AE-02 | Freeze (Dec 10) | **P0** | Concurrent new message during Approve returns 409 + `latest_draft`; Approve soft-archives chat (0 rows deleted) & enqueues at most one permitted WA receipt. |
| **FS-06** | `TODO` | Build Mobile-First **Admin Kitchen Manifest + Subscription Approval + Session Finalization & Midnight WIB Cron (`EXHAUSTED` transition) + Customer CRUD + Activity Log (`/admin/audit-logs` read-only `UNION ALL`) + SSE `/admin/stream`** *(runs in parallel with `FS-05`)* | Dec 08 | FS-02 | FS-07, Freeze (Dec 10) | **P0** | Manifest updates `<3s` via SSE; `finalize-session` & midnight cron flip past `SCHEDULED -> DELIVERED` & mark 0-meal subs `EXHAUSTED`; `/admin/audit-logs` returns unified history with zero 13th table; works with `ae-api` stopped. |
| **FS-07** | `TODO` | Build Mobile-First **Admin WA Setup & Settings Tab** (Mobile Pairing Code `XXXX-XXXX`, Desktop QR fallback, live `wa.status` badge, Passive/Agentic/Auto mode + **Weekly Multi-Rule `bot_schedule` visualizer & editor**, Today's Menu + SOP editor) | Dec 09 | FS-06, AE-02 | Freeze (Dec 10) | **P0** | Owner pairs WA from single phone via Pairing Code; editing Menu or weekly `bot_schedule` updates Agentic Reply Bot immediately. |
| **FS-08** | `TODO` | Build Mobile-First **Admin DS Analytics Tab** (Recharts 14-day edition-based forecast + automatic operational skip analytics, source/date/session/cluster filters) | Dec 10 | FS-01, DS-02 | Freeze (Dec 10) | **P0** | Renders latest forecast edition, history and evaluation plus operational/synthetic skip charts with source, coverage and status cleanly on `375px` mobile & desktop; handles empty state gracefully. |
| **FS-09** | `TODO` | *(P1)* Add `POST /api/v1/admin/analytics/upload` CSV refresh + Manifest CSV export + App Mockup *(Owner User Guide PDF is P0 under `OPS-04`)* | Dec 14 | FS-08 | OPS-04 | **P1** | Playbook:313,351 bonus polish complete. |

### 4.4 Data Science Track (`DS`)
| ID | Status | Task | Target | Depends On | Unblocks | Priority | Acceptance Criteria (DoD) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **DS-01** | `DONE` | Document workbook gathering, assessment, and cleaning. Deliver labeled synthetic ops CSV and `ds/DATA_DICTIONARY.md`. | Dec 03 | None | DS-02, DS-03 | **P0** | Verified Dec 05. [Notebook](../ds/notebooks/01b_raw_xlsx_cleaning.ipynb) retained 179 responses and generated 2,016 unique combinations with the contracted categories. Reproduction without private input yielded identical CSV bytes. DS tests passed. |
| **DS-02** | `IN_PROGRESS` | Business Q&A Analysis + **14-Day Kitchen Demand Forecast** (>=2 models on chronological holdout, MAE/RMSE/MAPE, limitations) + automated descriptive Skip Analytics and historical synthetic seed | Dec 07 | DS-01, FS-01 | FS-08 | **P0** | DS verified the [simulation findings and forecast](../ds/notebooks/02_demand_forecasting.ipynb), leakage checks, and [seed](../ds/seed_analytics.sql) contents (42 forecasts for Dec 07–13 WIB and 504 skip rows). Two clean kernels produced identical SQL. Dec 20 local verification: `docs/TECHNICAL_BLUEPRINT.md` & `ds/DATA_DICTIONARY.md` aligned (`morning`/`afternoon`, `skip_rate = NULL` at 0 denominator, 7-day historical seed vs 14-day forecast, confirmed-zero history rules); **77/77** DS tests, **129/129** FS backend tests on PG16 (including 3-day empty gap = 0 complete days, 83/84-day confirmed holiday vs waiting on 1 unconfirmed session, downtime recovery, legacy zero revision, and fail-closed non-canonical package session guard), **3/3** frontend tests + Vite build (`548` modules), and live PG16+Python worker/API reconciliation (`919/10,787 = 8.52%`, Kost afternoon `120/1,122 = 10.70%`, 14-day holdout LightGBM MAE `2.167` / RMSE `3.055` / MAPE `12.27%` vs Seasonal Naive `3.036` / `4.046` / `17.91%`, `81/84` post-cutoff slots) passed. Pending before closing DS-02: verify live automatic 14-day forecast job output after `2026-12-21T02:00:00+07:00` WIB and run ARM64 VPS concurrent worker benchmark. (Dec 20 08:23 WIB live production check on `https://namirims.raftfeed.dev` @ `8028638` after `morning`/`afternoon` DB migration passed with 0 JS console errors and 0 API errors across `/`, `/order`, `/admin` desktop + 375 px: `forecast` `42/42` slots rendered, `jobs/latest` `operational_history_days=2` & `next_automatic_at=2026-12-20T19:00:00.000Z`, `skips` operational `2/2` days `0/28 = 0%`, synthetic `84/84` days `919/10,787 = 8.52%` & Kost afternoon `120/1,122 = 10.7%`.) |
| **DS-03** | `DONE` | Deliver pure-Python `ds/allergens/allergen_ner.py`, unit tests, and [Notebook 03](../ds/notebooks/03_allergen_extraction.ipynb) | Dec 07 | DS-01 | AE-04 | **P0** | [50 synthetic cases](../ds/tests/test_allergen_ner.py) passed. PaLiPi smoke and local `UPDATE_DIETARY` handoff passed with `ikan`, `cumi`, and `kedelai`. Notebook ran in two clean kernels. |
| **DS-04** | `IN_PROGRESS` | Co-author `clean_v2` AE dataset audit summary (`ae/reports/clean_dataset_audit.json` -> Playbook:354-359) + final analytics accuracy verification | Dec 14 | DS-02, AE-04 | OPS-04 | **P0** | Dec 20 partial verification: [Notebook 04](../ds/notebooks/04_clean_v2_audit.ipynb) + independent TF-IDF char (3–5, `min_df=2`) check verified `4,827` train / `690` val / `600` sealed, 8-class counts, 0 ID/chat/`origin_id` overlap, max cosine `0.716761` (train vs val) and `0.712689` (train+val vs sealed; all `< 0.72`), and `qwen3_17b_clean_v2_q4km.json` (`91.67%` exact, `93.11%` Macro F1, `99.67%` Date F1, 22 wrong mutations, 3 missed hazards); AE `test_pipeline.py` (`15/15`) and `pytest ae/tests/` (`32` passed, `15` live skipped) passed; Google Doc Project Brief (`tab=t.dt3ov0qga5qj`) audited with full discrepancy ledger in [ds/PROJECT_BRIEF_DS.md](../ds/PROJECT_BRIEF_DS.md). Pending before closing DS-04: AE confirmation of pre-filter cosine code (`0.7129`) & 5 quality rubrics + `AE-04` VPS p50/p95 latency, `DS-02` closure, Brief updates, and final slide QA. |

---

## 5. Milestone Progress Board

| Milestone | Target Date | Status | Exit Gate |
| :--- | :--- | :--- | :--- |
| **M0 — Architecture & Contracts Lock** | 2026-11-28 | `DONE` | `TECHNICAL_BLUEPRINT.md` + `PROJECT_TRACKER.md` finalized; `CONF-01..05` locked. |
| **M1 — Mid-Checkpoint (Laporan Kemajuan)** | 2026-12-04 to 12-06 | `TODO` | Live Oracle A1 URL; Student Portal (Path 1) + WAHA -> Living Buffer -> PaLiPi -> HITL Draft + Agentic Reply Bot OOC tests + DS synthetic dataset ready. |
| **M2 — Feature Freeze** | 2026-12-10 | `TODO` | All `P0` features (`OPS-01..02`, `AE-01..04`, `FS-01..08`, `DS-01..03`) merged and verified on live HTTPS URL. |
| **M3 — Advisor Mentoring & Hardening** | 2026-12-13 | `TODO` | Mandatory advisor mentoring done; E2E failure-mode drill + security/PII audit + backup cron complete. |
| **M4 — Final Deliverables Submission** | 2026-12-20 23:59 WIB | `TODO` | Project Brief PDF, Slides, 10-min Video, Owner User Guide PDF, GDrive model share, GitHub `.ZIP` (`100–200 MB`) submitted. |
| **M4b — 360 Peer Feedback** | 2026-12-20 to 12-22 17:00 WIB | `TODO` | Every team member submits individual 360 Feedback form (`Playbook:724`). |
| **M5 — UMKM Controlled Demo & Survey** | 2026-12-24 to 12-31* | `TODO` | Namirims Owner live demo completed + final survey submitted. *Confirm `Playbook:660` (Dec 14–21) vs `Playbook:935` (Dec 24–31) with Asah cohort committee.* |

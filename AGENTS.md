# Namirims Catering (`A26-CS120`) — Coding Agent Guardrails

Read this BEFORE editing any file. Violations cause cross-track breakage or Asah 2026 grading penalties.

## 1. Source-of-Truth Hierarchy (Zero Documentation Drift)
1. **`docs/TECHNICAL_BLUEPRINT.md`** — Frozen architecture, 17-table PG16 DDL, and Contracts 1–6. **Do NOT invent tables, columns, endpoints, status enums, or env vars outside this file.**
2. **`docs/PROJECT_TRACKER.md`** — Locked decisions (`CONF-01..05`), 42 features (`F-*`), track backlog DAG, and milestones. Check off items ONLY after empirical verification passes.
3. **`docs/Asah_2026_Capstone_Playbook.md`** — Grading rubrics & submission limits.
4. **Historical Reference Only:** `docs/PRODUCT_BIBLE.md`, `docs/AE_BIBLE.md`, and `docs/Submission Stuff/*` may contain superseded drafts (e.g. `Intern-Decision-4B`, `[TEMP]` DDL). **If anything conflicts with `docs/TECHNICAL_BLUEPRINT.md`, `TECHNICAL_BLUEPRINT.md` wins.**
5. **Contract Change Rule:** Need a new field, route, or env var? Update `docs/TECHNICAL_BLUEPRINT.md` (and `.env.example` if env var) FIRST and get Tech Lead sign-off. Never silently diverge in code. Do NOT spawn extra docs/notes when updating existing docs suffices.
6. **Zero Legacy & Zero Compat-Shim Rule (Pre-Launch 4-Week Greenfield):** Never leave deprecated aliases, backwards-compatibility shims, dual-schema fallbacks, dead flags, or stale terminology in code or active docs. When a name, enum, route, or schema changes, delete/update every reference cleanly in the same PR. *(Only keep frozen rubric evidence: historical 9-model benchmark tables, `docs/Logbook/`, `docs/Screenshot Interview/`, and `docs/Submission Stuff/`.)*

## 2. Strict Track Ownership Boundaries
Do not edit files outside your track folder unless fixing an approved cross-track contract:

| Folder | Owner | Responsibility | Hard Boundary |
| :--- | :--- | :--- | :--- |
| `fs/frontend/` | `FS` | React + Vite + Tailwind + Shadcn + Recharts SPA | Mobile-first (`375px` primary); `Axios` with `withCredentials: true`. |
| `fs/backend/` | `FS` | Node.js 20 + Express (`/api/v1/*`) + PG16 migrations/workers | **SOLE PostgreSQL writer.** Never bypass via `ae/` or `ds/`. |
| `ae/` | `AE` | FastAPI `ae-api` (`--workers 1`), `palipi/`, `datasets/`, `reports/`, `tests/` | **NEVER connect `ae-api` to PostgreSQL.** All persistence goes via `fs-api /internal/*`. Keep `palipi/`, `datasets/`, `reports/`, `models/` together under `ae/` (`C.ROOT` invariant). |
| `ds/` | `DS` | `allergens/allergen_ner.py`, notebooks, synthetic CSV, `DATA_DICTIONARY.md`, `seed_analytics.sql` | `ds/allergens/allergen_ner.py` MUST be **pure Python stdlib** (zero PyTorch/spaCy/pandas) matching Contract 5 signature. |
| `infra/` & root configs | `OPS` | `docker-compose.yml`, `infra/Caddyfile`, `infra/Dockerfile.caddy`, `.env.example`, `.gitignore`, `.dockerignore` | Caddy serves SPA + `/api/v1/*` + `/ai/docs` + `/ai/openapi.json` + key-gated `/ai/v1/*`; MUST return `404` for `/internal/*`. |

## 3. Non-Negotiable Architecture Invariants (Do Not Break)
1. **PVE / "Super Friendly Autofill":** Zero autonomous DB mutations from `PaLiPi` or external `9router`. Every Student & Admin workflow MUST work 100% manually when `ae-api` and `llama-server` are stopped.
2. **Database Concurrency & Watermarks (`fs/backend/`):**
   - Acquire `pg_advisory_xact_lock(hashtext('cust:' || customer_id::text))` on ALL delivery mutations (`student/skips`, `admin/deliveries`, `hitl/approve`, `subscriptions/approve`, midnight cron).
   - Acquire `pg_advisory_xact_lock(hashtext(chat_key))` on HITL ingest & approve; approve MUST verify `expected_version` + `last_turn_id` (else `409 Conflict` + `latest_draft`).
   - `catering_deliveries` uses partial unique index `uq_deliveries_active_slot` (`WHERE status IN ('SCHEDULED','SKIPPED','DELIVERED')`) so `CANCELLED` rows never block re-scheduling.
3. **Derived Quota & Meal Conservation:**
   - Never add a mutable `remaining_quota` column; compute `COUNT(SCHEDULED)` on read.
   - `POST /student/skips`: requires `SCHEDULED` before cutoff -> flips to `SKIPPED` + appends `+1` tail row on next unoccupied `delivery_days x sessions_allowed` slot.
   - `DELETE /student/skips/:deliveryId`: requires `SKIPPED`, before cutoff, and `tail.id != target.id` -> flips to `SCHEDULED` + deletes latest tail row.
   - Both `POST /admin/deliveries/finalize-session` and midnight WIB cron flip past `SCHEDULED -> DELIVERED` and mark 0-meal subscriptions `EXHAUSTED`.
4. **Timezone & Cutoffs (`Asia/Jakarta`):**
   - Morning (Pagi) cutoff default `< 21:00 WIB` (H-1 evening), Afternoon (Sore) cutoff default `< 12:00 WIB` (Hari H), configurable via `app_config['skip_cutoffs']` and synced between both FS and AE.
   - Always convert tz-aware timestamps (`Z`/offsets) to `Asia/Jakarta` before comparing cutoffs; never strip `tzinfo` blindly.
5. **WhatsApp, Living Buffer & Outbox Safety (`ae/` + `fs/`):**
   - Verify WAHA `HMAC-SHA512`; ignore groups/status/broadcast/channels; drop bot echoes (`fromMe && source == "api"`).
   - Short-circuit on `duplicate: true` (`wamid` dedup) without resetting the 2.5s debounce timer.
   - Normalize `PaLiPi` `action=None` -> `"CUTOFF_REJECTED"` and `session=None` -> `"unspecified"` before `/internal/hitl/ingest`.
   - If ingest returns `ignored_stale: true`, skip BOTH `hitl_drafts` upsert and `outbox_messages` insert.
   - Never `DELETE` `chat_messages` (soft-archive via `consumed_by_draft_id`). Write `sender_role='bot'` ONLY after WAHA `200 OK`. Cap outbox retries at `attempts >= 8 -> FAILED`.
   - Agentic Reply Mode (active per Admin-configured weekly `bot_schedule` rules or manual `AGENTIC` override, any time of day) calls a genuine proprietary LLM via `9router` (`LLM_BASE_URL`/`LLM_MODEL`), uses time-neutral wording, never claims approval, refuses out-of-context prompts, skips reply when latest turn is `admin`, and falls back after 30s timeout.
6. **Auth, Input Hygiene & Security:**
   - Same-origin HttpOnly `SameSite=Lax; Secure` JWT cookie (required for iOS Safari `EventSource` SSE).
   - Normalize all phone inputs (`strip non-digits; leading 0 -> 62`); coerce empty `email=""` -> `NULL`.
   - Rate-limit `POST /api/v1/auth/otp/request` (`1/60s/phone` + `10/15m/IP`); `RESET_PASSWORD` returns generic `200 OK` without leaking account existence.
   - Hard-block `DEV_OTP_BYPASS` whenever `NODE_ENV=production`.
   - `ae-api` MUST expose Swagger at `/ai/docs` + `/ai/openapi.json` with `APIKeyHeader` (`X-Internal-Api-Key`).

## 4. Explicit YAGNI Cuts & Hard Bans
- **DO NOT BUILD:** live/production payment auto-debit; GPS courier tracking; P&L accounting; separate Streamlit dashboard; Vector DB (FAISS/Chroma); 2nd sentiment model; `quota_ledger` table; in-repo webhook simulator (simulator lives in separate `namirims-sim` repo).
- **Optional `P1` FS-Only Sandbox Payment Gateway:** Allowed strictly AFTER `FS-01..FS-07` are complete, in **Sandbox/Test mode only** (zero live credentials, secrets in `.env` only, webhook signature verified). Must reuse the exact `PENDING_PAYMENT -> ACTIVE` + `pg_advisory_xact_lock` slot-materialization TX, keep manual Admin `approve`/`reject` 100% functional as fallback, and update `docs/TECHNICAL_BLUEPRINT.md` Contract 1 & `.env.example` first if adding columns/env vars.
- **NEVER COMMIT:** `.env`, API keys/secrets, `**/models/` or `*.gguf`, raw `*.xlsx`, real customer PII, scratch scripts (`*_v2.py`, `temp_*`), or `node_modules/` / `dist/`. Repo GitHub `.ZIP` MUST stay `<= 200 MB` (currently `~10 MB`).

## 5. Verification & Commit Protocol
Before claiming any task done:
1. Run track tests and prove pass:
   - `AE`: `.venv/bin/python ae/tests/test_pipeline.py` (plus `pytest ae/tests/` once added)
   - `FS`: backend & frontend lint/build/tests under `fs/`
   - `DS`: `pytest ds/tests/`
2. Check `git status -s` — zero stray files, zero unintended cross-track edits, zero secrets.
3. Update `docs/PROJECT_TRACKER.md` checkboxes/task status ONLY when Acceptance Criteria (DoD) are verified.
4. Use Conventional Commits: `<type>(<scope>): <imperative summary>` (e.g. `feat(fs): add student skip calendar`, `fix(ae): handle waha @lid fallback`).

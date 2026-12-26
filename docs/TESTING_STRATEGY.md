# Testing strategy

What is tested, where, and what testing cannot protect. Run everything with [`scripts/test-all.sh`](../scripts/test-all.sh). Pull requests and `main` deploys run the same [`ci.yml`](../.github/workflows/ci.yml).

## 1. Layers

| Suite | Runs against | Catches |
| :--- | :--- | :--- |
| `fs/backend/test` | Real app on real PostgreSQL 16 | Wrong meals, money, permissions, races, migrations, crashes |
| `fs/frontend/test` | Pure logic under `node --test` | Cutoff, formatting and review rules in any browser timezone |
| `ae/tests` | In-process AE with a virtual clock and stubbed HTTP | Webhook security, debounce, decision normalisation, LLM failure |
| `ds/tests` | Runner, extractor, seed SQL on PostgreSQL 16 | Unstable forecasts, missed allergies, broken seed |
| `tests/integration` | fs-api + ae-api + Caddy + PostgreSQL as processes | Contract mismatches between services, outages, restarts, edge leaks |
| `fs/frontend/e2e` | Production bundle in Chromium at 375, 768, 1440 px | Broken journeys, accessibility, realtime updates |
| `tests/security` | The whole stack | Missing authorisation, IDOR, injection, upload attacks |
| `tests/load` | The whole stack | Slow cutoff rush, leaks, lost webhooks |
| `tests/dr` | `scripts/backup-db.sh` | Backups that cannot be restored |

Rules: PostgreSQL is always real, because locks, partial indexes and constraints carry the business rules. Only WhatsApp, llama-server, 9router and Google are stubbed. Time is injected, never waited for. Components are tested in Playwright and not in a second jsdom stack: the risks here are focus, layout, cookies and SSE, which jsdom does not reproduce.

`npm run test:coverage --prefix fs/backend` fails below 90% lines and branches in `services` and `middleware`, or below 85% in all of `src`. `ae` fails below 90% in `ae/app`. On a busy machine set `TEST_CONCURRENCY=1`. Random meal histories print their seed: repeat one with `MEALS_SEED=<seed>`.

## 2. fs-api route matrix

Every route also returns `400` for malformed JSON, `413` above 32 KiB (3 MiB for proofs) and the Contract 4 envelope for every error. `/api/v1/admin/*` answers `401` without a session and `403` to a student. `/api/v1/student/*` answers `401` without a session and `403` to an admin. `/internal/*` answers `401` without the key and is `404` through Caddy. `tests/security` fails if a route exists in code but not here.

| Route | Success | Validation | Conflict and other |
| :--- | :--- | :--- | :--- |
| `GET /api/v1/health` | 200 | | 503 database down |
| `GET /api/v1/packages` | 200 | | |
| `GET /api/v1/menus` | 200 | | |
| `GET /api/v1/menus/:id/photo` | 200 | | 404 `PHOTO_NOT_FOUND` |
| `POST /api/v1/auth/otp/request` | 200 | 400 | 429 phone or IP, 503 WhatsApp down (never for a reset) |
| `POST /api/v1/auth/register` | 201 | 400, 400 `INVALID_OTP` | 409 `USER_EXISTS`, 429 |
| `POST /api/v1/auth/reset-password` | 200 | 400, 400 `INVALID_OTP` | 429 |
| `POST /api/v1/auth/login` | 200 | 400 | 401 `INVALID_CREDENTIALS`, 429 |
| `POST /api/v1/auth/logout` | 200 | | |
| `GET /api/v1/auth/me` | 200 | | 401 |
| `GET /api/v1/auth/google/config` | 200 | | |
| `POST /api/v1/auth/google` | 200 | | 401 token or nonce, 403 cross-site, 409, 429 |
| `GET /api/v1/auth/google/status` | 200 | | 401 expired |
| `POST /api/v1/auth/google/otp` | 200 | 400 | 401, 403, 409, 429, 503 |
| `POST /api/v1/auth/google/verify` | 200 | 400 | 401, 403, 409 |
| `GET /api/v1/student/dashboard` | 200 | | |
| `POST /api/v1/student/subscriptions` | 201, 200 reused | 400 | 404 package, 409 `TOO_MANY_PENDING` |
| `GET /api/v1/student/subscriptions/:id/checkout` | 200 | | 404 |
| `PATCH /api/v1/student/subscriptions/:id/checkout` | 200 | 400 | 404, 409 |
| `PUT /api/v1/student/subscriptions/:id/proof` | 200 | 400 image or address | 404, 409, 413, 429 |
| `GET /api/v1/student/subscriptions/:id/proof` | 200 | | 404 |
| `DELETE /api/v1/student/subscriptions/:id` | 200 | | 404, 409 |
| `POST /api/v1/student/skips` | 200 | 400 | 404, 409 cutoff or status |
| `DELETE /api/v1/student/skips/:deliveryId` | 200 | 400 | 404, 409 cutoff, status or `NO_SCHEDULED_TAIL` |
| `PATCH /api/v1/student/profile` | 200 | 400 | |
| `GET /api/v1/admin/hitl` | 200 | | |
| `POST /api/v1/admin/hitl/:id/approve` | 200 | 400 | 404, 409 `STALE_DRAFT` with `latest_draft`, 409 slot, cutoff, dietary |
| `POST /api/v1/admin/hitl/:id/reject` | 200 | 400 | 404, 409 |
| `POST /api/v1/admin/hitl/:id/link-customer` | 200 | 400 | 404, 409 |
| `POST /api/v1/admin/hitl/:id/resume-bot` | 200 | 400 | 403, 404, 409 |
| `GET /api/v1/admin/manifest` | 200 | 400 | |
| `PATCH /api/v1/admin/deliveries/:id` | 200 | 400 | 404, 409 `DELIVERY_SLOT_CONFLICT` or `NO_SCHEDULED_TAIL` |
| `POST /api/v1/admin/deliveries/finalize-session` | 200 | 400 | |
| `GET /api/v1/admin/subscriptions` | 200 | | |
| `GET /api/v1/admin/subscriptions/:id/proof` | 200 | | 404 |
| `POST /api/v1/admin/subscriptions/:id/approve` | 200 | | 404, 409 |
| `POST /api/v1/admin/subscriptions/:id/reject` | 200 | 400 | 404, 409 |
| `GET /api/v1/admin/customers` | 200 | | |
| `POST /api/v1/admin/customers` | 201 | 400 | 409 phone or email |
| `PATCH /api/v1/admin/customers/:id` | 200 | 400 | 404, 409 |
| `GET /api/v1/admin/audit-logs` | 200 | | |
| `GET /api/v1/admin/config` | 200 | | |
| `PUT /api/v1/admin/config` | 200 | 400 | 409 `CONFLICT` stale `bot_faqs` revision |
| `POST /api/v1/admin/config/faq-preview` | 200 | 400 | 503 AE unavailable |
| `GET /api/v1/admin/menus` | 200 | | |
| `POST /api/v1/admin/menus` | 201 | 400 | |
| `PATCH /api/v1/admin/menus/:id` | 200 | 400 | 400 `INVALID_ID`, 404 `MENU_NOT_FOUND` |
| `PUT /api/v1/admin/menus/:id/photo` | 200 | 400 | 404 `MENU_NOT_FOUND`, 413 `PHOTO_TOO_LARGE`, 415 `UNSUPPORTED_MEDIA_TYPE`, 429 |
| `DELETE /api/v1/admin/menus/:id/photo` | 200 | | 400 `INVALID_ID`, 404 `MENU_NOT_FOUND` |
| `GET /api/v1/admin/menu-schedule` | 200 | 400 `INVALID_DATE_RANGE` | |
| `PUT /api/v1/admin/menu-schedule` | 200 | 400 | 404 `MENU_NOT_FOUND` |
| `POST /api/v1/admin/menu-schedule/copy-week` | 200 | 400 | |
| `POST /api/v1/admin/wa/pair-code` | 200 | 400 | 503 AE down |
| `GET /api/v1/admin/wa/qr` | 200 | | 503 AE down |
| `GET /api/v1/admin/wa/status` | 200 | | 503 AE down |
| `POST /api/v1/admin/wa/logout` | 200 | | 503 AE down |
| `GET /api/v1/admin/stream` | 200 SSE | | |
| `GET /api/v1/admin/analytics/forecast` | 200 | 400 | 404 edition |
| `GET /api/v1/admin/analytics/forecast/editions` | 200 | | |
| `GET /api/v1/admin/analytics/forecast/jobs/latest` | 200 | | |
| `POST /api/v1/admin/analytics/forecast/jobs` | 202 | 400 | 409 active job |
| `GET /api/v1/admin/analytics/forecast/editions/:editionId/evaluation` | 200 | 400 | 404 |
| `POST /api/v1/admin/analytics/forecast/editions/:editionId/evaluation/revisions` | 201 | 400 | 404, 409 |
| `GET /api/v1/admin/analytics/skips` | 200 | 400 | |
| `POST /api/v1/admin/analytics/skips/snapshots/:date/:session/revisions` | 202 | 400 | 409 |
| `POST /internal/auth/google/whatsapp` | 200 | 400 | |
| `POST /internal/chat/turns` | 200, `duplicate` | 400 | |
| `POST /internal/hitl/ingest` | 200, `ignored_stale` | 400 | |
| `GET /internal/chat/pending-episodes` | 200 | | |
| `POST /internal/wa/status-event` | 200 | 400 | |

## 3. ae-api route matrix

| Route | Access | Success | Errors |
| :--- | :--- | :--- | :--- |
| `GET /health` | Docker network | 200 `ok` or `degraded` | |
| `POST /internal/webhooks/waha` | HMAC-SHA512 | 200 queued, duplicate or ignored | 401 signature, 400 JSON |
| `POST /internal/wa/send`, `POST /internal/wa/pair-code` | Internal key | 200 | 401, 422, 502 WAHA |
| `GET /internal/wa/qr`, `GET /internal/wa/status` | Internal key | 200 | 401, 502 WAHA |
| `GET /ai/docs`, `GET /ai/openapi.json` | Public | 200 | |
| `POST /ai/v1/decision`, `POST /ai/v1/predict-intent` | Internal key, public through Caddy | 200 | 401, 422, 503 model |

## 4. State machines

| Entity | Transitions | Guard |
| :--- | :--- | :--- |
| Subscription | `PENDING_PAYMENT` → `ACTIVE` (approve) or `CANCELLED` (reject, student cancel). `ACTIVE` → `EXHAUSTED` at zero `SCHEDULED` meals, and back when an admin reschedules one of its meals. There is no `REJECTED` status. | Customer lock, then row lock |
| Payment | `UNPAID` → `SUBMITTED` → `VERIFIED` or `REJECTED`. `REJECTED` → `SUBMITTED` when re-upload is allowed. | Subscription row lock |
| Delivery | `SCHEDULED` ⇄ `SKIPPED` before cutoff, moving one tail meal. An admin may do the same after the cutoff. `SCHEDULED` → `DELIVERED` by finalize or midnight. Admin override sets any status. `CANCELLED` frees the slot. | Customer lock and `uq_deliveries_active_slot` |
| HITL draft | Open (`DRAFT_PENDING`, `PROCESSING_DEGRADED`) → `APPROVED` or `REJECTED`. Every ingest or link raises `version`. Stale or replayed ingest changes nothing. | Chat lock, `expected_version`, `last_turn_id` |
| Outbox | `PENDING` → `SENT`, or retry after 30 s doubling to 1 h, then `FAILED` at attempt 8. Held chats wait. | `FOR UPDATE SKIP LOCKED` |
| Snapshot job | `QUEUED` → `SUCCEEDED`, or `RETRY_WAIT` every 30 min | `SKIP LOCKED`, unique version |
| Forecast job | `QUEUED` → `RUNNING` → `SUCCEEDED`, `RETRY_WAIT` or `FAILED`. A 3-minute lease recovers a crashed run. | Session advisory lock, attempt number |

## 5. Contract drift

Found by running the Blueprint DDL and the migrations side by side (`tests/integration`) and by reading both sides. None of these is changed in code; each needs the Tech Lead's decision.

| Blueprint | Reality | Effect |
| :--- | :--- | :--- |
| `POST /admin/hitl/:id/resume-bot` | Not implemented, and nothing else clears `owner_takeover` | One escalation silences the bot and blocks receipts for that chat permanently |
| Dossier has `account_access`, `subscription_status`, `pending_skips` | fs-api never sends them | Every quota, address, status and delivery question escalates |
| `outbox_messages.deescalation_attempted` and the flag in both directions | No column, never sent or stored | The bot can ask for clarification again and again |
| 17 tables, migrations 001 to 004 | 18 tables, 001 to 007 (`subscription_payments`, `room_detail` 255, `menu_preferences`) | Blueprint DDL no longer builds the product |
| Contract 4 route list | Five checkout and proof routes and the admin proof route are undocumented | |
| Contract 6 | `AE_TIMEOUT_MS`, `PORT`, `COOKIE_NAME`, `WAHA_SESSION`, `AGENT_BOT_TIMEOUT_SEC`, `LIVING_BUFFER_DEBOUNCE_SEC`, `PALIPI_MAX_PROMPT_CHARS`, `PALIPI_SKIP_WARMUP`, `AE_SKIP_RECOVERY` are read but undocumented | |
| `LLM_MODEL=ag/gemini-4-hydrogen-low` | `-medium` in `.env.example`, `gemini-2.5-flash` as Compose default | A missing variable silently changes the model |
| Outbox polls every 2 s | 5 s | Replies start up to 3 s later |
| `infra/Dockerfile.caddy`, `infra/backup_pg.sh` | `infra/Dockerfile`, `scripts/backup-db.sh` | |
| Private repository | Public on GitHub | Playbook compliance |
| `pending-episodes` is read once, at `ae-api` start | Works as written. `ae-api` repeats lost requests itself, but gives up after about 30 s | After a longer fs-api outage a message waits for the customer's next one, or for a restart of `ae-api` |
| A WhatsApp send that takes over 4.2 s has an unknown outcome | It counts as failed and is sent again, up to 8 times | A customer can get a message twice when WAHA is very slow. Not sending again would risk losing it instead |
| Nothing about sessions after a password reset | Existing sessions stay valid for up to 7 days | A reset does not lock out someone who is already signed in |
| `otp/request` allows 10 requests per 15 min per IP, proof upload 20 | Works as written, but a whole dormitory can share one public IP | An evening rush can lock out new students on dorm Wi-Fi |

Two Blueprint passages were changed together with their fixes and need the same sign-off: an admin's skip now adds a replacement meal like a student's, and a password reset no longer waits for the WhatsApp send, because the waiting time revealed which numbers have an account.

## 6. What testing cannot prevent

99.99% allows 4.38 minutes of downtime per month. One server cannot promise that. Ranked by expected loss:

| Risk | Why tests do not help | Typical outage | Next step |
| :--- | :--- | :--- | :--- |
| The VPS is lost (host failure, Oracle reclaims an Always Free instance) | One machine holds the app, the database **and** its backups | Hours, up to 24 h of data | Copy backups off the server, then streaming replica plus WAL archiving (PITR) elsewhere |
| Nobody notices | No external probe, no alert on `FAILED` outbox rows, disk, backup age or WAHA status | Until a customer complains | External monitor running `scripts/fs-acceptance.sh --json` every minute, alerting outside WhatsApp |
| Kernel patch, Docker or VPS reboot | Everything restarts together | 1 to 5 min each | Second node with a floating entry point |
| Traefik or Coolify restart, bad proxy file | Shared single ingress | 10 to 60 s each | Second ingress behind Cloudflare load balancing |
| Disk full | Proof images (3 MiB each) live in PostgreSQL and are copied into 14 daily dumps on the same disk | Writes stop | Disk alert at 80%, proofs in object storage |
| PostgreSQL restart or upgrade | Single instance | 10 to 60 s, requests get 503 | Replica with failover |
| WhatsApp session logged out | Needs a human with the phone | OTP sign-up and replies stop; everything else works | Alert on `wa_status`, second login channel |
| Certificate or DNS failure | Let's Encrypt and Cloudflare are external | Total | Expiry alert at 14 days |
| AE deploys are not staged | `deploy.yml` triggers the AE before the web release, has no health gate and no rollback, and uses the mutable `:latest` tag | AI and OTP down until fixed by hand | Promote by digest with the same blue/green rollout |
| llama.cpp image is unpinned | `:server` can change on any pull | AI degraded, manual flow works | Pin a build tag |

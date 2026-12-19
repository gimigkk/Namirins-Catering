# FS Full-Stack MVP Execution Plan

Date: 2026-12-19 (WIB)
Branch: `feat/fs-fullstack-mvp`
Base: `ops/namirims-vps` + `fs/frontend` from `main` + `ae/tests/test_ooc_refusal.py`
Deadline: cut-off MA#4 2026-12-22 23:59 WIB. Demo to UMKM 2026-12-24 to 2026-12-31.

## 1. Goal

Make `fs-api` serve the complete Contract 4 API and serve the built React frontend from Caddy, so the admin and student flows work end to end on `https://namirims.raftfeed.dev` without AE or WA running.

Definition of done:
- `fs/backend` tests pass locally.
- `fs/frontend` builds with `npm run build`.
- `docker compose config` passes with the documented env vars.
- Caddy serves the SPA at `/` and proxies `/api/v1/*` to `fs-api:4000`.
- `/api/v1/health` returns 200.
- All Contract 4 endpoints return the standard JSON envelope or the documented success payload.
- Admin can approve HITL drafts, approve subscriptions, edit manifest, finalize a session, create customers, edit config, read analytics, and stream SSE.
- Student can register, login, see dashboard, request a subscription, skip and unskip before cutoff, and edit profile.
- No public `/internal/*` route is reachable through Caddy.
- Owner guide and demo script exist.

## 2. Current State

- `main`: frontend from Apta is present and `npm run build` passes. Backend is empty.
- `ops/namirims-vps`: backend foundation, Postgres migration, seed, Dockerfile, compose, and Caddy are present. Frontend is only `.gitkeep`.
- `feat/fs-01-foundation`: foundation plus `/api/v1/health`, tests, and migration. It is already contained in `ops/namirims-vps`.
- Live `https://namirims.raftfeed.dev`: `/api/v1/health` returns 200, `/` returns 404, all other tested endpoints return 404.
- `fs/backend/src/app.js` currently mounts only health and the JSON 404 fallback.
- `fs/backend/src/config.js` currently reads only `DATABASE_URL`, `NODE_ENV`, and `DEV_OTP_BYPASS`.
- `fs/frontend/src/lib/api.js` already calls the full Contract 4 surface. `App.jsx` already hydrates from the backend when `/health` succeeds and falls back to preview data otherwise.

## 3. Scope

In scope:
- Contract 4 public REST API.
- Contract 2 internal endpoints needed by `ae-api` and the outbox worker.
- Auth cookie, OTP, password login, admin/student guards.
- Student dashboard, subscriptions, skip and unskip, profile.
- Admin HITL queue, approve, reject, link customer.
- Admin manifest, delivery edit, finalize session, midnight WIB cron.
- Admin subscriptions, customers, audit logs.
- Admin config, WA proxy, analytics, SSE.
- Static frontend serving from Caddy.
- Unit and integration tests with fake DB objects where possible.
- Owner guide and acceptance script.

Out of scope:
- Rebuilding the frontend UI.
- New visual design work.
- AE model training or AE pipeline changes.
- WAHA pairing in CI.
- Payment gateway integration.
- `POST /api/v1/admin/analytics/upload` (P1).
- Changing Contract 1 tables or Contract 2 to 5 JSON fields without lead approval.

## 4. Architecture and Shared Conventions

Runtime: Node 20, Express 5, `pg`, Joi, `jsonwebtoken`, `cookie-parser`, `bcrypt`.
Database: PostgreSQL 16, migration `fs/backend/migrations/001_init.sql`.
Frontend: React + Vite, built to `fs/frontend/dist`.
Ingress: Cloudflare -> Traefik -> Caddy `:80` -> `fs-api:4000` and static SPA.

Conventions:
- API prefix: `/api/v1`.
- Error envelope: `{ "error": { "code": "...", "message": "...", "details": {} } }`.
- Success payloads: return the object shape the frontend already reads. Examples: `{ packages }`, `{ drafts }`, `{ customers }`, `{ subscriptions }`, `{ logs }`, `{ rows }`, `{ profile, subscription, deliveries }`.
- Timezone: all cutoff and date rules use `Asia/Jakarta` (WIB).
- Phone: strip non-digits, leading `0` becomes `62`. Reject values outside `^[0-9]{10,15}$`.
- Empty email string becomes `NULL`.
- Auth: JWT in HttpOnly cookie `namirims_session`, `SameSite=Lax`, `Secure` when `NODE_ENV=production`, 7-day expiry.
- JWT payload: `{ sub: user.id, role: user.role, phone: user.phone }`.
- Admin guard: role `ADMIN`. Student guard: role `STUDENT`.
- Internal auth: `X-Internal-Api-Key` must match `INTERNAL_API_KEY`.
- SSE: `Content-Type: text/event-stream`, 25s `: keepalive`, events `hitl.updated`, `manifest.updated`, `wa.status`. Each event sends `{ id, ts }` or the documented payload.
- Router factory pattern: each route module exports a factory that receives `{ db, guards, config, sse, ae, outbox }` as needed and returns an Express Router.
- Errors thrown by services use `Object.assign(new Error(message), { status, code, details })`. `middleware/errors.js` must map those fields to the standard envelope.
- No secrets in logs or responses. Do not return `password_hash`.

## 5. Shared Interfaces

`src/config.js` returns:
```js
{
  databaseUrl,
  nodeEnv,
  devOtpBypass,
  jwtSecret,
  internalApiKey,
  aeApiUrl,
  aeTimeoutMs,
  port,
  cookieName
}
```
Required env in production: `DATABASE_URL`, `JWT_SECRET`, `INTERNAL_API_KEY`, `AE_API_URL`.
Defaults: `PORT=4000`, `AE_TIMEOUT_MS=5000`, `COOKIE_NAME=namirims_session`.

`src/app.js` exports:
```js
createApp(database, config = testConfig)
```
`testConfig` has safe non-production values so existing `createApp(fakeDb)` tests keep working.

`src/middleware/auth.js` exports:
```js
createAuthGuards({ db, config }) -> { requireAuth, requireAdmin }
```
`requireAuth` sets `req.user` from the cookie. `requireAdmin` also requires `req.user.role === 'ADMIN'`.

`src/services/deliveries.js` exports:
```js
getRemainingQuota(client, customerId)
scheduleSubscriptionDeliveries(client, { subscriptionId, customerId, packageRow, startDate, source })
finalizeSession(client, { date, session })
expirePastScheduled(client, todayWib)
markExhaustedIfDone(client, subscriptionId)
```

`src/services/wib.js` exports:
```js
todayWib(now = new Date())
isBeforeCutoff(session, deliveryDate, now = new Date())
```

`src/services/sse.js` exports:
```js
createSseHub() -> { handler, publish(type, data), clientCount(), close() }
```

`src/services/ae-client.js` exports:
```js
createAeClient({ baseUrl, internalApiKey, timeoutMs }) ->
  { sendWaMessage, requestPairCode, getQr, getStatus, health }
```

`src/services/outbox.js` exports:
```js
createOutboxWorker({ db, ae, logger }) -> { runOnce, start, stop }
```

`src/services/hitl.js` exports:
```js
computeValidationWarnings(client, { chatKey, targetSlots, lastTurnId })
```

`src/services/manifest.js` exports:
```js
startMidnightCron({ db, logger }) -> { stop }
```

## 6. Ten Workstreams

Each workstream owns the listed files. Do not edit files owned by another workstream. Shared files are owned by WS10. If a needed interface is missing, implement the listed export in your own files and note the dependency.

### WS1 - Auth and Identity

Owner files:
- `fs/backend/src/routes/auth.js`
- `fs/backend/src/middleware/auth.js`
- `fs/backend/src/services/phone.js`
- `fs/backend/src/services/otp.js`
- `fs/backend/src/services/tokens.js`
- `fs/backend/test/auth.test.js`

Endpoints:
- `POST /auth/otp/request` body `{ phone, purpose }`. Purpose `REGISTER` or `RESET_PASSWORD`. Normalize phone. Enforce 1 OTP per 60s per phone and 10 requests per 15m per IP. `RESET_PASSWORD` for unknown phone returns generic 200 without sending. Send OTP synchronously via `ae.sendWaMessage({ chatId: phone + '@c.us', text })` with 5s timeout. Store hash, purpose, expires_at = now + 5m, attempts 0. `DEV_OTP_BYPASS` accepts `000000` and skips WA send only when not production.
- `POST /auth/register` body `{ phone, otp_code, password, full_name, email?, dorm_cluster?, room_detail?, dietary_notes?, allergens? }`. Verify OTP purpose `REGISTER` with attempts <= 5 and TTL. Create STUDENT user with bcrypt hash, `phone_verified=true`. Set cookie. Return `{ user }`.
- `POST /auth/reset-password` body `{ phone, otp_code, password }`. Verify OTP purpose `RESET_PASSWORD`. Update password hash. Return 200.
- `POST /auth/login` body `{ phone, password }`. Verify bcrypt. Reject inactive user. Set cookie. Return `{ user }`.
- `POST /auth/logout`. Clear cookie. Return 200.
- `GET /auth/me`. Require auth. Return `{ user }` without `password_hash`.

Acceptance:
- Cookie is HttpOnly, SameSite=Lax, Secure in production.
- OTP rows are consumed and cannot be reused.
- Tests cover phone normalization, OTP expiry, wrong code, rate limit, login success and failure, logout, and `GET /auth/me` guard.

### WS2 - Student Portal and Public Catalog

Owner files:
- `fs/backend/src/routes/public.js`
- `fs/backend/src/routes/student.js`
- `fs/backend/src/services/deliveries.js`
- `fs/backend/src/services/wib.js`
- `fs/backend/test/student.test.js`

Endpoints:
- `GET /packages` public. Return active packages ordered by price.
- `GET /student/dashboard`. Return active subscription, derived `remaining_quota = COUNT(SCHEDULED)`, upcoming `deliveries[]`, `skip_history[]`, and profile fields.
- `POST /student/subscriptions` body `{ package_id, start_date? }`. Create `PENDING_PAYMENT` subscription with `total_meals = package.meals_included`. Do not create deliveries until admin approves.
- `POST /student/skips` body `{ delivery_id }`. In a transaction, lock `pg_advisory_xact_lock(hashtext('cust:' || customer_id::text))`. Require delivery `status='SCHEDULED'`, owned by student, before WIB cutoff. Flip to `SKIPPED`, source `WEB_PORTAL`, append next free `delivery_days x sessions_allowed` tail row. Return updated dashboard or delivery.
- `DELETE /student/skips/:deliveryId`. Require `status='SKIPPED'`, before cutoff, and `tail.id != target.id`. Flip back to `SCHEDULED`, delete latest tail row. Return updated dashboard or delivery.
- `PATCH /student/profile` body partial `{ full_name, dorm_cluster, room_detail, dietary_notes, allergens[] }`. Validate lengths and allergen array. Return `{ profile }`.

Cutoff rules:
- Morning (Pagi): before 00:00 WIB on delivery date.
- Afternoon (Sore): before 12:00 WIB on delivery date.
- Past dates are never skippable.

Scheduling rules:
- Use package `delivery_days` (ISO 1=Mon..7=Sun) and `sessions_allowed` in morning then afternoon order.
- Start at `COALESCE(MAX(existing SCHEDULED slot), today_wib)` when approving a subscription.
- Skip occupied active slots.
- Tail row uses the next free slot after the current maximum.

Acceptance:
- Tests cover remaining quota, skip cutoff morning and afternoon, skip appends tail, unskip removes latest tail, cannot unskip non-latest tail, and profile patch.
- `GET /packages` works with fake DB.

### WS3 - Admin HITL

Owner files:
- `fs/backend/src/routes/admin-hitl.js`
- `fs/backend/src/services/hitl.js`
- `fs/backend/test/admin-hitl.test.js`

Endpoints:
- `GET /admin/hitl`. Return `{ drafts }` with open drafts and recent resolved drafts. Include `latest_draft` shape needed by frontend: `{ id, version, ai_action, target_slots, ... }`.
- `POST /admin/hitl/:id/approve` body `{ expected_version, override_payload?, send_receipt? }`. In a transaction, lock `pg_advisory_xact_lock(hashtext(chat_key))`. Require draft status open. Check `version === expected_version` and `last_turn_id >= MAX(unconsumed non-bot chat_messages.id)`. If stale, return 409 with `{ error: { code: 'STALE_DRAFT', message }, latest_draft }`. Apply `override_payload` (`target_slots[]` or `package_id` for `RENEW_PACKAGE`). If applying skip, mutate deliveries and append tail rows as needed. Soft-archive chat messages by setting `consumed_by_draft_id`. Set draft `APPROVED`, `resolved_by`, `resolved_at`. Insert `outbox_messages` row `APPROVE_RECEIPT` when `send_receipt !== false`. Publish SSE `hitl.updated`.
- `POST /admin/hitl/:id/reject`. Lock chat. Set `REJECTED`, soft-archive messages, publish SSE.
- `POST /admin/hitl/:id/link-customer` body `{ full_name, phone }`. Normalize phone. Create or reuse STUDENT user, set draft `customer_id`, return updated draft.

Validation warnings helper:
`computeValidationWarnings(client, { chatKey, targetSlots, lastTurnId })` returns array from:
`UNREGISTERED_PHONE`, `NO_ACTIVE_SUBSCRIPTION`, `NO_DELIVERY_ON_DATE`, `ALREADY_SKIPPED`, `PARTIAL_CUTOFF`, `CUTOFF_MISSED`.

Acceptance:
- Approve with stale version or newer unconsumed message returns 409 and does not mutate.
- Approve archives messages and enqueues receipt.
- Reject archives without manifest mutation.
- Tests cover approve success, stale version, stale watermark, reject, link customer, and validation warnings.

### WS4 - Admin Manifest, Deliveries, Finalize, Cron

Owner files:
- `fs/backend/src/routes/admin-manifest.js`
- `fs/backend/src/services/manifest.js`
- `fs/backend/test/admin-manifest.test.js`

Endpoints:
- `GET /admin/manifest?date=YYYY-MM-DD`. Default date today WIB. Return `{ date, deliveries }` grouped or flat as frontend expects. Include customer name, room, session, status, source, subscription id.
- `PATCH /admin/deliveries/:id` body `{ status }`. Allow `SCHEDULED`, `SKIPPED`, `DELIVERED`, `CANCELLED`. Set source `ADMIN_MANUAL`. If status becomes `DELIVERED` or `CANCELLED`, call `markExhaustedIfDone`. Publish SSE `manifest.updated`.
- `POST /admin/deliveries/finalize-session` body `{ date, session }`. Use `finalizeSession` service: flip `SCHEDULED` to `DELIVERED` for date and session, then mark affected subscriptions `EXHAUSTED` when zero `SCHEDULED` remain. Publish SSE.
- Midnight WIB cron in `services/manifest.js`: `startMidnightCron({ db, logger })` runs daily at 00:00 Asia/Jakarta, calls `expirePastScheduled(db, todayWib())`. Return `{ stop }`.

Acceptance:
- Finalize is idempotent.
- Subscription becomes EXHAUSTED only when zero SCHEDULED remain.
- Cron calculation uses WIB, not server local time.
- Tests cover manifest query, delivery status change, finalize, exhaustion, and cron next-run calculation.

### WS5 - Admin Subscriptions, Customers, Audit

Owner files:
- `fs/backend/src/routes/admin-subs.js`
- `fs/backend/src/routes/admin-customers.js`
- `fs/backend/src/routes/admin-audit.js`
- `fs/backend/src/services/audit.js`
- `fs/backend/test/admin-subs.test.js`

Endpoints:
- `GET /admin/subscriptions`. Return `{ subscriptions }` with customer name, phone, package name, status, total_meals, remaining_quota.
- `POST /admin/subscriptions/:id/approve`. Lock customer. Require `PENDING_PAYMENT`. Set `ACTIVE`, `approved_by`, `approved_at`. Schedule deliveries using `scheduleSubscriptionDeliveries` from `services/deliveries.js`. Publish SSE `manifest.updated` if hub passed.
- `POST /admin/subscriptions/:id/reject`. Require pending. Set `CANCELLED`.
- `GET /admin/customers`. Return `{ customers }` with active subscription summary and remaining quota.
- `POST /admin/customers` body `{ full_name, phone, email?, dorm_cluster?, room_detail?, dietary_notes?, allergens? }`. Normalize phone, coerce empty email to null, create STUDENT user with a random unusable password hash if no password supplied.
- `PATCH /admin/customers/:id` body partial profile fields. Return `{ customer }`.
- `GET /admin/audit-logs?limit=50`. Read-only SQL `UNION ALL` over `hitl_drafts` resolved rows, `subscriptions` approved rows, and `catering_deliveries` with `source='ADMIN_MANUAL'`. Order by timestamp desc, limit 50. Return `{ logs }`.

Acceptance:
- Approve creates the exact `delivery_days x sessions_allowed` schedule and skips occupied slots.
- Reject does not create deliveries.
- Customer phone and email normalization work.
- Audit query returns no duplicates and respects limit.
- Tests cover approve, reject, customer create and update, audit union.

### WS6 - Admin Config, WA Proxy, AE Client

Owner files:
- `fs/backend/src/routes/admin-config.js`
- `fs/backend/src/routes/admin-wa.js`
- `fs/backend/src/services/ae-client.js`
- `fs/backend/test/admin-config.test.js`

Endpoints:
- `GET /admin/config`. Return current `app_config` values with defaults for `bot_mode_override`, `bot_schedule`, `today_menu`, `sop_faq`, `wa_status`.
- `PUT /admin/config`. Validate and upsert allowed keys. Publish SSE `wa.status` only if WA status changed. Return updated config.
- `POST /admin/wa/pair-code` body `{ phone_number }`. Normalize phone. Proxy `ae.requestPairCode(phone)`. Return `{ code }`.
- `GET /admin/wa/qr`. Proxy `ae.getQr()`. Return `{ mimetype, data }` or 503 when AE unavailable.
- `GET /admin/wa/status`. Proxy `ae.getStatus()`. Return `{ status, me_phone }`. Handle AE unavailable with 503 and stable error code.

AE client:
- Base URL from config, header `X-Internal-Api-Key`.
- Timeout from config. Methods return parsed JSON. On timeout or network error throw `{ status: 503, code: 'AE_UNAVAILABLE' }`.
- `sendWaMessage({ chatId, text, sendSeen = true })` maps to `POST /internal/wa/send` body `{ chat_id, text, send_seen }`.
- `requestPairCode(phoneNumber)` maps to `POST /internal/wa/pair-code` body `{ phone_number }`.
- `getQr()` maps to `GET /internal/wa/qr`.
- `getStatus()` maps to `GET /internal/wa/status`.
- `health()` maps to `GET /health`.

Acceptance:
- Config upsert only allowed keys and returns merged config.
- WA proxy passes through AE response and maps failures to 503.
- Tests mock `fetch` for AE client and config routes.

### WS7 - Admin Analytics and SSE

Owner files:
- `fs/backend/src/routes/admin-analytics.js`
- `fs/backend/src/routes/admin-stream.js`
- `fs/backend/src/services/sse.js`
- `fs/backend/test/analytics.test.js`

Endpoints:
- `GET /admin/analytics/forecast?days=7`. Query latest `days` distinct `forecast_date` values from `ds_demand_forecasts`, not `CURRENT_DATE`. Return `{ rows, date_range, synthetic: true }`.
- `GET /admin/analytics/skips`. Return `{ rows, synthetic: true }` from `ds_skip_metrics`.
- `GET /admin/stream`. Admin cookie auth. Set SSE headers. Send initial `: connected` comment. 25s keepalive. Register client with hub. Remove on close. Publish `hitl.updated`, `manifest.updated`, `wa.status` events.

SSE hub:
- `handler(req, res)` writes headers and keeps connection open.
- `publish(type, data)` writes `event: type\ndata: JSON.stringify(data)\n\n` to all clients.
- `clientCount()` for tests.
- `close()` ends all clients.

Acceptance:
- Forecast uses latest available date window, so Dec 7 to 13 seed remains visible during Dec 14 to 31.
- SSE sends event and keepalive, removes disconnected clients.
- Tests cover forecast window SQL parameters, skip metrics, publish to multiple clients, cleanup.

### WS8 - Internal AE Endpoints and Outbox Worker

Owner files:
- `fs/backend/src/routes/internal.js`
- `fs/backend/src/services/outbox.js`
- `fs/backend/test/internal.test.js`

Endpoints:
- All require `X-Internal-Api-Key`.
- `POST /internal/chat/turns`. Persist chat message, dedupe by `wamid`. If duplicate return `{ duplicate: true, ... }`. Return `{ duplicate, turn_id, active_mode, bot_schedule, clock_wib, turns, customer_dossier, context_doc }` per Contract 2.
- `POST /internal/hitl/ingest`. Validate body. If `last_turn_id < MAX(unconsumed non-bot chat_messages.id)`, return `{ ignored_stale: true }` and do not upsert. Otherwise upsert open draft for chat, insert `ai_decision_logs`, compute validation warnings with `computeValidationWarnings`, publish SSE `hitl.updated`. Return `{ ignored_stale, draft_id, draft_status, draft_version, validation_warnings }`.
- `GET /internal/chat/pending-episodes`. Return chats within 12h, latest non-bot turn older than 5s, and `MAX(non-bot id) > GREATEST(open draft last_turn_id, max ai log last_turn_id)`. Include dossier and context doc.
- `POST /internal/wa/status-event`. Body `{ session, status, me_phone, detail }`. Upsert `app_config['wa_status']`. Publish SSE `wa.status`.

Outbox worker:
- `runOnce()` selects PENDING rows where `next_retry_at <= NOW()` ordered by id, locks `FOR UPDATE SKIP LOCKED`, sends via `ae.sendWaMessage`.
- On success set `SENT`, `sent_wamid`, `sent_at`, and if `record_as_bot_turn` insert bot chat message.
- On failure increment attempts, set `last_error`, set `FAILED` when attempts >= 8, else `next_retry_at` with exponential backoff.
- `start(intervalMs = 5000)` and `stop()` for server lifecycle.

Acceptance:
- Duplicate `wamid` returns duplicate and does not insert twice.
- Stale ingest does not create draft.
- Outbox retries and caps at 8.
- Tests use fake DB and fake AE client.

### WS9 - Deploy, Static Frontend, Caddy

Owner files:
- `infra/Caddyfile`
- `infra/Dockerfile` (new)
- `docker-compose.yml`
- `fs/frontend/.dockerignore` (new)
- `fs/backend/test/deploy.test.js` (optional, static config assertions)

Tasks:
- Build frontend in `infra/Dockerfile` multi-stage: `node:20-alpine` runs `npm ci` and `npm run build` in `fs/frontend`, then copy `dist` into `caddy:2-alpine` at `/srv`.
- Copy `infra/Caddyfile` into image. Keep `auto_https off` and trusted proxies.
- Caddy routes:
  - `/internal` and `/internal/*` return 404.
  - `/api/v1/*` reverse proxy to `fs-api:4000` with `flush_interval -1`.
  - `/ai/docs`, `/ai/openapi.json`, `/ai/v1/*` return 503 until AE deployed.
  - All other paths serve `/srv` with SPA fallback to `/index.html`.
- `docker-compose.yml` caddy service builds from `infra/Dockerfile` with context `.` instead of `image: caddy:2-alpine`.
- Keep healthcheck working.
- Verify `docker compose config` with dummy env values and `fs/frontend` `npm run build`.

Acceptance:
- `curl /` returns 200 HTML after deploy.
- `curl /api/v1/health` returns 200.
- `curl /internal/anything` returns 404.
- Static assets load.
- No secret values in Caddyfile or Dockerfile.

### WS10 - App Wiring, Config, Server, Docs, Acceptance

Owner files:
- `fs/backend/src/app.js`
- `fs/backend/src/config.js`
- `fs/backend/src/server.js`
- `fs/backend/src/middleware/errors.js`
- `fs/backend/package.json` (only if dependency adjustment is required)
- `fs/backend/test/config.test.js`
- `fs/backend/test/app.test.js` (update only for new wiring)
- `scripts/fs-acceptance.sh` (new)
- `docs/FS_OWNER_GUIDE.md` (new)
- `docs/FS_DEMO_SCRIPT.md` (new)

Tasks:
- Extend config with `JWT_SECRET`, `INTERNAL_API_KEY`, `AE_API_URL`, `AE_TIMEOUT_MS`, `PORT`, `COOKIE_NAME`. Keep production guard for `DEV_OTP_BYPASS`.
- Add `testConfig` fallback so `createApp(fakeDb)` tests still work.
- Update error handler to use `error.status`, `error.code`, `error.message`, `error.details`.
- Wire `cookieParser()`, `express.json`, `createAeClient`, `createSseHub`, `createAuthGuards`, all routers, `createOutboxWorker`, and `startMidnightCron`.
- Mount routers at:
  - `/api/v1` public router
  - `/api/v1/auth`
  - `/api/v1/student`
  - `/api/v1/admin/hitl`
  - `/api/v1/admin` manifest, subs, customers, audit, config, wa, analytics, stream
  - `/internal`
- Keep health route and 404 fallback.
- Server starts outbox worker and midnight cron after listen; stops both on SIGINT/SIGTERM.
- Write `docs/FS_OWNER_GUIDE.md`: env vars, migrate, seed, deploy, admin login, WA pairing, demo checklist, troubleshooting.
- Write `scripts/fs-acceptance.sh`: curl checks for health, packages, auth guard, admin guard, internal 404, SPA root. It may need cookies and env.
- Update tests to cover config validation and app routing with fake DB.

Acceptance:
- `node --check src/server.js` passes.
- Existing tests still pass after wiring once all modules exist.
- `npm test` passes.
- Docs include exact commands and no secrets.

## 7. Integration Order

1. Create branch `feat/fs-fullstack-mvp` from `ops/namirims-vps` and copy frontend from `main`.
2. Commit plan and dependency pin.
3. Run WS1 to WS10 in parallel on disjoint files.
4. Review each diff. Reject edits outside owned files.
5. Run `npm install` in `fs/backend` if package lock changed.
6. Run `npm test` in `fs/backend`. Fix failures in the owning workstream.
7. Run `npm run build` in `fs/frontend`.
8. Run `DOMAIN=example.test DATABASE_URL=postgres://u:p@db:5432/namirims JWT_SECRET=test-secret INTERNAL_API_KEY=test-internal-key docker compose config`.
9. Start local Postgres if available, run migration and seed, start `fs-api`, run `scripts/fs-acceptance.sh`.
10. Commit, push branch, open PR to `main` if requested.

## 8. Test Plan

Unit tests:
- Auth: phone normalization, OTP rate limit, OTP verify, login, logout, guards.
- Student: quota, cutoff, skip, unskip, tail rollover, profile.
- HITL: approve, stale version, stale watermark, reject, link customer, warnings.
- Manifest: list, patch status, finalize idempotent, exhaustion, cron.
- Subs: approve schedule, reject, customers, audit.
- Config: allowed keys, WA proxy, AE client timeout.
- Analytics: forecast window, skip metrics.
- SSE: headers, event format, keepalive, cleanup.
- Internal: dedupe, stale ingest, pending episodes, WA status event, outbox retry cap.
- App: health, 404 envelope, auth guards, internal key guard.

Integration tests:
- Start Express app with a fake in-memory DB object or a disposable Postgres if `TEST_DATABASE_URL` is set.
- Use `fetch` against `127.0.0.1:0`.
- Verify cookie round trip for login and `/auth/me`.
- Verify admin route rejects student and unauthenticated requests.
- Verify `/internal/*` rejects missing key and accepts correct key.

Manual acceptance:
- `curl -i https://namirims.raftfeed.dev/` returns HTML.
- `curl -i https://namirims.raftfeed.dev/api/v1/health` returns 200 JSON.
- `curl -i https://namirims.raftfeed.dev/internal/chat/turns` returns 404.
- Admin login, HITL approve, manifest finalize, subscription approve, customer create, config save, analytics load, SSE event.
- Student login, dashboard, skip before cutoff, unskip, profile save.

## 9. Risks and Guardrails

- Do not modify Contract 1 tables or Contract 2 to 5 JSON fields without approval. Use existing columns.
- Do not expose `/internal/*` through Caddy. Caddy must return 404.
- Do not log secrets, cookies, OTP codes, or password hashes.
- Do not run `DEV_OTP_BYPASS` in production.
- Do not make `POST /student/skips` mutate outside a transaction and advisory lock.
- Do not make `finalize-session` flip rows outside date and session.
- Do not use `CURRENT_DATE` for forecast window. Use latest distinct `forecast_date`.
- Do not let HITL approve ignore `expected_version` or `last_turn_id`.
- Do not add new dependencies unless necessary. `jsonwebtoken` and `cookie-parser` are already added.
- If PostgreSQL is unavailable locally, unit tests with fake DB still must pass. Live DB verification is a separate step.

## 10. Schedule

2026-12-19:
- 09:30 branch and plan committed.
- 09:45 WS1 to WS10 launched.
- 11:30 review diffs, integrate, run tests.

2026-12-20:
- Project Brief submission.
- Fix failures, deploy to `namirims.raftfeed.dev`, verify live.
- 360 Feedback window opens.

2026-12-21:
- Final class requirements and OpenJob RESTful API v2.
- Complete live E2E and owner guide.

2026-12-22:
- 23:59 cut-off MA#4. Freeze branch. No new scope.

2026-12-24 to 2026-12-31:
- Demo to UMKM. Use `docs/FS_DEMO_SCRIPT.md`.

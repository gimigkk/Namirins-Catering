# Namirims Catering — Admin Dashboard Improvement Specification

**Date:** 2026-12-19  
**Scope:** Admin Dashboard (`fs/frontend/src/App.jsx`, `components/AppShell.jsx`, `styles/app.css`, `lib/api.js`, `data/previewData.js`, `pages/admin/{HomePage,QueuePage,DraftDetailPage,ManifestPage,CustomersAnalyticsPage,AgenticSettingsPage}.jsx`)  
**Out of Scope:** `LandingPage.jsx`, `landing.css`, Student Portal, and backend schema/contract breaking changes.

---

## 1. Goals & User Context

- **Primary User:** Owner / primary operational manager of **Namirims Catering** serving Asrama IPB, Asrama Cifor, and surrounding student kosts in Bogor.
- **Primary Viewport & Ergonomics:** Single mobile phone (`375px` primary viewport) during pre-cutoff rush hours (`08:30 WIB` lunch cutoff, `15:00 WIB` dinner cutoff). Desktop split-screen (`>= 768px`) is progressive enhancement.
- **UI Mode:** Operate-mode dashboard — speed, scanability, zero silent data corruption, and 100% manual PVE fallback when AI/WA services are offline.

---

## 2. Locked Decisions (from `/interview`)

1. **Scope & Priority:** Fix all P0 operational logic bugs AND polish mobile-first `375px` UX together.
2. **5-Tab Primary Navigation:** Promote `ManifestPage` out of `HomePage` sub-state into a first-class top-level tab across both mobile bottom nav and desktop left rail:
   - `Beranda` · `Antrean` · `Manifes` · `Pelanggan` · `Bot`
   - Keep tab labels visible/readable on mobile and enforce `>= 44px` tap targets everywhere.
3. **Visual Density (`375px` Operate-mode):**
   - Hide/trim decorative header illustrations (`queue-inbox.png`, `review-call.png`, `urgent-chess.png`, `ops-toolbox.png`) and oversized 2-line display headers on mobile (`< 768px`); keep subtle/compact on desktop (`>= 768px`).
   - Hide the bottom navigation bar inside `DraftDetailPage` on mobile and replace it with a sticky bottom Approve / Reject action bar.
4. **Operational Features Required:**
   - **Live WIB Clock & Cutoff Status:** Real `Asia/Jakarta` WIB clock + lunch (`08:30`) / dinner (`15:00`) cutoff status & countdown on `HomePage` and `DraftDetailPage` (replace hardcoded `"Pagi, Rapid!"` and `"Senin, 2 Nov 2026 · 08:12 WIB"` in live mode; keep deterministic preview clock clearly badged only when `isPreviewMode === true`).
   - **Customer Edit + Allergen Picker:** Add Edit Customer modal (`PATCH /admin/customers/:id`) and canonical 9-allergen picker on both Add and Edit Customer modals, with `await`/`try-catch` error display (never close modal on API failure).
   - **Manifest Share / Copy:** Add Copy & WhatsApp-shareable plain-text summary button on `ManifestPage` grouped by `dorm_cluster` with portion counts, `dietary_notes`, and `allergens[]`.
   - **Irreversible Action Confirmations:** Confirmation modal (`Modal.jsx`) before `Tandai Sesi Terkirim` (`POST /admin/deliveries/finalize-session`), `Tolak Langganan`, and `Tolak Draft`.
   - **Plain Indonesian Operational Copy:**
     - `HITL` / `Antrean Message` → `Tinjau Chat` / `Antrean`
     - `Agentic` → `Bot WA` (tab label: `Bot`)
     - `Analitik DS` → `Prediksi Dapur`
     - Mode labels unified in Indonesian: `Otomatis (Ikut Jadwal)`, `Pasif (Hanya Catat)`, `Aktif (Balas Otomatis)`

---

## 3. P0 Logic & Contract Fixes (File-by-File)

### `DraftDetailPage.jsx` & `App.jsx` (HITL Meal Conservation & Cutoff Safety)
- **ADR-09 Quota Math:** `APPLY_SKIP` and `CANCEL_SKIP` MUST display and preserve `remaining_quota` delta `0` (explain `+1` / `-1` tail-slot shift rather than mutating quota count).
- **Dynamic Manifest Impact:** Compute Manifest impact against the actual selected `target_slots` date & session (`lunch` vs `dinner`, today vs future date) instead of hardcoding `'Manifes Siang Dapur'` and `'2026-11-02'`.
- **Dynamic Date Defaults:** Replace hardcoded `'2026-11-02'` / `'2026-11-03'` defaults with `todayWibIso()` (or preview date in preview mode).
- **No Silent `APPLY_SKIP` Fallback:** Stop defaulting `CUTOFF_REJECTED`, `CLARIFY`, or `DEGRADED_MANUAL` drafts to `APPLY_SKIP`. Require explicit Admin action selection (or clearly display cutoff-rejected / manual-review state) and show a client-side WIB cutoff warning (`08:30` / `15:00`) when Admin selects a past-cutoff slot.
- **`409 STALE_DRAFT` Conflict Handling:** On `409`, refetch the full draft and incoming messages via `hydrateFromBackend()` (or `GET /admin/hitl`), and preserve a visible conflict banner (`"Ada pesan WA baru masuk—tinjau ulang sebelum menyetujui"`) instead of unmounting via `key` change that wipes `errorMsg`.
- **Unlinked `@lid` Guard:** Disable direct `https://wa.me/<chat_key>` link when `customer` is unlinked and `chat_key` is a WAHA `@lid`; prompt `Tautkan Pelanggan` first.
- **Allergen Chip Completeness:** Render any non-canonical allergen present in `draft.allergens` alongside the 9 canonical chips so it can be inspected and removed.

### `App.jsx` & `lib/api.js` (SSE Stability, Auth Hygiene & Mutation Error Handling)
- **SSE Reconnect Loop Fix:** Depend the SSE `useEffect` on `currentUser?.id` / `Boolean(currentUser)` instead of the `currentUser` object reference so `EventSource` is not torn down and reopened on every hydrate.
- **Bounded SSE Reconnect:** Implement bounded exponential backoff reconnect on `EventSource` `onerror` instead of permanently degrading to 11-request/5s polling.
- **Preserve `manifestDate`:** Background SSE/poll refreshes must refetch manifest for the currently selected `manifestDate`, not overwrite it with `todayWibIso()`.
- **Auth & Preview Boundary:** When `/health` succeeds (`isPreviewMode === false`) and `/auth/me` returns `401`, clear `INITIAL_*` preview dummy data or show the loading/auth gate cleanly—never expose unbadged dummy data.
- **Mutation Safety:** Wrap `handleRejectDraft`, `handleLinkCustomer`, `handleChangeDeliveryStatus`, `handleFinalizeSession`, `handleAddCustomer`, `handleEditCustomer`, `handleApproveSub`, `handleRejectSub`, and `handlePairSubmit` in `try/catch` with visible error toast/banner and in-flight `busy` guards to prevent double-submits.
- **Remove Fake Retry Mock:** Remove `handleRetryParseDraft` local `setTimeout` mock in live mode (only expose retry when backed by real API/state or clarify manual fallback).

### `ManifestPage.jsx`
- **Date Respect:** Respect the clicked date from `HomePage` calendar in Live mode (remove `isPreviewMode ? date : todayWibIso()` override) and filter preview deliveries by `date` in Preview mode.
- **Cluster Filter Reset:** Reset `clusterFilter` when switching `lunch` ↔ `dinner`.
- **Operational Controls:** Add loading/error states, in-flight disabled state on delivery status `<select>`, confirmation modal for `finalize-session`, and Copy / WhatsApp-share manifest button.

### `HomePage.jsx`
- **Live Clock & Greeting:** Show real `Asia/Jakarta` WIB clock, `currentUser?.full_name` greeting in Live mode, and live cutoff status pill (`Siang < 08:30`, `Malam < 15:00`).
- **Remove Duplicate Metrics:** Eliminate the back-to-back duplicate Siang / Malam / Skip summary numbers in the hero card.
- **Weekly Matrix Integrity:** Do not present static 3-week `INITIAL_WEEKLY_LOAD` preview numbers as live DB data when `isPreviewMode === false` (derive from live manifest/forecast or label clearly).

### `CustomersAnalyticsPage.jsx`
- **Customer Edit + Allergen Picker:** Add Edit Customer modal (`PATCH /admin/customers/:id`) and 9-allergen picker to both Add and Edit modals.
- **WIB Formatting:** Format `sub.created_at` in `Asia/Jakarta` WIB instead of raw ISO UTC.
- **Dynamic Analytics Takeaways:** Replace hardcoded takeaway strings (`"Hari Minggu (13 Des)..."`, `"klaster Kost... 22,1%"`) with dynamically computed takeaways from fetched `ds_demand_forecasts` and `ds_skip_metrics`, preserving the explicit date range and synthetic badge per `TECHNICAL_BLUEPRINT.md`.
- **Mutation Guards:** Add loading/error states, `busy` guards, and reject confirmation on pending subscriptions.

### `AgenticSettingsPage.jsx`
- **Config Hydration Sync:** Sync `menuLunch`, `menuDinner`, and `sopFaq` when live `config` arrives (only while form is not dirty).
- **Minimal `PUT /admin/config` Payload:** Send only changed config keys (never send `wa_status`), rollback optimistic state on failure, and show `"Tersimpan"` ONLY after `PUT` resolves `200 OK`.
- **Schedule Validation & Mobile Timeline:** Compute `todayKey` in `Asia/Jakarta` WIB, validate `start !== end` on rule creation, and fix `text-[9px]` overlapping timeline labels on `375px`.

### `AppShell.jsx` & `styles/app.css`
- **5-Tab Navigation:** `Beranda`, `Antrean`, `Manifes`, `Pelanggan`, `Bot` with visible labels on mobile and `>= 44px` tap targets everywhere.
- **Consistent Root Headers:** Remove stray top-left back arrows on root tabs (`QueuePage`, `AgenticSettingsPage`).
- **Preview Badge Parity:** Show a consistent `"Data Pratinjau"` indicator on mobile across all admin pages when `isPreviewMode === true`.

---

## 4. Constraints & Explicit YAGNI Bans

- Zero backend schema or contract breaking changes (reuse existing `docs/TECHNICAL_BLUEPRINT.md` endpoints).
- **Banned:** Live payment auto-debit, GPS courier tracking, P&L accounting, Streamlit iframe, mutable `remaining_quota` column, extra 13th audit table, in-repo WA simulator, and autonomous AI DB mutations (PVE invariant).

---

## 5. Acceptance Criteria & Verification

1. `cd fs/frontend && npm run build` passes with zero errors.
2. Verified at `375x812` mobile and `1280x800` desktop in both Preview mode and Live mode:
   - All 5 primary tabs (`Beranda`, `Antrean`, `Manifes`, `Pelanggan`, `Bot`) reachable in 1 tap with `>= 44px` targets and zero horizontal overflow.
   - `DraftDetailPage` preserves ADR-09 quota delta `0`, dynamic session/date impact, explicit handling of `CUTOFF_REJECTED` / `DEGRADED_MANUAL`, sticky mobile Approve/Reject bar, and persistent `409` conflict banner.
   - `ManifestPage` respects selected date, confirms before `finalize-session`, and copies/shares clean kitchen summary.
   - `CustomersAnalyticsPage` supports Add + Edit Customer with allergens and dynamic DS takeaways.
   - `AgenticSettingsPage` syncs live config, avoids sending `wa_status`, and confirms save only on `200 OK`.

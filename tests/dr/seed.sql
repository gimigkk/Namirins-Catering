-- Synthetic data for every table, including the states a restore is most likely to lose.
BEGIN;
INSERT INTO users (id, role, phone, full_name, password_hash, dorm_cluster, room_detail, dietary_notes, allergens, phone_verified, google_sub)
SELECT ('00000000-0000-4000-9000-' || lpad(n::text, 12, '0'))::uuid, CASE WHEN n = 1 THEN 'ADMIN' ELSE 'STUDENT' END,
  '62811' || lpad(n::text, 8, '0'), 'Sintetis ' || n || ' O''Neil 🥗', 'x', 'Kost', repeat('Jl. ', n % 20), E'baris\tsatu\nbaris dua \\N',
  CASE WHEN n % 3 = 0 THEN ARRAY['udang', 'kacang, "tanah"'] ELSE '{}' END, TRUE, CASE WHEN n % 5 = 0 THEN 'google-' || n END
FROM generate_series(1, 200) n;
INSERT INTO phone_otps (phone, code_hash, purpose, expires_at) VALUES ('6281100000002', 'hash', 'REGISTER', NOW());
INSERT INTO phone_otps (purpose, link_hash, expires_at) VALUES ('GOOGLE_LINK', repeat('a', 64), NOW());
INSERT INTO packages (id, code, name, tier, meals_included, price_idr)
VALUES ('00000000-0000-4000-9001-000000000001', 'DR_HEMAT', 'Paket DR', 'hemat', 10, 120000);
INSERT INTO subscriptions (id, customer_id, package_id, status, total_meals, start_date)
SELECT ('00000000-0000-4000-9002-' || lpad(n::text, 12, '0'))::uuid, ('00000000-0000-4000-9000-' || lpad(n::text, 12, '0'))::uuid,
  '00000000-0000-4000-9001-000000000001', (ARRAY['PENDING_PAYMENT', 'ACTIVE', 'EXHAUSTED', 'CANCELLED'])[n % 4 + 1], 10, '2026-12-01'
FROM generate_series(2, 200) n;
-- A cancelled row and an active row share each first slot: only the partial unique index allows that.
INSERT INTO catering_deliveries (subscription_id, customer_id, delivery_date, session, status, source)
SELECT s.id, s.customer_id, '2026-12-01'::date + v.d, 'morning', v.status, 'ADMIN_MANUAL'
FROM subscriptions s CROSS JOIN (VALUES (0, 'CANCELLED'), (0, 'SCHEDULED'), (1, 'SKIPPED'), (2, 'DELIVERED')) AS v(d, status);
INSERT INTO subscription_payments (subscription_id, customer_id, reference_code, amount_idr, payment_status, proof_mime, proof_bytes, proof_size, proof_uploaded_at, menu_preferences)
SELECT id, customer_id, 'NMR-DR-' || right(id::text, 6), 120000, 'SUBMITTED', 'image/png', '\x89504e470d0a1a0a00ff00ff'::bytea, 12, NOW(), '["menu-kuah-tahu"]'
FROM subscriptions WHERE status = 'PENDING_PAYMENT';
INSERT INTO hitl_drafts (id, chat_key, wa_chat_id, customer_id, status, version, last_turn_id, ai_action, target_slots, owner_takeover, approved_actions)
VALUES ('00000000-0000-4000-9003-000000000001', '6281100000002', '6281100000002@c.us', '00000000-0000-4000-9000-000000000002', 'APPROVED', 3, 2, 'APPLY_SKIP', '[{"date":"2026-12-02","session":"morning"}]', FALSE, '[{"action":"APPLY_SKIP"}]'),
       ('00000000-0000-4000-9003-000000000002', '6281100000003', '6281100000003@c.us', '00000000-0000-4000-9000-000000000003', 'DRAFT_PENDING', 1, 4, 'ESCALATE_OWNER', '[]', TRUE, '[]');
INSERT INTO chat_messages (chat_key, wa_chat_id, wamid, sender_role, body, sent_at, consumed_by_draft_id)
SELECT '6281100000002', '6281100000002@c.us', 'dr-' || n, 'user', 'pesan ' || n || E'\n🙏', NOW(), CASE WHEN n <= 50 THEN '00000000-0000-4000-9003-000000000001'::uuid END
FROM generate_series(1, 100) n;
INSERT INTO ai_decision_logs (draft_id, chat_key, mode, model_name, input_turn_count, last_turn_id, raw_output, action, latency_ms)
VALUES ('00000000-0000-4000-9003-000000000001', '6281100000002', 'PASSIVE', 'stub', 2, 2, '{"a":"APPLY_SKIP"}', 'APPLY_SKIP', 12);
INSERT INTO outbox_messages (chat_key, wa_chat_id, body, kind, status, attempts)
VALUES ('6281100000002', '6281100000002@c.us', 'pending', 'APPROVE_RECEIPT', 'PENDING', 3), ('6281100000002', '6281100000002@c.us', 'failed', 'ADMIN_MANUAL', 'FAILED', 8);
INSERT INTO app_config (key, value) VALUES ('bot_mode_override', '"AUTO"');
-- menu_items is seeded by migration 008; schedule slots reference those canonical dishes by code.
INSERT INTO menu_schedule (menu_date, session, menu_item_id)
SELECT v.menu_date, v.session, mi.id
FROM (VALUES ('2026-12-01'::date, 'morning', 'menu-katsu-mentai'), ('2026-12-01'::date, 'afternoon', 'menu-kuah-tahu'),
             ('2026-12-02'::date, 'morning', 'menu-ceker-mayo'), ('2026-12-02'::date, 'afternoon', 'menu-teriyaki-bowl')) AS v(menu_date, session, code)
JOIN menu_items mi ON mi.code = v.code;
INSERT INTO ds_actual_snapshots (service_date, session, dorm_cluster, snapshot_version, delivered_count, skipped_count, scheduled_count, finalized_at)
VALUES ('2026-12-01', 'morning', 'Kost', 1, 5, 1, 6, NOW());
INSERT INTO ds_analytics_refresh_jobs (request_key, service_date, session, snapshot_version, finalized_at) VALUES ('admin:2026-12-02:morning:1', '2026-12-02', 'morning', 1, NOW());
COMMIT;
\ir ../../ds/seed_analytics.sql
INSERT INTO ds_forecast_evaluations (edition_id, revision_no, snapshot_refs, metrics) SELECT id, 1, '[]', '{"status":"ready"}' FROM ds_forecast_editions LIMIT 1;

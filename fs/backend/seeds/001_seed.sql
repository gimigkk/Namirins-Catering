-- Admin and package values are supplied through stdin and inserted with bound parameters.
-- Replaying defaults must never overwrite the Owner's settings.
INSERT INTO app_config (key, value) VALUES
  ('bot_mode_override', '"PASSIVE"'::jsonb),
  ('bot_schedule', '[]'::jsonb),
  ('today_menu', '{"morning":"","afternoon":""}'::jsonb),
  ('sop_faq', '""'::jsonb),
  ('wa_status', '{"session":"default","status":"STOPPED","me_phone":null,"detail":null}'::jsonb)
ON CONFLICT (key) DO NOTHING;

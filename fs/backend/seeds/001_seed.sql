-- Admin and package values are supplied through stdin and inserted with bound parameters.
-- Replaying defaults must never overwrite the Owner's settings.
INSERT INTO app_config (key, value) VALUES
  ('bot_mode_override', '"PASSIVE"'::jsonb),
  ('bot_schedule', '[]'::jsonb),
  ('skip_cutoffs', '{"morning_time":"21:00","morning_day_offset":-1,"afternoon_time":"12:00","afternoon_day_offset":0}'::jsonb),
  ('wa_status', '{"session":"default","status":"STOPPED","me_phone":null,"detail":null}'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- Store customer menu preference IDs on checkout payments (empty array = kitchen rotation).
ALTER TABLE subscription_payments
  ADD COLUMN menu_preferences JSONB NOT NULL DEFAULT '[]'::jsonb
  CHECK (jsonb_typeof(menu_preferences) = 'array');

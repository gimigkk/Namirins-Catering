-- 1. Reusable dish catalog (photos attached here, never on schedule rows)
CREATE TABLE menu_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(64) UNIQUE,
  name VARCHAR(120) NOT NULL,
  category VARCHAR(60) NOT NULL DEFAULT 'Bento',
  description VARCHAR(280) NOT NULL DEFAULT '',
  allergens TEXT[] NOT NULL DEFAULT '{}',
  default_photo_slot VARCHAR(32),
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

-- 2. Non-looping weekly menu schedule (14 slots/week: Mon-Sun x morning/afternoon)
CREATE TABLE menu_schedule (
  menu_date DATE NOT NULL,
  session VARCHAR(16) NOT NULL CHECK (session IN ('morning', 'afternoon')),
  menu_item_id UUID NOT NULL REFERENCES menu_items(id),
  updated_by UUID REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (menu_date, session)
);
CREATE INDEX idx_menu_schedule_item ON menu_schedule(menu_item_id);

-- 3. Seed the 6 canonical Namirims dishes (replaces hardcoded MENU_OPTIONS)
INSERT INTO menu_items (code, name, category, description, default_photo_slot) VALUES
  ('menu-katsu-mentai', 'Chicken Katsu Saus Mentai', 'Bento', '1 Porsi Bento, Selada & Timun Segar, Saus Sachet', 'hero-1'),
  ('menu-ayam-kecap-mie', 'Rice Bowl Ayam Kecap & Mie Pokcoy', 'Rice Bowl', '1 Porsi Bowl Hangat, Ayam Glaze, Mie & Sayur Pokcoy', 'hero-2'),
  ('menu-teriyaki-bowl', 'Rice Bowl Ayam Teriyaki Mix Sayur', 'Rice Bowl', 'Jagung, Wortel & Bakso, Taburan Bawang Goreng Renyah', 'hero-3'),
  ('menu-bento-asam-manis', 'Bento Ayam Saus Asam Manis & Buncis', 'Bento', 'Nasi Bawang Goreng, Ayam Crispy, Saus Terpisah', 'hero-4'),
  ('menu-ceker-mayo', 'Bento Ceker Kecap & Salad Mayo', 'Bento', 'Ceker Empuk Bumbu Kecap, Selada & Salad Wortel Mayo', 'menu-5'),
  ('menu-kuah-tahu', 'Nasi Kuah Kari & Tahu Goreng Tepung', 'Bento & Bowl', 'Kuah Dikemas Terpisah Anti Tumpah, Tahu Goreng Crispy', 'menu-6')
ON CONFLICT (code) DO NOTHING;

-- 4. Replace legacy today_menu and sop_faq KV rows with configurable skip_cutoffs
DELETE FROM app_config WHERE key IN ('today_menu', 'sop_faq');
INSERT INTO app_config (key, value) VALUES
  ('skip_cutoffs', '{"morning_time":"21:00","morning_day_offset":-1,"afternoon_time":"12:00","afternoon_day_offset":0}'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- 5. Delivery days: Senin-Minggu ([1..7])
ALTER TABLE packages ALTER COLUMN delivery_days SET DEFAULT ARRAY[1,2,3,4,5,6,7];
UPDATE packages SET delivery_days = ARRAY[1,2,3,4,5,6,7]::SMALLINT[] WHERE delivery_days = ARRAY[1,2,3,4,5,6]::SMALLINT[];

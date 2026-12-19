CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. IDENTITY & AUTH (Phone-rooted; email optional for Admin only)
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  role VARCHAR(16) NOT NULL CHECK (role IN ('STUDENT', 'ADMIN')),
  phone VARCHAR(20) UNIQUE NOT NULL CHECK (phone ~ '^[0-9]{10,15}$'),
  email VARCHAR(160) UNIQUE,
  password_hash TEXT NOT NULL,
  full_name VARCHAR(120) NOT NULL,
  dorm_cluster VARCHAR(64) NOT NULL DEFAULT 'UNASSIGNED',
  room_detail VARCHAR(64),
  dietary_notes TEXT NOT NULL DEFAULT '',
  allergens TEXT[] NOT NULL DEFAULT '{}',
  phone_verified BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE phone_otps (
  id BIGSERIAL PRIMARY KEY,
  phone VARCHAR(20) NOT NULL,
  code_hash TEXT NOT NULL,
  purpose VARCHAR(24) NOT NULL CHECK (purpose IN ('REGISTER', 'RESET_PASSWORD')),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  attempts SMALLINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_phone_otps_lookup ON phone_otps(phone, purpose, expires_at DESC);

-- 2. CATERING PACKAGES, SUBSCRIPTIONS & PRE-MATERIALIZED DELIVERIES (DERIVED QUOTA)
CREATE TABLE packages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(32) UNIQUE NOT NULL,          -- e.g. 'HARIAN_HEMAT_10', 'HARIAN_NIKMAT_20'
  name VARCHAR(120) NOT NULL,
  tier VARCHAR(32) NOT NULL,                 -- matches palipi.common.TIERS
  meals_included INT NOT NULL CHECK (meals_included > 0),
  sessions_allowed TEXT[] NOT NULL DEFAULT ARRAY['morning', 'afternoon'],
  delivery_days SMALLINT[] NOT NULL DEFAULT ARRAY[1,2,3,4,5,6], -- ISO 1=Mon..7=Sun [FS DEFAULT]
  price_idr INT NOT NULL CHECK (price_idr >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES users(id),
  package_id UUID NOT NULL REFERENCES packages(id),
  status VARCHAR(24) NOT NULL CHECK (status IN ('PENDING_PAYMENT', 'ACTIVE', 'EXHAUSTED', 'CANCELLED')),
  total_meals INT NOT NULL CHECK (total_meals > 0),
  start_date DATE NOT NULL,
  approved_by UUID REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_subs_customer_status ON subscriptions(customer_id, status);

-- Single source of truth for Kitchen Manifest AND remaining_quota = COUNT(SCHEDULED)
CREATE TABLE catering_deliveries (
  id BIGSERIAL PRIMARY KEY,
  subscription_id UUID NOT NULL REFERENCES subscriptions(id),
  customer_id UUID NOT NULL REFERENCES users(id),
  delivery_date DATE NOT NULL,
  session VARCHAR(16) NOT NULL CHECK (session IN ('morning', 'afternoon')),
  status VARCHAR(16) NOT NULL DEFAULT 'SCHEDULED'
    CHECK (status IN ('SCHEDULED', 'SKIPPED', 'DELIVERED', 'CANCELLED')),
  source VARCHAR(16) NOT NULL DEFAULT 'SYSTEM'
    CHECK (source IN ('SYSTEM', 'WEB_PORTAL', 'HITL_WA', 'ADMIN_MANUAL')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Partial unique index so CANCELLED rows never block re-subscriptions or rollovers
CREATE UNIQUE INDEX uq_deliveries_active_slot
  ON catering_deliveries(customer_id, delivery_date, session)
  WHERE status IN ('SCHEDULED', 'SKIPPED', 'DELIVERED');
CREATE INDEX idx_deliveries_manifest ON catering_deliveries(delivery_date, session, status);
CREATE INDEX idx_deliveries_customer_sched ON catering_deliveries(customer_id, status, delivery_date);

-- 3. WHATSAPP BUFFER (SOFT-ARCHIVED), VERSIONED HITL, AI LOGS, OUTBOX & APP CONFIG
CREATE TABLE hitl_drafts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_key VARCHAR(64) NOT NULL,             -- resolved E.164 phone or fallback '@lid'
  wa_chat_id VARCHAR(80) NOT NULL,           -- WAHA reply target ('628...@c.us' or '@lid')
  customer_id UUID REFERENCES users(id),     -- NULL if unregistered WA number
  status VARCHAR(24) NOT NULL
    CHECK (status IN ('DRAFT_PENDING', 'PROCESSING_DEGRADED', 'APPROVED', 'REJECTED')),
  version INT NOT NULL DEFAULT 1,            -- optimistic lock for Approve TOCTOU
  last_turn_id BIGINT NOT NULL,              -- monotonic watermark vs chat_messages.id
  ai_action VARCHAR(32) NOT NULL,            -- PaLiPi intent, 'CUTOFF_REJECTED', or 'DEGRADED_MANUAL'
  target_slots JSONB NOT NULL DEFAULT '[]',  -- [{"date":"2026-11-29","session":"morning"}, ...]
  rejected_slots JSONB NOT NULL DEFAULT '[]',-- expired slots from partial/full cutoff
  target_session VARCHAR(16) NOT NULL DEFAULT 'unspecified', -- 'morning'|'afternoon'|'both'|'mixed'|'unspecified'
  package_tier VARCHAR(32) NOT NULL DEFAULT 'unspecified',
  dietary_notes TEXT,
  allergens TEXT[] NOT NULL DEFAULT '{}',
  risk_flag VARCHAR(24) NOT NULL DEFAULT 'SAFE_AUTOMATED',
  confidence REAL,
  retraction_hint BOOLEAN NOT NULL DEFAULT FALSE,
  validation_warnings JSONB NOT NULL DEFAULT '[]',
  resolved_by UUID REFERENCES users(id),
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Enforces strictly <= 1 active draft per chat across BOTH pending & degraded states
CREATE UNIQUE INDEX uq_hitl_open_chat
  ON hitl_drafts(chat_key)
  WHERE status IN ('DRAFT_PENDING', 'PROCESSING_DEGRADED');

CREATE TABLE chat_messages (
  id BIGSERIAL PRIMARY KEY,
  chat_key VARCHAR(64) NOT NULL,
  wa_chat_id VARCHAR(80) NOT NULL,
  wamid VARCHAR(160) UNIQUE,
  sender_role VARCHAR(16) NOT NULL CHECK (sender_role IN ('user', 'admin', 'bot')),
  body TEXT NOT NULL,
  media_mime VARCHAR(64),
  sent_at TIMESTAMPTZ NOT NULL,
  consumed_by_draft_id UUID REFERENCES hitl_drafts(id), -- soft archive on Approve/Reject; NEVER DELETE
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_chat_messages_active
  ON chat_messages(chat_key, id ASC)
  WHERE consumed_by_draft_id IS NULL;

CREATE TABLE ai_decision_logs (
  id BIGSERIAL PRIMARY KEY,
  draft_id UUID REFERENCES hitl_drafts(id),
  chat_key VARCHAR(64) NOT NULL,
  mode VARCHAR(16) NOT NULL CHECK (mode IN ('PASSIVE', 'AGENTIC')),
  model_name VARCHAR(64) NOT NULL,
  input_turn_count SMALLINT NOT NULL,
  last_turn_id BIGINT NOT NULL,
  raw_output JSONB NOT NULL,
  action VARCHAR(32) NOT NULL,
  confidence REAL,
  latency_ms INT NOT NULL,
  degraded BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE outbox_messages (
  id BIGSERIAL PRIMARY KEY,
  chat_key VARCHAR(64) NOT NULL,
  wa_chat_id VARCHAR(80) NOT NULL,
  body TEXT NOT NULL,
  kind VARCHAR(24) NOT NULL CHECK (kind IN ('APPROVE_RECEIPT', 'AGENT_BOT_REPLY', 'ADMIN_MANUAL')),
  record_as_bot_turn BOOLEAN NOT NULL DEFAULT FALSE,
  status VARCHAR(16) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'SENT', 'FAILED')),
  attempts SMALLINT NOT NULL DEFAULT 0,      -- mark FAILED once attempts >= 8
  next_retry_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_wamid VARCHAR(160),
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at TIMESTAMPTZ
);
CREATE INDEX idx_outbox_pending ON outbox_messages(status, next_retry_at) WHERE status = 'PENDING';

-- Unified KV store: 'bot_mode_override' ('AUTO'|'PASSIVE'|'AGENTIC'), 'bot_schedule' (array of {id,label,days[],start,end,enabled} WIB rules), 'today_menu', 'sop_faq', 'wa_status'
CREATE TABLE app_config (
  key VARCHAR(64) PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. DS ANALYTICS TABLES (Populated by DS batch SQL seed / refresh)
CREATE TABLE ds_demand_forecasts (
  forecast_date DATE NOT NULL,
  session VARCHAR(16) NOT NULL CHECK (session IN ('morning', 'afternoon')),
  dorm_cluster VARCHAR(64) NOT NULL DEFAULT 'ALL',
  predicted_portions INT NOT NULL CHECK (predicted_portions >= 0),
  ci_lower INT,
  ci_upper INT,
  model_name VARCHAR(64) NOT NULL,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (forecast_date, session, dorm_cluster)
);

CREATE TABLE ds_skip_metrics (
  metric_date DATE NOT NULL,
  dorm_cluster VARCHAR(64) NOT NULL DEFAULT 'ALL',
  session VARCHAR(16) NOT NULL CHECK (session IN ('morning', 'afternoon')),
  scheduled_count INT NOT NULL CHECK (scheduled_count >= 0),
  skipped_count INT NOT NULL CHECK (skipped_count >= 0),
  skip_rate REAL NOT NULL CHECK (skip_rate >= 0 AND skip_rate <= 1),
  is_synthetic BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (metric_date, dorm_cluster, session)
);

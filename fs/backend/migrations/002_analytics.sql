-- 5. Operational analytics: immutable forecast editions and versioned final snapshots (002)
CREATE TABLE ds_actual_snapshots (
  service_date DATE NOT NULL,
  session VARCHAR(16) NOT NULL CHECK (session IN ('morning','afternoon')),
  dorm_cluster VARCHAR(64) NOT NULL CHECK (dorm_cluster IN ('Asrama IPB','Asrama Cifor','Kost')),
  snapshot_version INT NOT NULL CHECK (snapshot_version > 0),
  delivered_count INT NOT NULL CHECK (delivered_count >= 0),
  skipped_count INT NOT NULL CHECK (skipped_count >= 0),
  scheduled_count INT NOT NULL CHECK (scheduled_count = delivered_count + skipped_count),
  unassigned_count INT NOT NULL DEFAULT 0 CHECK (unassigned_count BETWEEN 0 AND scheduled_count),
  finalized_at TIMESTAMPTZ NOT NULL,
  snapshot_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  mapping_version TEXT NOT NULL DEFAULT 'v1',
  revision_reason TEXT,
  revision_actor UUID REFERENCES users(id),
  PRIMARY KEY (service_date,session,dorm_cluster,snapshot_version)
);
CREATE TABLE ds_forecast_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_key TEXT UNIQUE NOT NULL,
  cycle_start DATE NOT NULL,
  cycle_end DATE NOT NULL CHECK (cycle_end >= cycle_start),
  origin DATE NOT NULL CHECK (origin BETWEEN cycle_start AND cycle_end),
  trigger VARCHAR(16) NOT NULL CHECK (trigger IN ('automatic','manual','seed')),
  source VARCHAR(16) CHECK (source IN ('synthetic','operational')),
  status VARCHAR(16) NOT NULL CHECK (status IN ('QUEUED','RUNNING','RETRY_WAIT','SUCCEEDED','FAILED')),
  attempts INT NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  lease_until TIMESTAMPTZ,
  error_code TEXT
);
CREATE TABLE ds_forecast_editions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID UNIQUE NOT NULL REFERENCES ds_forecast_jobs(id),
  cycle_start DATE NOT NULL,
  cycle_end DATE NOT NULL CHECK (cycle_end >= cycle_start),
  origin DATE NOT NULL CHECK (origin BETWEEN cycle_start AND cycle_end),
  published_at TIMESTAMPTZ NOT NULL,
  source VARCHAR(16) NOT NULL CHECK (source IN ('synthetic','operational')),
  source_reason TEXT,
  model_name TEXT NOT NULL,
  model_version TEXT NOT NULL,
  training_start DATE,
  training_end DATE,
  comparison JSONB NOT NULL DEFAULT '{}',
  expected_slots INT NOT NULL CHECK (expected_slots > 0),
  published_slots INT NOT NULL CHECK (published_slots BETWEEN 1 AND expected_slots)
);
CREATE TABLE ds_forecast_evaluations (
  edition_id UUID NOT NULL REFERENCES ds_forecast_editions(id) ON DELETE CASCADE,
  revision_no INT NOT NULL CHECK (revision_no > 0),
  frozen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  snapshot_refs JSONB NOT NULL,
  metrics JSONB NOT NULL,
  revision_reason TEXT,
  revision_actor UUID REFERENCES users(id),
  PRIMARY KEY (edition_id,revision_no)
);
CREATE TABLE ds_analytics_refresh_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_key TEXT UNIQUE NOT NULL,
  service_date DATE NOT NULL,
  session VARCHAR(16) NOT NULL CHECK (session IN ('morning','afternoon')),
  snapshot_version INT NOT NULL CHECK (snapshot_version > 0),
  finalized_at TIMESTAMPTZ NOT NULL,
  revision_reason TEXT,
  revision_actor UUID REFERENCES users(id),
  status VARCHAR(16) NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED','RUNNING','RETRY_WAIT','SUCCEEDED','FAILED')),
  attempts INT NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  error_code TEXT,
  UNIQUE (service_date,session,snapshot_version)
);
-- Upgrade existing analytics rows in place, including any historical synthetic seed.
ALTER TABLE ds_demand_forecasts ADD COLUMN edition_id UUID REFERENCES ds_forecast_editions(id) ON DELETE CASCADE;
INSERT INTO ds_forecast_jobs (id,request_key,cycle_start,cycle_end,origin,trigger,source,status,finished_at)
SELECT '00000000-0000-4000-8000-000000000002','historical-seed-2026-12-07',MIN(forecast_date),MAX(forecast_date),MIN(forecast_date),'seed','synthetic','SUCCEEDED',NOW()
FROM ds_demand_forecasts HAVING COUNT(*) > 0;
INSERT INTO ds_forecast_editions (id,job_id,cycle_start,cycle_end,origin,published_at,source,source_reason,model_name,model_version,training_start,training_end,expected_slots,published_slots)
SELECT '00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002',MIN(forecast_date),MAX(forecast_date),MIN(forecast_date),MAX(generated_at),'synthetic','historical_seed',MIN(model_name),'historical-seed-2026-12-07','2026-09-14','2026-12-06',COUNT(*)::int,COUNT(*)::int
FROM ds_demand_forecasts HAVING COUNT(*) > 0;
UPDATE ds_demand_forecasts SET edition_id = '00000000-0000-4000-8000-000000000001';
ALTER TABLE ds_demand_forecasts DROP CONSTRAINT ds_demand_forecasts_pkey, ALTER COLUMN edition_id SET NOT NULL, DROP COLUMN model_name, DROP COLUMN generated_at, ADD PRIMARY KEY (edition_id,forecast_date,session,dorm_cluster);
ALTER TABLE ds_skip_metrics ADD COLUMN source VARCHAR(16) CHECK (source IN ('synthetic','operational')), ADD COLUMN snapshot_version INT, ADD COLUMN refreshed_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
UPDATE ds_skip_metrics SET source = CASE WHEN is_synthetic THEN 'synthetic' ELSE 'operational' END;
ALTER TABLE ds_skip_metrics DROP CONSTRAINT ds_skip_metrics_pkey, ALTER COLUMN source SET NOT NULL, ALTER COLUMN skip_rate DROP NOT NULL, DROP COLUMN is_synthetic, ADD PRIMARY KEY (source,metric_date,session,dorm_cluster), ADD CHECK (skipped_count <= scheduled_count), ADD FOREIGN KEY (metric_date,session,dorm_cluster,snapshot_version) REFERENCES ds_actual_snapshots(service_date,session,dorm_cluster,snapshot_version);
UPDATE ds_skip_metrics SET skip_rate = NULL WHERE scheduled_count = 0;
ALTER TABLE ds_skip_metrics ADD CHECK ((scheduled_count = 0 AND skip_rate IS NULL) OR (scheduled_count > 0 AND skip_rate IS NOT NULL AND ABS(skip_rate - skipped_count::real / scheduled_count) < 0.00001));
CREATE INDEX idx_ds_refresh_due ON ds_analytics_refresh_jobs(next_attempt_at) WHERE status IN ('QUEUED','RETRY_WAIT');
CREATE INDEX idx_ds_forecast_due ON ds_forecast_jobs(next_attempt_at) WHERE status IN ('QUEUED','RETRY_WAIT','RUNNING');
CREATE INDEX idx_ds_editions_published ON ds_forecast_editions(published_at DESC,id DESC);

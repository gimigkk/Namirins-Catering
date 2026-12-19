import '../env.js';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readConfig } from '../config.js';
import { createPool } from './pool.js';
import { migrate } from './migrate.js';

const ORIGINAL_TABLES = [
  'ai_decision_logs',
  'app_config',
  'catering_deliveries',
  'chat_messages',
  'ds_demand_forecasts',
  'ds_skip_metrics',
  'hitl_drafts',
  'outbox_messages',
  'packages',
  'phone_otps',
  'subscriptions',
  'users',
];

const CURRENT_TABLES = [
  'ai_decision_logs',
  'app_config',
  'catering_deliveries',
  'chat_messages',
  'ds_actual_snapshots',
  'ds_analytics_refresh_jobs',
  'ds_demand_forecasts',
  'ds_forecast_editions',
  'ds_forecast_evaluations',
  'ds_forecast_jobs',
  'ds_skip_metrics',
  'hitl_drafts',
  'outbox_messages',
  'packages',
  'phone_otps',
  'subscriptions',
  'users',
];

export async function ensureSchema(pool) {
  const { rows } = await pool.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public'");
  const names = rows.map((row) => row.tablename).sort();
  if (names.length === 0) {
    await migrate(pool);
    return 'migrated';
  }
  if (names.join(',') === ORIGINAL_TABLES.join(',')) {
    await migrate(pool);
    return 'upgraded';
  }
  if (names.join(',') === CURRENT_TABLES.join(',')) {
    const { rows: indexes } = await pool.query(
      "SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname IN ('uq_deliveries_active_slot','uq_hitl_open_chat')",
    );
    if (indexes.length !== 2) {
      throw new Error('Current schema has missing integrity indexes.');
    }
    return 'skipped';
  }
  throw new Error('Unexpected schema state; refusing automatic migration.');
}

const isEntrypoint = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntrypoint) {
  const pool = createPool(readConfig().databaseUrl);
  try {
    const outcome = await ensureSchema(pool);
    if (outcome === 'migrated') console.log('migrate complete (0 -> 17 tables).');
    else if (outcome === 'upgraded') console.log('schema upgraded (12 -> 17 tables).');
    else console.log('schema up to date (17 tables); skipping migrate.');
  } finally {
    await pool.end();
  }
}

import { readFile } from 'node:fs/promises';

export async function migrate(pool) {
  const initial = await readFile(new URL('../../migrations/001_init.sql', import.meta.url), 'utf8');
  const upgrade = await readFile(new URL('../../migrations/002_analytics.sql', import.meta.url), 'utf8');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('fs:bootstrap'))");
    const { rows } = await client.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public'");
    const original = ['ai_decision_logs', 'app_config', 'catering_deliveries', 'chat_messages', 'ds_demand_forecasts', 'ds_skip_metrics', 'hitl_drafts', 'outbox_messages', 'packages', 'phone_otps', 'subscriptions', 'users'];
    const names = rows.map(row => row.tablename).sort();
    if (!names.length) await client.query(initial);
    else if (names.join(',') !== original.join(',')) throw new Error('Migration requires an empty public schema or the complete original schema.');
    else {
      const { rows: indexes } = await client.query("SELECT indexname FROM pg_indexes WHERE schemaname='public' AND indexname IN ('uq_deliveries_active_slot','uq_hitl_open_chat')");
      if (indexes.length !== 2) throw new Error('Original schema has missing integrity indexes.');
    }
    await client.query(upgrade);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

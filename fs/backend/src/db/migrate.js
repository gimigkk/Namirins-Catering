import { readFile } from 'node:fs/promises';

const originalTables = [
  'ai_decision_logs', 'app_config', 'catering_deliveries', 'chat_messages',
  'ds_demand_forecasts', 'ds_skip_metrics', 'hitl_drafts', 'outbox_messages',
  'packages', 'phone_otps', 'subscriptions', 'users',
];
const analyticsTables = [
  ...originalTables, 'ds_actual_snapshots', 'ds_analytics_refresh_jobs',
  'ds_forecast_editions', 'ds_forecast_evaluations', 'ds_forecast_jobs',
].sort();
const checkoutTables = [...analyticsTables, 'subscription_payments'].sort();
const menuTables = [...checkoutTables, 'menu_items', 'menu_schedule'].sort();

const migrations = [
  '001_init.sql',
  '002_analytics.sql',
  '003_google.sql',
  '004_hitl_actions.sql',
  '005_checkout_payment.sql',
  '006_expand_address.sql',
  '007_menu_preferences.sql',
  '008_menu_catalog_and_rules.sql',
  '009_handoff_notice.sql',
];

async function schemaVersion(client) {
  const { rows } = await client.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public'");
  if (!rows.length) return 0;
  const tables = rows.map(row => row.tablename).sort().join(',');
  const hasMenus = tables === menuTables.join(',');
  const hasCheckout = hasMenus || tables === checkoutTables.join(',');
  const hasAnalytics = hasCheckout || tables === analyticsTables.join(',');
  if (!hasAnalytics && tables !== originalTables.join(',')) {
    throw new Error('Unexpected schema state. Migration requires an empty public schema or a complete known schema.');
  }

  const indexes = await client.query(`
    SELECT indexname FROM pg_indexes WHERE schemaname='public'
      AND indexname IN ('uq_deliveries_active_slot','uq_hitl_open_chat')`);
  if (indexes.rowCount !== 2) throw new Error('Schema has missing integrity indexes.');

  // Versions 002 and 003 both have 17 tables. Reject partially applied auth DDL.
  const { rows: [auth] } = await client.query(`
    SELECT count(*)::int AS columns, count(*) FILTER (WHERE is_nullable = 'YES')::int AS nullable
    FROM information_schema.columns WHERE table_schema = 'public' AND (
      (table_name = 'users' AND column_name IN ('password_hash', 'google_sub')) OR
      (table_name = 'phone_otps' AND column_name IN ('phone', 'code_hash', 'link_hash', 'link_wamid'))
    )`);
  const constraints = await client.query(`
    SELECT conname FROM pg_constraint WHERE convalidated AND (
      (conrelid = 'public.users'::regclass
        AND conname IN ('users_login_method', 'users_google_student', 'users_google_sub_key')) OR
      (conrelid = 'public.phone_otps'::regclass
        AND conname IN ('phone_otps_purpose_check', 'phone_otps_link_check',
                        'phone_otps_link_hash_key', 'phone_otps_link_wamid_key'))
    )`);
  if (auth.columns === 3 && auth.nullable === 0 && constraints.rowCount === 1
    && constraints.rows[0].conname === 'phone_otps_purpose_check') return hasAnalytics ? 2 : 1;
  if (hasAnalytics && auth.columns === 6 && auth.nullable === 6 && constraints.rowCount === 7) {
    const { rows: [hitl] } = await client.query(`
      SELECT count(*)::int AS columns, to_regclass('public.uq_owner_takeover') AS hold_index
      FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'hitl_drafts'
        AND column_name IN ('approved_actions','owner_takeover')`);
    if (hitl.columns === 0 && !hitl.hold_index && !hasCheckout) return 3;
    if (hitl.columns === 2 && hitl.hold_index) {
      if (!hasCheckout) return 4;
      const { rows: [payment] } = await client.query(`
        SELECT count(*)::int AS constraints
        FROM pg_constraint WHERE convalidated
          AND conrelid = 'public.subscription_payments'::regclass
          AND conname IN (
            'subscription_payments_subscription_id_key',
            'subscription_payments_reference_code_key',
            'subscription_payments_proof_triplet'
          )`);
      const { rowCount: paymentIndexes } = await client.query(`
        SELECT indexname FROM pg_indexes WHERE schemaname = 'public'
          AND indexname IN ('idx_sub_payments_status', 'idx_sub_payments_customer')`);
      if (payment.constraints === 3 && paymentIndexes === 2) {
        const { rows: [roomCol] } = await client.query(`
          SELECT character_maximum_length::int AS max_len
          FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'room_detail'
        `);
        if (roomCol?.max_len === 64) return 5;
        if (roomCol?.max_len >= 255) {
          const { rowCount: hasMenuPrefs } = await client.query(`
            SELECT column_name FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'subscription_payments'
              AND column_name = 'menu_preferences'
          `);
          if (!hasMenus) return hasMenuPrefs === 1 ? 7 : 6;
          if (hasMenuPrefs !== 1) throw new Error('Incomplete menu preferences migration.');
          const { rowCount: menuConstraint } = await client.query(`
            SELECT conname FROM pg_constraint WHERE convalidated
              AND conrelid = 'public.menu_items'::regclass
              AND conname = 'menu_items_photo_triplet'
          `);
          const { rowCount: menuIndexes } = await client.query(`
            SELECT indexname FROM pg_indexes WHERE schemaname = 'public'
              AND indexname IN ('idx_menu_items_active', 'idx_menu_schedule_item')
          `);
          if (menuConstraint === 1 && menuIndexes === 2) {
            const { rows: [kind] } = await client.query(`
              SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint
              WHERE convalidated AND conrelid = 'public.outbox_messages'::regclass
                AND conname = 'outbox_messages_kind_check'
            `);
            if (!kind) throw new Error('Missing outbox kind constraint.');
            return kind.definition.includes("'HANDOFF_NOTICE'") ? 9 : 8;
          }
          throw new Error('Incomplete menu catalog schema.');
        }
        throw new Error('Incomplete address column migration.');
      }
      throw new Error('Incomplete checkout payment schema.');
    }
    throw new Error('Incomplete HITL schema.');
  }
  throw new Error('Unexpected schema state. Incomplete authentication schema.');
}

export async function migrate(pool, { skipCurrent = false } = {}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('fs:bootstrap'))");
    const version = await schemaVersion(client);
    const pending = migrations.slice(version);
    if (!pending.length && !skipCurrent) throw new Error('Schema is already up to date.');
    for (const name of pending) {
      const sql = await readFile(new URL(`../../migrations/${name}`, import.meta.url), 'utf8');
      await client.query(sql);
    }
    await client.query('COMMIT');
    if (!pending.length) return 'skipped';
    return version === 0 ? 'migrated' : 'upgraded';
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

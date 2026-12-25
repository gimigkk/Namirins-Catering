// Runs the Blueprint's Contract 1 DDL next to the real migrations. Every known difference is listed here and in
// docs/TESTING_STRATEGY.md section 5; a new one, or a fixed one still listed, fails.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { ROOT } from './stack.mjs';

const pg = createRequire(path.join(ROOT, 'fs/backend/package.json'))('pg');
const DESCRIBE = `
  SELECT table_name || '.' || column_name || ' ' || data_type || coalesce('(' || character_maximum_length || ')', '')
    || CASE is_nullable WHEN 'NO' THEN ' NOT NULL' ELSE '' END || coalesce(' DEFAULT ' || column_default, '') AS item
    FROM information_schema.columns WHERE table_schema = 'public'
  UNION ALL SELECT indexdef FROM pg_indexes WHERE schemaname = 'public'
  UNION ALL SELECT conrelid::regclass || ' ' || pg_get_constraintdef(oid) FROM pg_constraint WHERE connamespace = 'public'::regnamespace`;

const KNOWN = {
  // Migration 005 and 007: the whole table is missing from the Blueprint.
  undocumented: (item) => /\bsubscription_payments\b/.test(item) || item === 'users.room_detail character varying(255)',
  unbuilt: (item) => ['outbox_messages.deescalation_attempted boolean NOT NULL DEFAULT false', 'users.room_detail character varying(64)'].includes(item),
};

test('the migrated schema matches Contract 1 except for the documented drift', async (t) => {
  const control = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await control.connect();
  t.after(() => control.end());
  async function describe(build) {
    const name = `nt_drift_${randomUUID().replaceAll('-', '')}`;
    await control.query(`CREATE DATABASE "${name}"`);
    const url = new URL(process.env.DATABASE_URL);
    url.pathname = `/${name}`;
    const client = new pg.Client({ connectionString: url.toString() });
    try {
      await client.connect();
      await build(client, url.toString());
      return new Set((await client.query(DESCRIBE)).rows.map((row) => row.item));
    } finally {
      await client.end();
      await control.query(`DROP DATABASE "${name}" WITH (FORCE)`);
    }
  }
  const blueprint = await readFile(path.join(ROOT, 'docs/TECHNICAL_BLUEPRINT.md'), 'utf8');
  const contract = blueprint.slice(blueprint.indexOf('### Contract 1'), blueprint.indexOf('### Contract 2'));
  const ddl = [...contract.matchAll(/```sql\r?\n([\s\S]*?)```/g)].map((match) => match[1]);
  assert.ok(ddl.length >= 3, 'Contract 1 no longer contains its SQL blocks');
  const documented = await describe((client) => client.query(ddl.join('\n')));
  const migrated = await describe(async (_client, url) => {
    const child = spawn(process.execPath, ['src/db/ensure-schema.js'], { cwd: path.join(ROOT, 'fs/backend'), env: { ...process.env, DATABASE_URL: url }, stdio: 'inherit' });
    assert.equal((await once(child, 'exit'))[0], 0);
  });

  const undocumented = [...migrated].filter((item) => !documented.has(item));
  const unbuilt = [...documented].filter((item) => !migrated.has(item));
  assert.deepEqual(undocumented.filter((item) => !KNOWN.undocumented(item)), [], 'in the database but not in the Blueprint');
  assert.deepEqual(unbuilt.filter((item) => !KNOWN.unbuilt(item)), [], 'in the Blueprint but not in the database');
  assert.equal(unbuilt.length, 2, 'a known drift was resolved: remove it from KNOWN and from docs/TESTING_STRATEGY.md');
  assert.ok(undocumented.length > 2, 'the Blueprint now documents subscription_payments: remove it from KNOWN and the docs');
});

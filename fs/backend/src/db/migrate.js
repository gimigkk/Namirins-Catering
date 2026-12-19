import { readFile } from 'node:fs/promises';

export async function migrate(pool) {
  const sql = await readFile(new URL('../../migrations/001_init.sql', import.meta.url), 'utf8');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('fs:bootstrap'))");
    const { rows } = await client.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public'");
    // No metadata table is permitted by Contract 1: apply this initial migration once.
    if (rows.length !== 0) throw new Error('Initial migration requires an empty public schema.');
    await client.query(sql);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

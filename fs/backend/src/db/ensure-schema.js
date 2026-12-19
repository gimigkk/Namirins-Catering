import '../env.js';
import { readConfig } from '../config.js';
import { createPool } from './pool.js';
import { migrate } from './migrate.js';

const pool = createPool(readConfig().databaseUrl);
try {
  const { rows } = await pool.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public'");
  if (rows.length === 0) {
    await migrate(pool);
    console.log('migrate complete.');
  } else {
    console.log('schema exists; skipping migrate.');
  }
} finally {
  await pool.end();
}

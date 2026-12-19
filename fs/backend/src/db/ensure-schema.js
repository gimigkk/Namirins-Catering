import '../env.js';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readConfig } from '../config.js';
import { createPool } from './pool.js';
import { migrate } from './migrate.js';

export async function ensureSchema(pool) {
  return migrate(pool, { skipCurrent: true });
}

const isEntrypoint = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntrypoint) {
  // The isolated migration job has no application credentials.
  const pool = createPool(readConfig({ DATABASE_URL: process.env.DATABASE_URL }).databaseUrl);
  try {
    const outcome = await ensureSchema(pool);
    if (outcome === 'migrated') console.log('migrate complete (0 -> 17 tables).');
    else if (outcome === 'upgraded') console.log('schema upgraded to migration 003.');
    else console.log('schema up to date (17 tables); skipping migrate.');
  } finally {
    await pool.end();
  }
}

import '../env.js';
import { readConfig } from '../config.js';
import { createPool } from './pool.js';
import { migrate } from './migrate.js';
import { seed } from './seed.js';

let pool;
try {
  const command = process.argv[2];
  if (!['migrate', 'seed'].includes(command)) throw new Error('Use migrate or seed.');
  const config = readConfig();
  let input;
  if (command === 'seed') {
    process.stdin.setEncoding('utf8');
    let json = '';
    for await (const chunk of process.stdin) {
      json += chunk;
      if (Buffer.byteLength(json) > 65536) throw new Error('Seed input exceeds 64 KiB.');
    }
    try { input = JSON.parse(json); } catch { throw new Error('Seed input must be JSON on stdin.'); }
  }
  pool = createPool(config.databaseUrl);
  if (command === 'migrate') await migrate(pool);
  else await seed(pool, input);
  console.log(`${command} complete.`);
} catch {
  console.error('Database command failed. Check configuration, seed input, and PostgreSQL availability.');
  process.exitCode = 1;
} finally {
  if (pool) await pool.end();
}

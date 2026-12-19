import '../env.js';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { readConfig } from '../config.js';
import { createPool } from './pool.js';
import { migrate } from './migrate.js';
import { seed } from './seed.js';

let pool;
try {
  const command = process.argv[2];
  if (!['migrate', 'seed', 'seed-analytics'].includes(command)) throw new Error('Use migrate, seed or seed-analytics.');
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
  else if(command==='seed-analytics'){
    const packaged=new URL('../../ds/seed_analytics.sql',import.meta.url);
    const source=existsSync(packaged)?packaged:new URL('../../../../ds/seed_analytics.sql',import.meta.url);
    const client=await pool.connect();
    try{await client.query(await readFile(source,'utf8'));}catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}finally{client.release();}
  } else await seed(pool, input);
  console.log(`${command} complete.`);
} catch {
  console.error('Database command failed. Check configuration, seed input, and PostgreSQL availability.');
  process.exitCode = 1;
} finally {
  if (pool) await pool.end();
}

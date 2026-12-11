import pg from 'pg';

export function createPool(connectionString) {
  const pool = new pg.Pool({
    connectionString,
    max: 10,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000,
    statement_timeout: 5000,
    query_timeout: 6000,
    options: '-c timezone=Asia/Jakarta',
  });
  pool.on('error', () => console.error('PostgreSQL idle connection failed.'));
  return pool;
}

import { readdir, readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { config } from '../config.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../supabase/migrations');

const admin = new pg.Client({ connectionString: config.databaseAdminUrl });
await admin.connect();
const databaseName = new URL(config.databaseUrl).pathname.replace(/^\//, '');
if (!/^[a-z0-9_]+$/.test(databaseName)) throw new Error('Refusing to create a database with an unexpected name.');
const existing = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [databaseName]);
if (existing.rowCount === 0) {
  await admin.query(`CREATE DATABASE ${databaseName}`);
  console.log(`Created database ${databaseName}`);
}
await admin.end();

const target = new URL(config.databaseAdminUrl);
target.pathname = `/${databaseName}`;
const client = new pg.Client({ connectionString: target.toString() });
await client.connect();
await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
  version text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
)`);

const files = (await readdir(root)).filter((file) => file.endsWith('.sql')).sort();
for (const file of files) {
  const applied = await client.query('SELECT 1 FROM schema_migrations WHERE version = $1', [file]);
  if (applied.rowCount) continue;
  const sql = await readFile(resolve(root, file), 'utf8');
  await client.query('BEGIN');
  try {
    await client.query(sql);
    await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
    await client.query('COMMIT');
    console.log(`Applied ${file}`);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

const password = config.appDbPassword.replaceAll("'", "''");
await client.query(`ALTER ROLE loyalty_app WITH LOGIN PASSWORD '${password}'`);
await client.query(`ALTER ROLE loyalty_worker WITH LOGIN PASSWORD '${password}'`);
await client.end();
console.log('Database roles are ready.');

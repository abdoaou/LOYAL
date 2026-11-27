import pg from 'pg';
import { hashPassword } from '../crypto.js';
import { config } from '../config.js';

const email = process.env.PLATFORM_ADMIN_EMAIL;
const password = process.env.PLATFORM_ADMIN_PASSWORD;
const name = process.env.PLATFORM_ADMIN_NAME || 'Platform admin';
if (!email || !password || password.length < 10) {
  throw new Error('Set PLATFORM_ADMIN_EMAIL and a PLATFORM_ADMIN_PASSWORD of at least 10 characters.');
}

const databaseName = new URL(config.databaseUrl).pathname.replace(/^\//, '');
const target = new URL(config.databaseAdminUrl);
target.pathname = `/${databaseName}`;
const client = new pg.Client({ connectionString: target.toString() });
await client.connect();
const passwordHash = await hashPassword(password);
try {
  const result = await client.query<{ create_platform_admin: string }>(
    'SELECT app_private.create_platform_admin($1, $2, $3)',
    [email, passwordHash, name],
  );
  console.log(`Platform admin created: ${result.rows[0]?.create_platform_admin}`);
} catch (error) {
  const pgError = error as { constraint?: string };
  if (pgError.constraint === 'platform_admins_email_uidx') {
    console.log('A platform admin with that email already exists.');
  } else {
    throw error;
  }
}
await client.end();

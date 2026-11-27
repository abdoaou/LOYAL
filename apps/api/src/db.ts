import pg from 'pg';
import { config } from './config.js';
import { ApiError } from './errors.js';
import { logger } from './logger.js';

const { Pool, types } = pg;
types.setTypeParser(1082, (value) => value);
types.setTypeParser(1700, (value) => value);

function openPool(connectionString: string, max: number, statementTimeout: string) {
  const opened = new Pool({
    connectionString,
    max,
    connectionTimeoutMillis: 5000,
    options: `-c statement_timeout=${statementTimeout}`,
  });
  // The pooler closes idle sockets. Without this listener Node treats that as a crash.
  opened.on('error', (error) => {
    logger.warn({ err: error }, 'Idle database connection closed');
  });
  return opened;
}

export const pool = openPool(config.databaseUrl, 10, '15000');

let workerPool: pg.Pool | undefined;

export function getWorkerPool() {
  workerPool ??= openPool(config.databaseWorkerUrl, 4, '30000');
  return workerPool;
}

export type Db = pg.Pool | pg.PoolClient;

export type TenantContext = {
  businessId?: string | null;
  userId?: string | null;
  customerId?: string | null;
  actorRole: string;
  platformAdmin?: boolean;
};

export async function withContext<T>(
  ctx: TenantContext,
  fn: (client: pg.PoolClient) => Promise<T>,
  source: pg.Pool = pool,
): Promise<T> {
  const client = await source.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `SELECT set_config('app.business_id', $1, true),
              set_config('app.user_id', $2, true),
              set_config('app.customer_id', $3, true),
              set_config('app.actor_role', $4, true),
              set_config('app.platform_admin', $5, true)`,
      [ctx.businessId ?? '', ctx.userId ?? '', ctx.customerId ?? '', ctx.actorRole, ctx.platformAdmin ? 'true' : 'false'],
    );
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // The connection may already be closed.
    }
    throw error;
  } finally {
    client.release();
  }
}

export async function rows<T extends pg.QueryResultRow>(client: Db, sql: string, params: unknown[] = []): Promise<T[]> {
  const result = await client.query<T>(sql, params);
  return result.rows;
}

export async function one<T extends pg.QueryResultRow>(client: Db, sql: string, params: unknown[] = []): Promise<T | null> {
  const result = await rows<T>(client, sql, params);
  return result[0] ?? null;
}

export async function assertDatabaseRole(source: pg.Pool = pool) {
  const role = await one<{ current_user: string; rolsuper: boolean; rolbypassrls: boolean }>(
    source,
    `SELECT current_user, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`,
  );
  if (!role) throw new Error('Could not read the database role.');
  if ((role.rolsuper || role.rolbypassrls) && !config.allowSuperuserDb) {
    throw new Error(
      `Refusing to start as ${role.current_user}: this role bypasses row level security. Use loyalty_app for the API and loyalty_worker for the worker.`,
    );
  }
}

const KNOWN = new Set([
  'business_not_found',
  'business_unavailable',
  'invalid_verification_code',
  'program_not_ready',
  'forbidden',
  'too_many_challenges',
  'seed_missing',
  'plan_not_found',
  'invalid_status',
  'phone_verification_required',
]);

export function rethrowPg(error: unknown): never {
  if (typeof error === 'object' && error && 'code' in error) {
    const pgError = error as { code?: string; constraint?: string; message?: string };
    if (pgError.message && KNOWN.has(pgError.message)) {
      const status = pgError.message === 'forbidden' ? 403 : pgError.message === 'business_not_found' ? 404 : 422;
      throw new ApiError(status, pgError.message, messageFor(pgError.message));
    }
    if (pgError.code === '23505') {
      if (pgError.constraint === 'users_email_uidx') {
        throw new ApiError(409, 'email_taken', 'An account with that email already exists.');
      }
      if (pgError.constraint === 'businesses_slug_uidx') {
        throw new ApiError(409, 'slug_taken', 'That business link is already taken.');
      }
      throw new ApiError(409, 'conflict', 'That record already exists.', { constraint: pgError.constraint });
    }
    if (pgError.code === '23514') {
      throw new ApiError(422, 'invalid_input', 'A field does not meet the database rules.');
    }
  }
  throw error;
}

function messageFor(code: string) {
  switch (code) {
    case 'business_not_found':
      return 'That business could not be found.';
    case 'business_unavailable':
      return 'This loyalty program is not accepting registrations.';
    case 'invalid_verification_code':
      return 'That verification code is invalid or expired.';
    case 'program_not_ready':
      return 'This business has not published a loyalty program yet.';
    case 'forbidden':
      return 'You do not have access to this action.';
    case 'too_many_challenges':
      return 'Too many verification attempts. Try again later.';
    case 'plan_not_found':
      return 'That plan does not exist.';
    default:
      return 'The request could not be completed.';
  }
}

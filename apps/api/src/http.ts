import type { NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { config } from './config.js';
import { verifyAccess, type AccessClaims } from './crypto.js';
import { withContext, type TenantContext } from './db.js';
import { rethrowPg } from './db.js';
import { ApiError, isApiError } from './errors.js';
import { logger } from './logger.js';
import type pg from 'pg';

export type AuthedRequest = Request & { auth: AccessClaims };

const windowLimit = (limit: number) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: config.env === 'test' ? 10_000 : limit,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: { code: 'rate_limited', message: 'Too many requests. Try again later.' } },
  });

export const authLimiter = windowLimit(30);
export const publicLimiter = windowLimit(60);
export const writeLimiter = windowLimit(120);

export function asyncRoute(handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

export function requireAuth(req: Request, allowed: AccessClaims['typ'][]) {
  const header = req.header('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) throw new ApiError(401, 'unauthorized', 'Sign in required.');
  const claims = verifyAccess(token);
  if (claims.purpose !== 'access' || !allowed.includes(claims.typ)) {
    throw new ApiError(403, 'forbidden', 'You do not have access to this action.');
  }
  return claims;
}

export function requestIp(req: Request) {
  return req.ip || null;
}

export function staff(
  roles: Array<'owner' | 'employee'>,
  handler: (req: Request, res: Response, client: pg.PoolClient, actor: {
    userId: string;
    businessUserId: string;
    businessId: string;
    role: 'owner' | 'employee';
    ip: string | null;
  }) => Promise<unknown>,
) {
  return asyncRoute(async (req, res) => {
    const auth = requireAuth(req, ['business_user']);
    if (!auth.businessId || !auth.businessUserId || !roles.includes(auth.role as 'owner' | 'employee')) {
      throw new ApiError(403, 'forbidden', 'You do not have access to this action.');
    }
    const actor = {
      userId: auth.sub,
      businessUserId: auth.businessUserId,
      businessId: auth.businessId,
      role: auth.role as 'owner' | 'employee',
      ip: requestIp(req),
    };
    await withContext(contextFrom(auth), async (client) => {
      const member = await client.query<{ status: string }>('SELECT status FROM business_users WHERE id = $1 AND user_id = $2', [actor.businessUserId, actor.userId]);
      if (member.rows[0]?.status !== 'active') throw new ApiError(403, 'forbidden', 'This staff account is not active.');
      await handler(req, res, client, actor);
    });
  });
}

export function customerRoute(handler: (req: Request, res: Response, client: pg.PoolClient, actor: { customerId: string; businessId: string; ip: string | null }) => Promise<unknown>) {
  return asyncRoute(async (req, res) => {
    const auth = requireAuth(req, ['customer']);
    if (!auth.businessId || !auth.customerId) throw new ApiError(403, 'forbidden', 'Sign in with a loyalty card.');
    await withContext(contextFrom(auth), async (client) => {
      await handler(req, res, client, { customerId: auth.customerId!, businessId: auth.businessId!, ip: requestIp(req) });
    });
  });
}

export function adminRoute(handler: (req: Request, res: Response, client: pg.PoolClient, adminId: string) => Promise<unknown>) {
  return asyncRoute(async (req, res) => {
    const auth = requireAuth(req, ['platform_admin']);
    await withContext(contextFrom(auth), async (client) => handler(req, res, client, auth.sub));
  });
}

function contextFrom(auth: AccessClaims): TenantContext {
  return {
    businessId: auth.businessId ?? null,
    userId: auth.typ === 'business_user' ? auth.sub : null,
    customerId: auth.customerId ?? null,
    actorRole: auth.role,
    platformAdmin: auth.typ === 'platform_admin',
  };
}

export function errorHandler(error: unknown, _req: Request, res: Response, _next: NextFunction) {
  let current = error;
  if (!isApiError(current)) {
    try {
      rethrowPg(current);
    } catch (mapped) {
      current = mapped;
    }
  }
  if (isApiError(current)) {
    res.status(current.status).json({ error: { code: current.code, message: current.message, details: current.details ?? null } });
    return;
  }
  logger.error({ err: current }, 'Unhandled API error');
  res.status(500).json({ error: { code: 'internal_error', message: 'Something went wrong.' } });
}

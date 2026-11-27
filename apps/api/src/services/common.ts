import type pg from 'pg';
import { one, rows, type Db } from '../db.js';
import { ApiError } from '../errors.js';
import { redact } from '../crypto.js';
import { config } from '../config.js';

export type StaffActor = {
  userId: string;
  businessUserId: string;
  businessId: string;
  role: 'owner' | 'employee';
  ip: string | null;
};

export type CustomerActor = {
  customerId: string;
  businessId: string;
  ip: string | null;
};

export async function audit(
  client: Db,
  input: {
    businessId: string | null;
    actorType: string;
    actorId: string | null;
    action: string;
    entityType: string;
    entityId: string | null;
    metadata?: Record<string, unknown>;
    ip?: string | null;
  },
) {
  await client.query('SELECT app_private.record_audit($1,$2,$3,$4,$5,$6,$7::jsonb,$8)', [
    input.businessId,
    input.actorType,
    input.actorId,
    input.action,
    input.entityType,
    input.entityId,
    JSON.stringify(redact(input.metadata ?? {})),
    input.ip ?? null,
  ]);
}

export async function notifyOwners(client: Db, businessId: string, title: string, body: string) {
  await client.query(
    `INSERT INTO notifications (business_id, user_id, title, body)
     SELECT bu.business_id, bu.user_id, $2, $3
     FROM business_users bu
     JOIN roles r ON r.id = bu.role_id
     WHERE bu.business_id = $1 AND r.key = 'owner' AND bu.status = 'active' AND bu.deleted_at IS NULL`,
    [businessId, title, body],
  );
}

type PlanRow = {
  key: string;
  name: string;
  status: string;
  limits: { maxCustomers: number | null; maxEmployees: number | null; maxLocations: number | null; maxAutomations: number | null };
  features: { campaigns: boolean; ai: boolean; advancedAnalytics: boolean; apiAccess: boolean };
};

export async function loadPlan(client: Db, businessId: string) {
  const plan = await one<PlanRow>(
    client,
    `SELECT p.key, p.name, s.status, p.limits, p.features
     FROM subscriptions s JOIN subscription_plans p ON p.id = s.plan_id
     WHERE s.business_id = $1`,
    [businessId],
  );
  if (!plan) throw new ApiError(403, 'subscription_missing', 'This business has no subscription.');
  return plan;
}

export async function assertFeature(client: Db, businessId: string, feature: keyof PlanRow['features']) {
  if (config.unlockAllFeatures) return;
  const plan = await loadPlan(client, businessId);
  if (!plan.features[feature]) {
    throw new ApiError(403, 'plan_feature_unavailable', `The ${plan.name} plan does not include this feature.`);
  }
}

export async function assertLimit(client: Db, businessId: string, metric: keyof PlanRow['limits'], countSql: string) {
  if (config.unlockAllFeatures) return;
  const plan = await loadPlan(client, businessId);
  const max = plan.limits[metric];
  if (max == null) return;
  const count = await one<{ n: number }>(client, countSql, [businessId]);
  if ((count?.n ?? 0) >= max) {
    throw new ApiError(403, 'plan_limit_reached', `The ${plan.name} plan allows ${max} for this limit.`);
  }
}

export async function requireActiveBusiness(client: Db, businessId: string) {
  const business = await one<{ status: string; name: string; timezone: string; currency: string; accent_color: string }>(
    client,
    `SELECT status, name, timezone, currency, accent_color FROM businesses WHERE id = $1 AND deleted_at IS NULL`,
    [businessId],
  );
  if (!business) throw new ApiError(404, 'business_not_found', 'That business could not be found.');
  if (business.status !== 'active') {
    throw new ApiError(403, 'business_not_active', 'This business cannot take customer activity until it is active.');
  }
  return business;
}

export async function customerFacts(client: Db, businessId: string, customerId: string) {
  const row = await one<{
    first_name: string;
    business_name: string;
    points_balance: number;
    stamps_balance: number;
    stamps_required: number | null;
    reward_name: string | null;
    program_type: string | null;
    marketing_opt_in: boolean;
    email: string | null;
    phone_e164: string;
  }>(
    client,
    `SELECT m.first_name, b.name AS business_name, coalesce(lb.points_balance, 0) AS points_balance,
            coalesce(lb.stamps_balance, 0) AS stamps_balance, p.stamps_required, p.reward_name, p.type AS program_type,
            m.marketing_opt_in, m.email, c.phone_e164
     FROM customer_business_memberships m
     JOIN customers c ON c.id = m.customer_id
     JOIN businesses b ON b.id = m.business_id
     LEFT JOIN loyalty_cards card ON card.membership_id = m.id
     LEFT JOIN loyalty_balances lb ON lb.card_id = card.id
     LEFT JOIN loyalty_programs p ON p.id = card.program_id
     WHERE m.business_id = $1 AND m.customer_id = $2 AND m.deleted_at IS NULL`,
    [businessId, customerId],
  );
  if (!row) throw new ApiError(404, 'customer_not_found', 'That customer is not in this business.');
  const stampsAway = row.stamps_required == null ? null : Math.max(row.stamps_required - row.stamps_balance, 0);
  return {
    row,
    vars: {
      first_name: row.first_name,
      business_name: row.business_name,
      points_balance: row.points_balance,
      stamps_balance: row.stamps_balance,
      stamps_required: row.stamps_required,
      stamps_away: stampsAway,
      reward_name: row.reward_name,
    } as Record<string, string | number | null>,
  };
}

export function zonedDate(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return { year: read('year'), month: read('month'), day: read('day') };
}

export type QueryClient = pg.PoolClient;

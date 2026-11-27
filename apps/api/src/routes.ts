import { Router } from 'express';
import { z } from 'zod';
import { readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config, integrationStatus } from './config.js';
import { encryptSecret, verifyWhatsAppSignature } from './crypto.js';
import { one, pool, rows, withContext } from './db.js';
import { ApiError } from './errors.js';
import { adminRoute, asyncRoute, authLimiter, customerRoute, publicLimiter, requestIp, staff, writeLimiter } from './http.js';
import { csvCell, renderTemplate, usesOnlyKnownNumbers } from './intelligence.js';
import { buildApplePassJson, buildGoogleLoyaltyObject, walletAvailability } from './passes.js';
import { adminLogin, exchangeCard, login, logout, publicBusiness, refresh, registerBusiness, registerCustomer, selectBusiness, sendVerification, updateOwnProfile } from './services/authService.js';
import { adjustBalance, recordPurchase, redeemReward, reversePurchase } from './services/loyaltyService.js';
import { assertFeature, assertLimit, audit, customerFacts, loadPlan } from './services/common.js';
import { launchCampaign } from './services/growthService.js';
import { behavior, overview, recommendations, recomputeIntelligence } from './services/readService.js';
import { buildInvoice, canCharge, plans, type PlanKey } from '../../../config/plans';

export const router = Router();

const meta = (req: Parameters<typeof requestIp>[0]) => ({ ip: requestIp(req), userAgent: req.header('user-agent') ?? null });

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new ApiError(422, 'validation_error', 'Check the submitted fields.', result.error.flatten());
  return result.data;
}

const password = z.string().min(10).max(200);
const idempotency = z.string().min(8).max(80);

router.get('/health', asyncRoute(async (_req, res) => {
  let database = 'down';
  try {
    await pool.query('SELECT 1');
    database = 'up';
  } catch {
    database = 'down';
  }
  let redis = config.redisUrl ? 'down' : 'not_configured';
  if (config.redisUrl) {
    try {
      const { default: IORedis } = await import('ioredis');
      const client = new IORedis(config.redisUrl, { maxRetriesPerRequest: 1, connectTimeout: 1000 });
      const pong = await client.ping();
      redis = pong === 'PONG' ? 'up' : 'down';
      client.disconnect();
    } catch {
      redis = 'down';
    }
  }
  res.json({ status: database === 'up' ? 'ok' : 'degraded', database, redis, integrations: integrationStatus() });
}));

router.get('/openapi.yaml', asyncRoute(async (_req, res) => {
  const file = resolve(dirname(fileURLToPath(import.meta.url)), '../../../docs/openapi.yaml');
  const body = await readFile(file, 'utf8');
  res.type('text/yaml').send(body);
}));

router.post('/auth/register', authLimiter, asyncRoute(async (req, res) => {
  const body = parse(z.object({
    businessName: z.string().min(2).max(80),
    slug: z.string().min(2).max(48).optional(),
    category: z.enum(['coffee_shop', 'cafe', 'restaurant', 'bakery', 'barbershop', 'gym', 'retail', 'beauty', 'other']),
    country: z.string().regex(/^[A-Z]{2}$/),
    timezone: z.string().min(1).max(80),
    currency: z.string().regex(/^[A-Z]{3}$/),
    email: z.string().email(),
    password,
    firstName: z.string().min(1).max(60),
    lastName: z.string().min(1).max(60),
  }), req.body);
  res.status(201).json(await registerBusiness(body, meta(req)));
}));

router.post('/auth/login', authLimiter, asyncRoute(async (req, res) => {
  const body = parse(z.object({ email: z.string().email(), password: z.string().min(1), businessId: z.string().uuid().optional() }), req.body);
  res.json(await login(body.email, body.password, body.businessId, meta(req)));
}));

router.post('/auth/select-business', authLimiter, asyncRoute(async (req, res) => {
  const body = parse(z.object({ selectionToken: z.string().min(10), businessId: z.string().uuid() }), req.body);
  res.json(await selectBusiness(body.selectionToken, body.businessId, meta(req)));
}));

router.post('/auth/refresh', authLimiter, asyncRoute(async (req, res) => {
  const body = parse(z.object({ refreshToken: z.string().min(20) }), req.body);
  res.json(await refresh(body.refreshToken, meta(req)));
}));

router.post('/auth/logout', asyncRoute(async (req, res) => {
  const body = parse(z.object({ refreshToken: z.string().optional() }), req.body ?? {});
  await logout(body.refreshToken);
  res.json({ ok: true });
}));

router.post('/auth/admin/login', authLimiter, asyncRoute(async (req, res) => {
  const body = parse(z.object({ email: z.string().email(), password: z.string().min(1) }), req.body);
  res.json(await adminLogin(body.email, body.password, meta(req)));
}));

router.post('/auth/customer/exchange', authLimiter, asyncRoute(async (req, res) => {
  const body = parse(z.object({ cardToken: z.string().min(20) }), req.body);
  res.json(await exchangeCard(body.cardToken, meta(req)));
}));

router.get('/auth/me', asyncRoute(async (req, res) => {
  const header = req.header('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const { verifyAccess } = await import('./crypto.js');
  const auth = verifyAccess(token);
  if (auth.purpose !== 'access') throw new ApiError(401, 'unauthorized', 'Sign in required.');
  if (auth.typ === 'platform_admin') {
    res.json({ type: 'platform_admin' });
    return;
  }
  if (auth.typ === 'customer' && auth.businessId && auth.customerId) {
    const profile = await withContext({ businessId: auth.businessId, customerId: auth.customerId, actorRole: 'customer' }, (client) =>
      one(client, `SELECT m.first_name, m.last_name, m.email, m.birthday, m.marketing_opt_in, m.location_opt_in, b.name AS business_name
                   FROM customer_business_memberships m JOIN businesses b ON b.id = m.business_id
                   WHERE m.business_id = $1 AND m.customer_id = $2 AND m.deleted_at IS NULL`, [auth.businessId, auth.customerId]),
    );
    res.json({ type: 'customer', profile });
    return;
  }
  const me = await withContext({ businessId: auth.businessId, userId: auth.sub, actorRole: auth.role }, async (client) => {
    const profile = await one(client, `SELECT u.first_name, u.last_name, u.email, b.id AS business_id, b.name, b.slug, b.status, b.category, b.country, b.timezone, b.currency, b.accent_color, b.logo_url, b.phone_verification_required
      FROM users u JOIN businesses b ON b.id = $2 WHERE u.id = $1`, [auth.sub, auth.businessId]);
    const plan = auth.businessId ? await loadPlan(client, auth.businessId) : null;
    return { profile, plan, role: auth.role, enforcement: config.unlockAllFeatures ? 'development_unlock' : 'plan' };
  });
  res.json({ type: 'business_user', ...me });
}));

router.get('/public/businesses/:slug', publicLimiter, asyncRoute(async (req, res) => {
  const business = await publicBusiness(String(req.params.slug));
  res.json({
    name: business.name,
    slug: business.slug,
    category: business.category,
    country: business.country,
    currency: business.currency,
    accentColor: business.accent_color,
    logoUrl: business.logo_url,
    status: business.status,
    phoneVerificationRequired: business.phone_verification_required,
    program: business.program_type ? {
      type: business.program_type,
      stampsRequired: business.stamps_required,
      rewardName: business.reward_name,
      pointsPerCurrencyUnit: business.points_per_currency_unit == null ? null : Number(business.points_per_currency_unit),
    } : null,
  });
}));

router.post('/public/businesses/:slug/verification', publicLimiter, asyncRoute(async (req, res) => {
  const body = parse(z.object({ phone: z.string().min(4).max(30) }), req.body);
  res.json(await sendVerification(String(req.params.slug), body.phone));
}));

router.post('/public/businesses/:slug/register', publicLimiter, asyncRoute(async (req, res) => {
  const body = parse(z.object({
    firstName: z.string().min(1).max(60),
    lastName: z.string().min(1).max(60),
    phone: z.string().min(4).max(30),
    email: z.string().email().optional(),
    birthday: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    marketingOptIn: z.boolean(),
    acceptedTerms: z.literal(true),
    code: z.string().regex(/^\d{6}$/).optional(),
  }), req.body);
  res.status(201).json(await registerCustomer({ ...body, slug: String(req.params.slug) }, meta(req)));
}));

router.get('/public/cards/:token', publicLimiter, asyncRoute(async (req, res) => {
  const found = await one<{ business_id: string; customer_id: string; card_id: string }>(pool, 'SELECT * FROM app_private.lookup_card($1)', [String(req.params.token)]);
  if (!found) throw new ApiError(404, 'card_not_found', 'This loyalty card is not active.');
  const payload = await withContext({ businessId: found.business_id, customerId: found.customer_id, actorRole: 'customer' }, async (client) => {
    const card = await one<{
      first_name: string; business_name: string; accent_color: string; logo_url: string | null; category: string; currency: string;
      program_type: string | null; stamps_required: number | null; reward_name: string | null; points_balance: number; stamps_balance: number;
    }>(client, `SELECT m.first_name, b.name AS business_name, b.accent_color, b.logo_url, b.category, b.currency,
                      p.type AS program_type, p.stamps_required, p.reward_name, lb.points_balance, lb.stamps_balance
               FROM customer_business_memberships m
               JOIN businesses b ON b.id = m.business_id
               JOIN loyalty_cards c ON c.membership_id = m.id
               JOIN loyalty_balances lb ON lb.card_id = c.id
               LEFT JOIN loyalty_programs p ON p.id = c.program_id
               WHERE m.customer_id = $1 AND m.business_id = $2 AND m.deleted_at IS NULL`, [found.customer_id, found.business_id]);
    const history = await rows(client, `SELECT t.id, t.type, t.amount_cents, t.created_at, t.status, l.points_delta, l.stamps_delta
      FROM transactions t LEFT JOIN loyalty_ledger l ON l.transaction_id = t.id
      WHERE t.customer_id = $1 AND t.business_id = $2 ORDER BY t.created_at DESC LIMIT 20`, [found.customer_id, found.business_id]);
    const rewards = await rows(client, `SELECT id, name, description, cost_points, cost_stamps FROM rewards WHERE business_id = $1 AND active = true`, [found.business_id]);
    const offers = await rows<{ public_title: string | null; body: string }>(client, `SELECT public_title, body FROM marketing_campaigns WHERE business_id = $1 AND show_on_card = true AND status = 'running'`, [found.business_id]);
    const facts = await customerFacts(client, found.business_id, found.customer_id);
    return { card, history, rewards, offers: offers.map((offer) => ({ title: offer.public_title, body: renderTemplate(offer.body, facts.vars) })) };
  });
  const wallets = walletAvailability();
  res.json({ ...payload, wallet: { apple: wallets.apple, google: wallets.google } });
}));

router.get('/public/unsubscribe', publicLimiter, asyncRoute(async (req, res) => {
  const token = String(req.query.token ?? '');
  const { unsubscribe } = await import('./services/authService.js');
  await unsubscribe(token);
  res.json({ ok: true });
}));

router.patch('/me', customerRoute(async (req, res, client, actor) => {
  const body = parse(z.object({
    firstName: z.string().min(1).max(60).optional(),
    lastName: z.string().min(1).max(60).optional(),
    email: z.string().email().nullable().optional(),
    birthday: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    marketingOptIn: z.boolean().optional(),
    locationOptIn: z.boolean().optional(),
  }), req.body);
  await updateOwnProfile(actor, client, body);
  res.json({ ok: true });
}));

router.post('/me/delete', customerRoute(async (req, res, _client, actor) => {
  await pool.query('SELECT app_private.anonymize_membership($1,$2,$3,$4)', [actor.businessId, actor.customerId, 'customer', actor.customerId]);
  res.json({ ok: true });
}));

router.get('/businesses/current', staff(['owner', 'employee'], async (_req, res, client, actor) => {
  const business = await one(client, `SELECT id, name, slug, category, country, timezone, currency, accent_color, logo_url, status, phone_verification_required, email FROM businesses WHERE id = $1`, [actor.businessId]);
  res.json(business);
}));

router.patch('/businesses/current', staff(['owner'], async (req, res, client, actor) => {
  const body = parse(z.object({
    name: z.string().min(2).max(80).optional(),
    accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    logoUrl: z.string().url().startsWith('https://').nullable().optional(),
    phoneVerificationRequired: z.boolean().optional(),
    timezone: z.string().min(1).max(80).optional(),
  }), req.body);
  if (body.timezone) {
    try { Intl.DateTimeFormat(undefined, { timeZone: body.timezone }); } catch { throw new ApiError(422, 'invalid_timezone', 'Choose a valid timezone.'); }
  }
  if (body.phoneVerificationRequired && config.smsProvider !== 'console') {
    throw new ApiError(503, 'sms_not_configured', 'Turn on phone verification only after an SMS provider is configured. The console provider is development-only.');
  }
  await client.query(
    `UPDATE businesses SET
       name = coalesce($2, name), accent_color = coalesce($3, accent_color), logo_url = coalesce($4, logo_url),
       phone_verification_required = coalesce($5, phone_verification_required), timezone = coalesce($6, timezone)
     WHERE id = $1`,
    [actor.businessId, body.name ?? null, body.accentColor ?? null, body.logoUrl === undefined ? null : body.logoUrl, body.phoneVerificationRequired ?? null, body.timezone ?? null],
  );
  res.json({ ok: true });
}));

router.get('/locations', staff(['owner'], async (_req, res, client, actor) => {
  res.json(await rows(client, `SELECT id, name, address, latitude, longitude, geofence_radius_meters, is_primary FROM business_locations WHERE business_id = $1 AND deleted_at IS NULL ORDER BY is_primary DESC, name`, [actor.businessId]));
}));

router.post('/locations', writeLimiter, staff(['owner'], async (req, res, client, actor) => {
  await assertLimit(client, actor.businessId, 'maxLocations', `SELECT count(*)::int AS n FROM business_locations WHERE business_id = $1 AND deleted_at IS NULL`);
  const body = parse(z.object({
    name: z.string().min(1).max(80),
    address: z.string().max(200).optional(),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
    geofenceRadiusMeters: z.number().int().min(50).max(5000).optional(),
    isPrimary: z.boolean().optional(),
  }), req.body);
  if ((body.latitude == null) !== (body.longitude == null)) throw new ApiError(422, 'invalid_location', 'Provide both latitude and longitude, or neither.');
  const created = await one(client, `INSERT INTO business_locations (business_id, name, address, latitude, longitude, geofence_radius_meters, is_primary)
    VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`, [actor.businessId, body.name, body.address ?? null, body.latitude ?? null, body.longitude ?? null, body.geofenceRadiusMeters ?? null, body.isPrimary ?? false]);
  res.status(201).json(created);
}));

router.get('/employees', staff(['owner'], async (_req, res, client, actor) => {
  res.json(await rows(client, `SELECT bu.id, bu.status, u.first_name, u.last_name, u.email, r.key AS role
    FROM business_users bu JOIN users u ON u.id = bu.user_id JOIN roles r ON r.id = bu.role_id
    WHERE bu.business_id = $1 AND bu.deleted_at IS NULL ORDER BY u.last_name`, [actor.businessId]));
}));

router.post('/employees', writeLimiter, staff(['owner'], async (req, res, client, actor) => {
  await assertLimit(client, actor.businessId, 'maxEmployees', `SELECT count(*)::int AS n FROM business_users WHERE business_id = $1 AND deleted_at IS NULL`);
  const body = parse(z.object({ email: z.string().email(), password, firstName: z.string().min(1).max(60), lastName: z.string().min(1).max(60) }), req.body);
  const { hashPassword } = await import('./crypto.js');
  const id = await one<{ create_employee: string }>(pool, 'SELECT app_private.create_employee($1,$2,$3,$4,$5,$6)', [actor.userId, actor.businessId, body.email, await hashPassword(body.password), body.firstName, body.lastName]);
  res.status(201).json({ id: id?.create_employee });
}));

router.patch('/employees/:id', staff(['owner'], async (req, res, client, actor) => {
  const body = parse(z.object({ status: z.enum(['active', 'disabled']) }), req.body);
  await client.query(`UPDATE business_users SET status = $3 WHERE id = $1 AND business_id = $2 AND deleted_at IS NULL`, [req.params.id, actor.businessId, body.status]);
  res.json({ ok: true });
}));

router.get('/customers', staff(['owner', 'employee'], async (req, res, client, actor) => {
  const query = parse(z.object({
    q: z.string().max(80).optional(),
    segment: z.enum(['new', 'regular', 'loyal', 'vip', 'at_risk', 'inactive', 'lost']).optional(),
    sort: z.enum(['recent', 'spend', 'name', 'newest']).default('newest'),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    offset: z.coerce.number().int().min(0).default(0),
  }), req.query);
  const sort = query.sort ?? 'newest';
  const order = { recent: 'last_visit_at DESC NULLS LAST', spend: 'spend_cents DESC', name: 'm.last_name ASC, m.first_name ASC', newest: 'm.joined_at DESC' }[sort];
  const search = query.q ? `%${query.q.replace(/[%_]/g, '')}%` : null;
  const customers = await rows(client, `SELECT m.customer_id, m.first_name, m.last_name, m.email, m.birthday, m.marketing_opt_in, m.joined_at, m.status,
      c.phone_e164, s.segment_key, coalesce(lb.points_balance, 0) AS points_balance, coalesce(lb.stamps_balance, 0) AS stamps_balance,
      coalesce(tx.visits, 0) AS visits, coalesce(tx.spend_cents, 0) AS spend_cents, tx.last_visit_at
    FROM customer_business_memberships m
    JOIN customers c ON c.id = m.customer_id
    LEFT JOIN customer_segments s ON s.business_id = m.business_id AND s.customer_id = m.customer_id
    LEFT JOIN loyalty_cards card ON card.membership_id = m.id
    LEFT JOIN loyalty_balances lb ON lb.card_id = card.id
    LEFT JOIN LATERAL (
      SELECT count(*) FILTER (WHERE type = 'purchase' AND status = 'completed')::int AS visits,
             coalesce(sum(amount_cents) FILTER (WHERE type = 'purchase' AND status = 'completed'), 0)::int AS spend_cents,
             max(created_at) FILTER (WHERE type = 'purchase' AND status = 'completed') AS last_visit_at
      FROM transactions t WHERE t.business_id = m.business_id AND t.customer_id = m.customer_id
    ) tx ON true
    WHERE m.business_id = $1 AND m.deleted_at IS NULL
      AND ($2::text IS NULL OR m.first_name ILIKE $2 OR m.last_name ILIKE $2 OR c.phone_e164 ILIKE $2 OR coalesce(m.email, '') ILIKE $2 OR (m.first_name || ' ' || m.last_name) ILIKE $2)
      AND ($3::text IS NULL OR s.segment_key = $3)
    ORDER BY ${order}
    LIMIT $4 OFFSET $5`, [actor.businessId, search, query.segment ?? null, query.limit, query.offset]);
  res.json(customers);
}));

router.get('/customers/export.csv', staff(['owner'], async (_req, res, client, actor) => {
  const customers = await rows<Record<string, unknown>>(client, `SELECT m.customer_id, m.first_name, m.last_name, c.phone_e164, m.email, m.birthday, m.marketing_opt_in, m.joined_at
    FROM customer_business_memberships m JOIN customers c ON c.id = m.customer_id
    WHERE m.business_id = $1 AND m.deleted_at IS NULL ORDER BY m.joined_at DESC`, [actor.businessId]);
  const headers = ['customer_id', 'first_name', 'last_name', 'phone_e164', 'email', 'birthday', 'marketing_opt_in', 'joined_at'];
  const csv = [headers.join(','), ...customers.map((row) => headers.map((header) => csvCell(row[header])).join(','))].join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="customers.csv"');
  res.send(csv);
}));

router.get('/customers/:id', staff(['owner', 'employee'], async (req, res, client, actor) => {
  const customer = await one(client, `SELECT m.customer_id, m.first_name, m.last_name, m.email, m.birthday, m.marketing_opt_in, m.location_opt_in, m.joined_at, m.status, c.phone_e164,
      s.segment_key, s.reasons, s.r_score, s.f_score, s.m_score, s.method, lb.points_balance, lb.stamps_balance
    FROM customer_business_memberships m
    JOIN customers c ON c.id = m.customer_id
    LEFT JOIN customer_segments s ON s.business_id = m.business_id AND s.customer_id = m.customer_id
    LEFT JOIN loyalty_cards card ON card.membership_id = m.id
    LEFT JOIN loyalty_balances lb ON lb.card_id = card.id
    WHERE m.business_id = $1 AND m.customer_id = $2 AND m.deleted_at IS NULL`, [actor.businessId, req.params.id]);
  if (!customer) throw new ApiError(404, 'customer_not_found', 'That customer is not in this business.');
  const transactions = await rows(client, `SELECT id, type, status, amount_cents, source, created_at, note FROM transactions WHERE business_id = $1 AND customer_id = $2 ORDER BY created_at DESC LIMIT 50`, [actor.businessId, req.params.id]);
  const notes = actor.role === 'owner' || actor.role === 'employee'
    ? await rows(client, `SELECT id, body, created_at FROM customer_notes WHERE business_id = $1 AND customer_id = $2 ORDER BY created_at DESC`, [actor.businessId, req.params.id])
    : [];
  const messages = actor.role === 'owner'
    ? await rows(client, `SELECT id, channel, purpose, status, error, created_at FROM message_logs WHERE business_id = $1 AND customer_id = $2 ORDER BY created_at DESC LIMIT 50`, [actor.businessId, req.params.id])
    : [];
  res.json({ customer, transactions, notes, messages });
}));

router.post('/customers/:id/notes', staff(['owner', 'employee'], async (req, res, client, actor) => {
  const body = parse(z.object({ body: z.string().min(1).max(2000) }), req.body);
  const note = await one(client, `INSERT INTO customer_notes (business_id, customer_id, author_user_id, body) VALUES ($1,$2,$3,$4) RETURNING id, created_at`, [actor.businessId, req.params.id, actor.userId, body.body]);
  res.status(201).json(note);
}));

router.post('/customers/:id/anonymize', staff(['owner'], async (req, res, _client, actor) => {
  await pool.query('SELECT app_private.anonymize_membership($1,$2,$3,$4)', [actor.businessId, req.params.id, 'owner', actor.userId]);
  res.json({ ok: true });
}));

const programSchema = z.object({
  name: z.string().min(2).max(80),
  type: z.enum(['stamps', 'points']),
  stampsRequired: z.number().int().min(2).max(50).optional(),
  stampsPerPurchase: z.number().int().min(1).max(10).default(1),
  minPurchaseCents: z.number().int().min(0).default(0),
  pointsPerCurrencyUnit: z.number().positive().max(10000).optional(),
  pointsExpiryDays: z.number().int().min(7).max(3650).nullable().optional(),
  weekdayMultiplierBps: z.record(z.string().regex(/^[0-6]$/), z.number().int().min(100).max(1000)).optional(),
  rewardName: z.string().min(2).max(80).optional(),
}).superRefine((value, ctx) => {
  if (value.type === 'stamps' && (value.stampsRequired == null || !value.rewardName)) ctx.addIssue({ code: 'custom', message: 'Stamp programs need a stamp count and reward name.' });
  if (value.type === 'points' && value.pointsPerCurrencyUnit == null) ctx.addIssue({ code: 'custom', message: 'Points programs need a points rate.' });
});

router.get('/loyalty/program', staff(['owner', 'employee'], async (_req, res, client, actor) => {
  res.json(await one(client, `SELECT id, name, type, status, stamps_required, stamps_per_purchase, min_purchase_cents, points_per_currency_unit, points_expiry_days, weekday_multiplier_bps, reward_name FROM loyalty_programs WHERE business_id = $1 AND status = 'active'`, [actor.businessId]));
}));

router.post('/loyalty/program', staff(['owner'], async (req, res, client, actor) => {
  const body = parse(programSchema, req.body);
  const existing = await one<{ id: string; type: string }>(client, `SELECT id, type FROM loyalty_programs WHERE business_id = $1 AND status = 'active'`, [actor.businessId]);
  if (existing && existing.type !== body.type) {
    const ledger = await one<{ n: number }>(client, `SELECT count(*)::int AS n FROM loyalty_ledger WHERE business_id = $1`, [actor.businessId]);
    if ((ledger?.n ?? 0) > 0) throw new ApiError(409, 'program_has_history', 'This program already has loyalty history, so its type cannot be changed.');
    await client.query(`UPDATE loyalty_programs SET status = 'archived' WHERE id = $1`, [existing.id]);
  }
  const saved = existing && existing.type === body.type
    ? await one(client, `UPDATE loyalty_programs SET name = $2, stamps_required = $3, stamps_per_purchase = $4, min_purchase_cents = $5, points_per_currency_unit = $6, points_expiry_days = $7, weekday_multiplier_bps = $8::jsonb, reward_name = $9 WHERE id = $1 RETURNING id`, [existing.id, body.name, body.stampsRequired ?? null, body.stampsPerPurchase, body.minPurchaseCents, body.pointsPerCurrencyUnit ?? null, body.pointsExpiryDays ?? null, JSON.stringify(body.weekdayMultiplierBps ?? {}), body.rewardName ?? null])
    : await one(client, `INSERT INTO loyalty_programs (business_id, name, type, stamps_required, stamps_per_purchase, min_purchase_cents, points_per_currency_unit, points_expiry_days, weekday_multiplier_bps, reward_name)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10) RETURNING id`, [actor.businessId, body.name, body.type, body.stampsRequired ?? null, body.stampsPerPurchase, body.minPurchaseCents, body.pointsPerCurrencyUnit ?? null, body.pointsExpiryDays ?? null, JSON.stringify(body.weekdayMultiplierBps ?? {}), body.rewardName ?? null]);
  if (body.type === 'stamps' && saved && body.rewardName && body.stampsRequired) {
    const programId = (saved as { id: string }).id;
    const reward = await one<{ id: string }>(client, `SELECT id FROM rewards WHERE program_id = $1 AND cost_stamps IS NOT NULL ORDER BY created_at LIMIT 1`, [programId]);
    if (reward) {
      await client.query(`UPDATE rewards SET name = $2, cost_stamps = $3, active = true WHERE id = $1`, [reward.id, body.rewardName, body.stampsRequired]);
    } else {
      await client.query(`INSERT INTO rewards (business_id, program_id, name, cost_stamps) VALUES ($1,$2,$3,$4)`, [actor.businessId, programId, body.rewardName, body.stampsRequired]);
    }
  }
  res.status(existing ? 200 : 201).json(saved);
}));

router.get('/rewards', staff(['owner', 'employee'], async (_req, res, client, actor) => {
  res.json(await rows(client, `SELECT id, name, description, cost_points, cost_stamps, active FROM rewards WHERE business_id = $1 ORDER BY created_at`, [actor.businessId]));
}));

router.post('/rewards', staff(['owner'], async (req, res, client, actor) => {
  const body = parse(z.object({ name: z.string().min(2).max(80), description: z.string().max(300).optional(), costPoints: z.number().int().positive().optional(), costStamps: z.number().int().positive().optional() }).refine((value) => value.costPoints || value.costStamps, 'A reward needs a points or stamps cost.'), req.body);
  const program = await one<{ id: string }>(client, `SELECT id FROM loyalty_programs WHERE business_id = $1 AND status = 'active'`, [actor.businessId]);
  if (!program) throw new ApiError(409, 'program_not_ready', 'Create a loyalty program first.');
  const reward = await one(client, `INSERT INTO rewards (business_id, program_id, name, description, cost_points, cost_stamps) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, [actor.businessId, program.id, body.name, body.description ?? null, body.costPoints ?? null, body.costStamps ?? null]);
  res.status(201).json(reward);
}));

router.get('/products', staff(['owner', 'employee'], async (_req, res, client, actor) => {
  res.json(await rows(client, `SELECT id, name, sku, price_cents, active FROM products WHERE business_id = $1 AND deleted_at IS NULL ORDER BY name`, [actor.businessId]));
}));

router.post('/products', staff(['owner'], async (req, res, client, actor) => {
  const body = parse(z.object({ name: z.string().min(1).max(80), sku: z.string().max(40).optional(), priceCents: z.number().int().min(0).max(100_000_000) }), req.body);
  const product = await one(client, `INSERT INTO products (business_id, name, sku, price_cents) VALUES ($1,$2,$3,$4) RETURNING id`, [actor.businessId, body.name, body.sku ?? null, body.priceCents]);
  res.status(201).json(product);
}));

router.post('/loyalty/transactions', writeLimiter, staff(['owner', 'employee'], async (req, res, client, actor) => {
  const body = parse(z.object({
    cardToken: z.string().min(8),
    amountCents: z.number().int().min(0).max(100_000_000),
    idempotencyKey: idempotency,
    source: z.enum(['qr', 'manual']).default('manual'),
    note: z.string().max(200).optional(),
    locationId: z.string().uuid().optional(),
    acknowledgeRapidRepeat: z.boolean().optional(),
    items: z.array(z.object({ productId: z.string().uuid().optional(), name: z.string().min(1).max(80), quantity: z.number().int().positive().max(1000), unitPriceCents: z.number().int().min(0), lineTotalCents: z.number().int().min(0) })).max(50).optional(),
  }), req.body);
  res.status(201).json(await recordPurchase(client, actor, { ...body, source: body.source ?? 'manual' }));
}));

router.post('/loyalty/transactions/:id/reverse', writeLimiter, staff(['owner', 'employee'], async (req, res, client, actor) => {
  const body = parse(z.object({ idempotencyKey: idempotency }), req.body);
  res.json(await reversePurchase(client, actor, String(req.params.id), body.idempotencyKey));
}));

router.post('/loyalty/redeem', writeLimiter, staff(['owner', 'employee'], async (req, res, client, actor) => {
  const body = parse(z.object({ cardToken: z.string().min(8), rewardId: z.string().uuid(), idempotencyKey: idempotency }), req.body);
  res.json(await redeemReward(client, actor, body));
}));

router.post('/loyalty/adjustments', writeLimiter, staff(['owner'], async (req, res, client, actor) => {
  const body = parse(z.object({
    cardToken: z.string().min(8),
    pointsDelta: z.number().int().min(-100000).max(100000),
    stampsDelta: z.number().int().min(-1000).max(1000),
    reason: z.string().min(10).max(200),
    idempotencyKey: idempotency,
  }).refine((value) => value.pointsDelta !== 0 || value.stampsDelta !== 0, 'Enter a points or stamps change.'), req.body);
  res.json(await adjustBalance(client, actor, body));
}));

router.get('/loyalty/transactions', staff(['owner', 'employee'], async (req, res, client, actor) => {
  const limit = Math.min(Number(req.query.limit ?? 50) || 50, 100);
  res.json(await rows(client, `SELECT t.id, t.type, t.status, t.amount_cents, t.currency, t.source, t.created_at, t.customer_id, m.first_name, m.last_name
    FROM transactions t JOIN customer_business_memberships m ON m.id = t.membership_id
    WHERE t.business_id = $1 ORDER BY t.created_at DESC LIMIT $2`, [actor.businessId, limit]));
}));

router.get('/analytics/overview', staff(['owner'], async (_req, res, client, actor) => {
  const business = await one<{ timezone: string; id: string }>(client, `SELECT timezone FROM businesses WHERE id = $1`, [actor.businessId]);
  const [stats, program] = await Promise.all([
    overview(client, actor.businessId, business?.timezone ?? 'UTC'),
    one(client, `SELECT id FROM loyalty_programs WHERE business_id = $1 AND status = 'active'`, [actor.businessId]),
  ]);
  const customers = stats.totalCustomers;
  res.json({ ...stats, setup: { hasProgram: Boolean(program), hasCustomers: customers > 0, hasTransactions: stats.totalVisits > 0 } });
}));

router.get('/analytics/customers', staff(['owner'], async (_req, res, client, actor) => {
  await assertFeature(client, actor.businessId, 'advancedAnalytics');
  res.json(await rows(client, `SELECT segment_key, count(*)::int AS customers FROM customer_segments WHERE business_id = $1 GROUP BY segment_key`, [actor.businessId]));
}));

router.get('/analytics/revenue', staff(['owner'], async (_req, res, client, actor) => {
  await assertFeature(client, actor.businessId, 'advancedAnalytics');
  const business = await one<{ timezone: string }>(client, `SELECT timezone FROM businesses WHERE id = $1`, [actor.businessId]);
  res.json(await rows(client, `SELECT to_char(created_at AT TIME ZONE $2, 'YYYY-MM-DD') AS day, coalesce(sum(amount_cents),0)::int AS revenue_cents, count(*)::int AS purchases
    FROM transactions WHERE business_id = $1 AND type = 'purchase' AND status = 'completed' AND created_at >= now() - interval '30 days'
    GROUP BY 1 ORDER BY 1`, [actor.businessId, business?.timezone ?? 'UTC']));
}));

router.get('/analytics/retention', staff(['owner'], async (_req, res, client, actor) => {
  await assertFeature(client, actor.businessId, 'advancedAnalytics');
  const business = await one<{ timezone: string }>(client, `SELECT timezone FROM businesses WHERE id = $1`, [actor.businessId]);
  res.json(await behavior(client, actor.businessId, business?.timezone ?? 'UTC'));
}));

router.get('/ai/segments', staff(['owner'], async (_req, res, client, actor) => {
  await assertFeature(client, actor.businessId, 'ai');
  res.json(await rows(client, `SELECT customer_id, segment_key, recency_days, frequency, monetary_cents, r_score, f_score, m_score, method, reasons, computed_at FROM customer_segments WHERE business_id = $1 ORDER BY computed_at DESC`, [actor.businessId]));
}));

router.post('/ai/recompute', staff(['owner'], async (_req, res, client, actor) => {
  await assertFeature(client, actor.businessId, 'ai');
  res.json(await recomputeIntelligence(client, actor.businessId));
}));

router.get('/ai/churn-predictions', staff(['owner'], async (_req, res, client, actor) => {
  await assertFeature(client, actor.businessId, 'ai');
  res.json(await rows(client, `SELECT customer_id, model_key, model_version, churn_probability, risk_category, is_heuristic, factors, recommended_action, computed_at FROM customer_predictions WHERE business_id = $1`, [actor.businessId]));
}));

router.get('/ai/behavior', staff(['owner'], async (_req, res, client, actor) => {
  await assertFeature(client, actor.businessId, 'ai');
  const business = await one<{ timezone: string }>(client, `SELECT timezone FROM businesses WHERE id = $1`, [actor.businessId]);
  res.json(await behavior(client, actor.businessId, business?.timezone ?? 'UTC'));
}));

router.get('/ai/recommendations', staff(['owner'], async (_req, res, client, actor) => {
  await assertFeature(client, actor.businessId, 'ai');
  const business = await one<{ timezone: string }>(client, `SELECT timezone FROM businesses WHERE id = $1`, [actor.businessId]);
  res.json(await recommendations(client, actor.businessId, business?.timezone ?? 'UTC'));
}));

router.post('/ai/generate-message', staff(['owner'], async (req, res, client, actor) => {
  await assertFeature(client, actor.businessId, 'ai');
  const body = parse(z.object({ customerId: z.string().uuid(), purpose: z.string().min(2).max(80) }), req.body);
  const facts = await customerFacts(client, actor.businessId, body.customerId);
  const template = renderTemplate('Hi {{first_name}}, this is {{business_name}}. Your balance is {{stamps_balance}} stamps and {{points_balance}} points. {{reward_name}}', facts.vars);
  let text = template;
  let generator: 'template' | 'llm' = 'template';
  if (config.llmApiKey) {
    try {
      const response = await fetch(config.llmBaseUrl, {
        method: 'POST',
        headers: { Authorization: `Bearer ${config.llmApiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: config.llmModel,
          temperature: 0.2,
          messages: [
            { role: 'system', content: 'Write one short loyalty message. Use only the provided facts. Do not invent discounts, rewards, visits, or numbers.' },
            { role: 'user', content: JSON.stringify({ purpose: body.purpose, facts: facts.vars }) },
          ],
        }),
      });
      const payload = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const draft = payload.choices?.[0]?.message?.content?.trim();
      if (response.ok && draft && usesOnlyKnownNumbers(draft, facts.vars)) {
        text = draft;
        generator = 'llm';
      }
    } catch {
      generator = 'template';
    }
  }
  res.json({ text, generator, facts: facts.vars, isHeuristic: generator === 'template' });
}));

router.get('/campaigns', staff(['owner'], async (_req, res, client, actor) => {
  await assertFeature(client, actor.businessId, 'campaigns');
  res.json(await rows(client, `SELECT id, name, channel, status, segment_key, body, public_title, show_on_card, external_template_name, launched_at, created_at FROM marketing_campaigns WHERE business_id = $1 ORDER BY created_at DESC`, [actor.businessId]));
}));

router.post('/campaigns', staff(['owner'], async (req, res, client, actor) => {
  await assertFeature(client, actor.businessId, 'campaigns');
  const body = parse(z.object({
    name: z.string().min(2).max(80),
    channel: z.enum(['email', 'whatsapp']),
    segmentKey: z.enum(['new', 'regular', 'loyal', 'vip', 'at_risk', 'inactive', 'lost']).nullable().optional(),
    body: z.string().min(2).max(1000),
    publicTitle: z.string().max(80).optional(),
    showOnCard: z.boolean().optional(),
    externalTemplateName: z.string().max(80).optional(),
  }), req.body);
  const campaign = await one(client, `INSERT INTO marketing_campaigns (business_id, name, channel, segment_key, body, public_title, show_on_card, external_template_name, created_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`, [actor.businessId, body.name, body.channel, body.segmentKey ?? null, body.body, body.publicTitle ?? null, body.showOnCard ?? false, body.externalTemplateName ?? null, actor.userId]);
  res.status(201).json(campaign);
}));

router.post('/campaigns/:id/approve', staff(['owner'], async (req, res, client, actor) => {
  await client.query(`UPDATE marketing_campaigns SET status = 'approved', approved_at = now(), approved_by = $3 WHERE id = $1 AND business_id = $2 AND status = 'draft'`, [req.params.id, actor.businessId, actor.userId]);
  res.json({ ok: true });
}));

router.post('/campaigns/:id/preview', staff(['owner'], async (req, res, client, actor) => {
  const campaign = await one<{ body: string; segment_key: string | null }>(client, `SELECT body, segment_key FROM marketing_campaigns WHERE id = $1 AND business_id = $2`, [req.params.id, actor.businessId]);
  if (!campaign) throw new ApiError(404, 'campaign_not_found', 'That campaign does not exist.');
  const sample = await rows<{ customer_id: string; first_name: string }>(client, `SELECT m.customer_id, m.first_name FROM customer_business_memberships m
    LEFT JOIN customer_segments s ON s.business_id = m.business_id AND s.customer_id = m.customer_id
    WHERE m.business_id = $1 AND m.deleted_at IS NULL AND ($2::text IS NULL OR s.segment_key = $2) LIMIT 3`, [actor.businessId, campaign.segment_key]);
  const previews = [];
  for (const customer of sample) {
    const facts = await customerFacts(client, actor.businessId, customer.customer_id);
    previews.push({ customerId: customer.customer_id, firstName: customer.first_name, body: renderTemplate(campaign.body, facts.vars) });
  }
  res.json({ previews });
}));

router.post('/campaigns/:id/launch', writeLimiter, staff(['owner'], async (req, res, client, actor) => {
  await assertFeature(client, actor.businessId, 'campaigns');
  const result = await launchCampaign(client, actor, String(req.params.id));
  await audit(client, { businessId: actor.businessId, actorType: 'user', actorId: actor.userId, action: 'campaign.launched', entityType: 'campaign', entityId: String(req.params.id), ip: actor.ip, metadata: result });
  res.json(result);
}));

router.get('/automations', staff(['owner'], async (_req, res, client, actor) => {
  await assertFeature(client, actor.businessId, 'campaigns');
  res.json(await rows(client, `SELECT id, name, trigger_type, channel, body, external_template_name, enabled FROM automation_rules WHERE business_id = $1 ORDER BY created_at DESC`, [actor.businessId]));
}));

router.post('/automations', staff(['owner'], async (req, res, client, actor) => {
  await assertFeature(client, actor.businessId, 'campaigns');
  await assertLimit(client, actor.businessId, 'maxAutomations', `SELECT count(*)::int AS n FROM automation_rules WHERE business_id = $1 AND enabled = true`);
  const body = parse(z.object({
    name: z.string().min(2).max(80),
    triggerType: z.enum(['new_registration', 'inactive_14', 'inactive_30', 'birthday', 'reward_unlocked', 'vip']),
    channel: z.enum(['email', 'whatsapp']),
    body: z.string().min(2).max(1000),
    externalTemplateName: z.string().max(80).optional(),
    enabled: z.boolean().default(false),
  }), req.body);
  const rule = await one(client, `INSERT INTO automation_rules (business_id, name, trigger_type, channel, body, external_template_name, enabled, created_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, [actor.businessId, body.name, body.triggerType, body.channel, body.body, body.externalTemplateName ?? null, body.enabled, actor.userId]);
  res.status(201).json(rule);
}));

router.patch('/automations/:id', staff(['owner'], async (req, res, client, actor) => {
  const body = parse(z.object({ enabled: z.boolean() }), req.body);
  if (body.enabled && !config.unlockAllFeatures) {
    const count = await one<{ n: number }>(client, `SELECT count(*)::int AS n FROM automation_rules WHERE business_id = $1 AND enabled = true AND id <> $2`, [actor.businessId, req.params.id]);
    const plan = await loadPlan(client, actor.businessId);
    if (plan.limits.maxAutomations != null && (count?.n ?? 0) >= plan.limits.maxAutomations) {
      throw new ApiError(403, 'plan_limit_reached', `The ${plan.name} plan allows ${plan.limits.maxAutomations} enabled automations.`);
    }
  }
  await client.query(`UPDATE automation_rules SET enabled = $3 WHERE id = $1 AND business_id = $2`, [req.params.id, actor.businessId, body.enabled]);
  res.json({ ok: true });
}));

router.get('/templates', staff(['owner'], async (_req, res, client) => {
  res.json(await rows(client, `SELECT id, name, channel, body, status, is_system FROM message_templates WHERE business_id IS NULL OR business_id = app_private.business_id() ORDER BY is_system DESC, name`));
}));

router.get('/integrations', staff(['owner'], async (_req, res, client, actor) => {
  const saved = await rows(client, `SELECT provider, status, public_config, last_error, updated_at, secret_ciphertext IS NOT NULL AS has_secret FROM business_integrations WHERE business_id = $1`, [actor.businessId]);
  res.json({ saved, platform: integrationStatus(), wallets: walletAvailability() });
}));

router.put('/integrations/whatsapp', staff(['owner'], async (req, res, client, actor) => {
  const body = parse(z.object({
    phoneNumberId: z.string().min(4).max(40),
    businessAccountId: z.string().min(4).max(40),
    accessToken: z.string().min(10).max(2000),
    language: z.string().min(2).max(12).default('en'),
  }), req.body);
  const ciphertext = encryptSecret(body.accessToken);
  await client.query(
    `INSERT INTO business_integrations (business_id, provider, status, public_config, secret_ciphertext)
     VALUES ($1, 'whatsapp', 'connected', $2::jsonb, $3)
     ON CONFLICT (business_id, provider) DO UPDATE SET status = 'connected', public_config = excluded.public_config, secret_ciphertext = excluded.secret_ciphertext, last_error = NULL`,
    [actor.businessId, JSON.stringify({ phoneNumberId: body.phoneNumberId, businessAccountId: body.businessAccountId, language: body.language, parameterMode: 'single_text' }), ciphertext],
  );
  await audit(client, { businessId: actor.businessId, actorType: 'user', actorId: actor.userId, action: 'integration.whatsapp_saved', entityType: 'integration', entityId: null, ip: actor.ip });
  res.json({ ok: true, status: 'connected' });
}));

router.get('/wallet/status', staff(['owner'], async (_req, res) => {
  res.json(walletAvailability());
}));

router.get('/billing', staff(['owner'], async (_req, res, client, actor) => {
  const stored = await rows<{ key: string; name: string; price_cents: number | null; billing_interval: string; limits: unknown; features: unknown }>(
    client,
    `SELECT key, name, price_cents, billing_interval, limits, features FROM subscription_plans ORDER BY price_cents NULLS LAST`,
  );
  const current = await loadPlan(client, actor.businessId);
  const business = await one<{ country: string }>(client, `SELECT country FROM businesses WHERE id = $1`, [actor.businessId]);
  const catalog = stored.map((plan) => {
    const price = plan.key in plans ? plans[plan.key as PlanKey] : null;
    return price
      ? { ...plan, currency: 'USD', price_cents: price.monthlyCents, yearly_price_cents: price.yearlyCents, extra_branch_cents: price.extraBranchMonthlyCents }
      : { ...plan, currency: 'USD', yearly_price_cents: null, extra_branch_cents: null };
  });
  res.json({
    plans: catalog,
    current,
    country: business?.country ?? null,
    enforcement: config.unlockAllFeatures ? 'development_unlock' : 'plan',
    checkout: config.paymentProvider === 'stripe' && config.stripeSecretKey ? 'stripe' : 'not_configured',
    chargeCurrencies: ['USD'],
  });
}));

router.post('/billing/checkout', staff(['owner'], async (req, res, client, actor) => {
  const body = parse(z.object({
    planKey: z.enum(['starter', 'pro', 'business', 'premium', 'enterprise']),
    interval: z.enum(['month', 'year']).optional(),
    currency: z.enum(['USD', 'SAR']).optional(),
    extraBranches: z.number().int().min(0).max(100).optional(),
  }), req.body);
  const interval = body.interval ?? 'month';
  const currency = body.currency ?? 'USD';
  const extraBranches = body.extraBranches ?? 0;
  if (body.planKey in plans) {
    const business = await one<{ country: string }>(client, `SELECT country FROM businesses WHERE id = $1`, [actor.businessId]);
    try {
      const invoice = buildInvoice({
        plan: body.planKey as PlanKey,
        interval,
        currency,
        extraBranches,
        country: business?.country,
      });
      if (!canCharge(currency)) {
        throw new ApiError(422, 'currency_not_chargeable', `${currency} is an approximate price. Checkout charges USD until the gateway supports ${currency}.`, invoice);
      }
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (error instanceof Error && error.message === 'extra_branch_not_allowed') {
        throw new ApiError(422, 'extra_branch_not_allowed', 'This plan does not include extra branches.');
      }
      throw error;
    }
  }
  if (config.paymentProvider !== 'stripe' || !config.stripeSecretKey) {
    throw new ApiError(503, 'payments_not_configured', 'Checkout is not configured. Set a payment provider and test it before charging cards. A platform admin can change the plan manually.');
  }
  throw new ApiError(501, 'payments_not_tested', 'Stripe credentials are present, but checkout is not enabled until the webhook and price mapping are tested.');
}));

router.get('/notifications', staff(['owner', 'employee'], async (_req, res, client, actor) => {
  res.json(await rows(client, `SELECT id, title, body, read_at, created_at FROM notifications WHERE business_id = $1 AND user_id = $2 ORDER BY created_at DESC LIMIT 30`, [actor.businessId, actor.userId]));
}));

router.post('/notifications/:id/read', staff(['owner', 'employee'], async (req, res, client, actor) => {
  await client.query(`UPDATE notifications SET read_at = now() WHERE id = $1 AND business_id = $2 AND user_id = $3`, [req.params.id, actor.businessId, actor.userId]);
  res.json({ ok: true });
}));

router.get('/audit', staff(['owner'], async (_req, res, client, actor) => {
  res.json(await rows(client, `SELECT id, actor_type, action, entity_type, created_at FROM audit_logs WHERE business_id = $1 ORDER BY created_at DESC LIMIT 50`, [actor.businessId]));
}));

router.get('/admin/businesses', adminRoute(async (_req, res, client) => {
  res.json(await rows(client, `SELECT b.id, b.name, b.slug, b.status, b.created_at, p.key AS plan
    FROM businesses b LEFT JOIN subscriptions s ON s.business_id = b.id LEFT JOIN subscription_plans p ON p.id = s.plan_id
    WHERE b.deleted_at IS NULL ORDER BY b.created_at DESC`));
}));

router.post('/admin/businesses/:id/status', adminRoute(async (req, res, _client, adminId) => {
  const body = parse(z.object({ status: z.enum(['pending', 'active', 'suspended']) }), req.body);
  await pool.query('SELECT app_private.set_business_status($1,$2,$3)', [adminId, req.params.id, body.status]);
  res.json({ ok: true });
}));

router.post('/admin/businesses/:id/plan', adminRoute(async (req, res, _client, adminId) => {
  const body = parse(z.object({ planKey: z.enum(['starter', 'pro', 'business', 'premium', 'enterprise']) }), req.body);
  await pool.query('SELECT app_private.set_subscription_plan($1,$2,$3)', [adminId, req.params.id, body.planKey]);
  res.json({ ok: true });
}));

router.get('/admin/activity', adminRoute(async (_req, res, client) => {
  res.json(await rows(client, `SELECT id, business_id, actor_type, action, entity_type, created_at FROM audit_logs ORDER BY created_at DESC LIMIT 100`));
}));

router.get('/webhooks/whatsapp', asyncRoute(async (req, res) => {
  if (!config.whatsappVerifyToken) throw new ApiError(503, 'whatsapp_not_configured', 'Set WHATSAPP_VERIFY_TOKEN before receiving webhooks.');
  if (req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === config.whatsappVerifyToken) {
    res.status(200).send(String(req.query['hub.challenge'] ?? ''));
    return;
  }
  throw new ApiError(403, 'webhook_rejected', 'Webhook verification failed.');
}));

router.post('/webhooks/whatsapp', asyncRoute(async (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body ?? {}));
  if (!verifyWhatsAppSignature(raw, req.header('x-hub-signature-256'))) {
    throw new ApiError(401, 'invalid_signature', 'The webhook signature is invalid.');
  }
  const payload = JSON.parse(raw.toString('utf8')) as {
    entry?: Array<{ changes?: Array<{ value?: { metadata?: { phone_number_id?: string }; statuses?: Array<{ id: string; status: string }>; messages?: Array<{ from: string; id: string; text?: { body?: string } }> } }> }>;
  };
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value;
      const phoneNumberId = value?.metadata?.phone_number_id;
      if (!phoneNumberId) continue;
      const business = await one<{ business_for_whatsapp: string }>(pool, 'SELECT app_private.business_for_whatsapp($1)', [phoneNumberId]);
      if (!business?.business_for_whatsapp) continue;
      await withContext({ businessId: business.business_for_whatsapp, actorRole: 'system' }, async (client) => {
        for (const status of value?.statuses ?? []) {
          const mapped = status.status === 'read' ? 'delivered' : status.status === 'failed' ? 'failed' : status.status === 'delivered' ? 'delivered' : 'sent';
          await client.query(`UPDATE message_logs SET status = $3, provider_message_id = $2 WHERE provider_message_id = $2 AND business_id = $1`, [business.business_for_whatsapp, status.id, mapped]);
        }
        for (const message of value?.messages ?? []) {
          await client.query(
            `INSERT INTO message_logs (business_id, channel, direction, purpose, to_address, body_rendered, provider, provider_message_id, status)
             VALUES ($1,'whatsapp','inbound','transactional',$2,$3,'whatsapp',$4,'received')
             ON CONFLICT (provider, provider_message_id) WHERE provider_message_id IS NOT NULL DO NOTHING`,
            [business.business_for_whatsapp, message.from, message.text?.body ?? '', message.id],
          );
        }
      });
    }
  }
  res.json({ ok: true });
}));

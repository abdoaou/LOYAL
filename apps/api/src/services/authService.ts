import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';
import { config } from '../config.js';
import { hashCode, hashPassword, hashToken, newRefreshToken, signAccess, verificationCode, verifyPassword } from '../crypto.js';
import { one, pool, rethrowPg, withContext, type Db } from '../db.js';
import { ApiError } from '../errors.js';
import { logger } from '../logger.js';
import { audit, assertLimit, customerFacts, notifyOwners, type CustomerActor, type StaffActor } from './common.js';
import { enqueueTrigger } from './growthService.js';

export function toE164(input: string, country: string) {
  const phone = parsePhoneNumberFromString(input, country as CountryCode);
  if (!phone?.isValid()) throw new ApiError(422, 'invalid_phone', 'Enter a valid phone number.');
  return phone.number;
}

export function slugify(value: string) {
  const slug = value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length < 2) {
    throw new ApiError(422, 'invalid_slug', 'Use a business link with letters, numbers, and hyphens.');
  }
  return slug;
}

type Membership = {
  user_id: string;
  password_hash: string;
  business_user_id: string;
  business_id: string;
  role_key: 'owner' | 'employee';
  member_status: string;
  business_status: string;
  business_name: string;
  first_name: string;
  last_name: string;
};

function tokensFor(member: Membership, meta: { ip: string | null; userAgent: string | null }) {
  return issueSession({
    subjectType: 'business_user',
    subjectId: member.user_id,
    businessId: member.business_id,
    businessUserId: member.business_user_id,
    customerId: null,
    role: member.role_key,
    meta,
  });
}

async function issueSession(input: {
  subjectType: 'business_user' | 'customer' | 'platform_admin';
  subjectId: string;
  businessId: string | null;
  businessUserId: string | null;
  customerId: string | null;
  role: string;
  meta: { ip: string | null; userAgent: string | null };
}) {
  const refreshToken = newRefreshToken();
  await pool.query('SELECT app_private.create_session($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)', [
    input.subjectType,
    input.subjectId,
    input.businessId,
    input.businessUserId,
    input.customerId,
    input.role,
    hashToken(refreshToken),
    new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    input.meta.userAgent,
    input.meta.ip,
  ]);
  const accessToken = signAccess({
    sub: input.subjectId,
    typ: input.subjectType,
    role: input.role,
    purpose: 'access',
    ...(input.businessId ? { businessId: input.businessId } : {}),
    ...(input.businessUserId ? { businessUserId: input.businessUserId } : {}),
    ...(input.customerId ? { customerId: input.customerId } : {}),
  });
  return { accessToken, refreshToken };
}

export async function registerBusiness(input: {
  businessName: string;
  slug?: string;
  category: string;
  country: string;
  timezone: string;
  currency: string;
  email: string;
  password: string;
  firstName: string;
  lastName: string;
}, meta: { ip: string | null; userAgent: string | null }) {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: input.timezone });
  } catch {
    throw new ApiError(422, 'invalid_timezone', 'Choose a valid timezone.');
  }
  const passwordHash = await hashPassword(input.password);
  try {
    const created = await one<{ business_id: string; user_id: string; business_user_id: string }>(
      pool,
      `SELECT business_id, user_id, business_user_id FROM app_private.register_business($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        input.businessName,
        slugify(input.slug || input.businessName),
        input.category,
        input.country,
        input.timezone,
        input.currency,
        input.email,
        passwordHash,
        input.firstName,
        input.lastName,
        config.autoApprove ? 'active' : 'pending',
      ],
    );
    if (!created) throw new ApiError(500, 'registration_failed', 'The business could not be created.');
    const session = await tokensFor(
      {
        user_id: created.user_id,
        password_hash: '',
        business_user_id: created.business_user_id,
        business_id: created.business_id,
        role_key: 'owner',
        member_status: 'active',
        business_status: config.autoApprove ? 'active' : 'pending',
        business_name: input.businessName,
        first_name: input.firstName,
        last_name: input.lastName,
      },
      meta,
    );
    return { ...session, businessId: created.business_id, status: config.autoApprove ? 'active' : 'pending' };
  } catch (error) {
    rethrowPg(error);
  }
}

export async function login(email: string, password: string, businessId: string | undefined, meta: { ip: string | null; userAgent: string | null }) {
  const members = await pool
    .query<Membership>('SELECT * FROM app_private.auth_business_users($1)', [email])
    .then((result) => result.rows)
    .catch((error) => rethrowPg(error));
  const first = members[0];
  const valid = first ? await verifyPassword(password, first.password_hash) : false;
  if (!first || !valid) {
    await pool.query('SELECT app_private.record_audit($1,$2,$3,$4,$5,$6,$7::jsonb,$8)', [
      null,
      'anonymous',
      null,
      'auth.login_failed',
      'user',
      null,
      JSON.stringify({ email }),
      meta.ip,
    ]);
    throw new ApiError(401, 'invalid_credentials', 'The email or password is incorrect.');
  }
  const active = members.filter((member) => member.member_status === 'active' && member.business_status !== 'suspended');
  if (active.length === 0) throw new ApiError(403, 'account_inactive', 'This account is not active.');
  const chosen = businessId ? active.find((member) => member.business_id === businessId) : active.length === 1 ? active[0] : undefined;
  if (!chosen) {
    return {
      selectionRequired: true,
      selectionToken: signAccess({ sub: first.user_id, typ: 'business_user', role: 'owner', purpose: 'selection' }, '5m'),
      businesses: active.map((member) => ({ id: member.business_id, name: member.business_name, role: member.role_key, status: member.business_status })),
    };
  }
  const session = await tokensFor(chosen, meta);
  await withContext({ businessId: chosen.business_id, userId: chosen.user_id, actorRole: chosen.role_key }, async (client) => {
    await audit(client, {
      businessId: chosen.business_id,
      actorType: 'user',
      actorId: chosen.user_id,
      action: 'auth.login',
      entityType: 'user',
      entityId: chosen.user_id,
      ip: meta.ip,
    });
  });
  return { selectionRequired: false, ...session, businessId: chosen.business_id, role: chosen.role_key, name: `${chosen.first_name} ${chosen.last_name}` };
}

export async function refresh(refreshToken: string, meta: { ip: string | null; userAgent: string | null }) {
  const current = await one<{
    subject_type: 'business_user' | 'customer' | 'platform_admin';
    subject_id: string;
    business_id: string | null;
    business_user_id: string | null;
    customer_id: string | null;
    role_key: string;
  }>(pool, 'SELECT * FROM app_private.find_session($1)', [hashToken(refreshToken)]);
  if (!current) throw new ApiError(401, 'invalid_session', 'Sign in again.');
  await pool.query('SELECT app_private.revoke_session($1)', [hashToken(refreshToken)]);
  return issueSession({
    subjectType: current.subject_type,
    subjectId: current.subject_id,
    businessId: current.business_id,
    businessUserId: current.business_user_id,
    customerId: current.customer_id,
    role: current.role_key,
    meta,
  });
}

export async function selectBusiness(selectionToken: string, businessId: string, meta: { ip: string | null; userAgent: string | null }) {
  const { verifyAccess } = await import('../crypto.js');
  const claims = verifyAccess(selectionToken);
  if (claims.purpose !== 'selection') throw new ApiError(401, 'invalid_session', 'Choose the business again.');
  const members = await pool.query<Membership>('SELECT * FROM app_private.auth_business_users_by_id($1)', [claims.sub]).then((result) => result.rows);
  const chosen = members.find((member) => member.user_id === claims.sub && member.business_id === businessId && member.member_status === 'active');
  if (!chosen || chosen.business_status === 'suspended') throw new ApiError(403, 'forbidden', 'That business is not available for this account.');
  return { ...(await tokensFor(chosen, meta)), businessId: chosen.business_id, role: chosen.role_key };
}

export async function logout(refreshToken: string | undefined) {
  if (refreshToken) await pool.query('SELECT app_private.revoke_session($1)', [hashToken(refreshToken)]);
}

export async function adminLogin(email: string, password: string, meta: { ip: string | null; userAgent: string | null }) {
  const admin = await one<{ admin_id: string; password_hash: string; name: string }>(pool, 'SELECT * FROM app_private.auth_platform_admin($1)', [email]);
  if (!admin || !(await verifyPassword(password, admin.password_hash))) {
    throw new ApiError(401, 'invalid_credentials', 'The email or password is incorrect.');
  }
  return { ...(await issueSession({ subjectType: 'platform_admin', subjectId: admin.admin_id, businessId: null, businessUserId: null, customerId: null, role: 'platform_admin', meta })), name: admin.name };
}

export async function sendVerification(slug: string, phoneInput: string) {
  const business = await publicBusiness(slug);
  if (!business.phone_verification_required) return { required: false };
  if (config.smsProvider !== 'console') {
    throw new ApiError(503, 'sms_not_configured', 'Phone verification is required, and no SMS provider is configured.');
  }
  const phone = toE164(phoneInput, business.country);
  const code = verificationCode();
  try {
    await pool.query('SELECT app_private.create_phone_challenge($1,$2,$3)', [business.id, phone, hashCode(code)]);
  } catch (error) {
    rethrowPg(error);
  }
  logger.info({ businessId: business.id, phone }, 'Development SMS verification code issued');
  return { required: true, ...(config.env === 'development' ? { devCode: code } : {}) };
}

export async function publicBusiness(slug: string) {
  const business = await one<{
    id: string;
    name: string;
    slug: string;
    category: string;
    country: string;
    currency: string;
    accent_color: string;
    logo_url: string | null;
    status: string;
    phone_verification_required: boolean;
    program_type: string | null;
    stamps_required: number | null;
    reward_name: string | null;
    points_per_currency_unit: string | null;
  }>(pool, 'SELECT * FROM app_private.public_business($1)', [slug]);
  if (!business) throw new ApiError(404, 'business_not_found', 'That business could not be found.');
  return business;
}

export async function registerCustomer(input: {
  slug: string;
  firstName: string;
  lastName: string;
  phone: string;
  email?: string | undefined;
  birthday?: string | undefined;
  marketingOptIn: boolean;
  code?: string | undefined;
}, meta: { ip: string | null; userAgent: string | null }) {
  const business = await publicBusiness(input.slug);
  if (business.status !== 'active') throw new ApiError(403, 'business_unavailable', 'This loyalty program is not accepting registrations.');
  await withContext({ businessId: business.id, actorRole: 'system' }, async (client) => {
    await assertLimit(client, business.id, 'maxCustomers', `SELECT count(*)::int AS n FROM customer_business_memberships WHERE business_id = $1 AND deleted_at IS NULL`);
  });
  const phone = toE164(input.phone, business.country);
  if (input.birthday && input.birthday > new Date().toISOString().slice(0, 10)) {
    throw new ApiError(422, 'invalid_birthday', 'Birthday cannot be in the future.');
  }
  let created: {
    out_business_id: string;
    out_customer_id: string;
    out_membership_id: string;
    out_card_token: string;
    out_already_registered: boolean;
  } | null = null;
  try {
    created = await one(pool, `SELECT * FROM app_private.register_customer($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [
      input.slug,
      input.firstName,
      input.lastName,
      phone,
      input.email ?? null,
      input.birthday ?? null,
      input.marketingOptIn,
      business.phone_verification_required ? hashCode(input.code ?? '') : null,
      meta.ip,
      meta.userAgent,
    ]);
  } catch (error) {
    rethrowPg(error);
  }
  if (!created) throw new ApiError(500, 'registration_failed', 'The loyalty card could not be created.');
  if (!created.out_already_registered) {
    try {
      await withContext({ businessId: created.out_business_id, actorRole: 'system' }, async (client) => {
        await notifyOwners(client, created!.out_business_id, 'New loyalty member', `${input.firstName} joined the loyalty program.`);
        const facts = await customerFacts(client, created!.out_business_id, created!.out_customer_id);
        await enqueueTrigger(client, {
          businessId: created!.out_business_id,
          customerId: created!.out_customer_id,
          trigger: 'new_registration',
          dedupeSuffix: 'join',
          vars: facts.vars,
        });
      });
    } catch (error) {
      logger.warn({ err: error }, 'Welcome automation could not be queued');
    }
  }
  return {
    alreadyRegistered: created.out_already_registered,
    cardToken: created.out_card_token,
    cardUrl: `${config.publicAppUrl}/c/${created.out_card_token}`,
    businessId: created.out_business_id,
    customerId: created.out_customer_id,
  };
}

export async function exchangeCard(token: string, meta: { ip: string | null; userAgent: string | null }) {
  const card = await one<{ business_id: string; customer_id: string }>(pool, 'SELECT * FROM app_private.lookup_card($1)', [token]);
  if (!card) throw new ApiError(404, 'card_not_found', 'This loyalty card is not active.');
  const session = await issueSession({
    subjectType: 'customer',
    subjectId: card.customer_id,
    businessId: card.business_id,
    businessUserId: null,
    customerId: card.customer_id,
    role: 'customer',
    meta,
  });
  return session;
}

export async function updateOwnProfile(actor: CustomerActor, client: Db, input: { firstName?: string; lastName?: string; email?: string | null; birthday?: string | null; marketingOptIn?: boolean; locationOptIn?: boolean }) {
  const current = await one<{ marketing_opt_in: boolean }>(client, `SELECT marketing_opt_in FROM customer_business_memberships WHERE business_id = $1 AND customer_id = $2 AND deleted_at IS NULL`, [actor.businessId, actor.customerId]);
  if (!current) throw new ApiError(404, 'customer_not_found', 'The loyalty profile could not be found.');
  const assignments: string[] = [];
  const params: unknown[] = [actor.businessId, actor.customerId];
  const set = (column: string, value: unknown) => {
    params.push(value);
    assignments.push(`${column} = $${params.length}`);
  };
  if (input.firstName !== undefined) set('first_name', input.firstName);
  if (input.lastName !== undefined) set('last_name', input.lastName);
  if (input.email !== undefined) set('email', input.email);
  if (input.birthday !== undefined) set('birthday', input.birthday);
  if (input.marketingOptIn !== undefined) set('marketing_opt_in', input.marketingOptIn);
  if (input.locationOptIn !== undefined) set('location_opt_in', input.locationOptIn);
  if (assignments.length) {
    await client.query(
      `UPDATE customer_business_memberships SET ${assignments.join(', ')} WHERE business_id = $1 AND customer_id = $2 AND deleted_at IS NULL`,
      params,
    );
  }
  if (input.marketingOptIn != null && input.marketingOptIn !== current.marketing_opt_in) {
    for (const channel of ['marketing', 'email', 'whatsapp'] as const) {
      await client.query(
        `INSERT INTO consent_records (business_id, customer_id, channel, granted, source, ip) VALUES ($1,$2,$3,$4,'profile',$5)`,
        [actor.businessId, actor.customerId, channel, input.marketingOptIn, actor.ip],
      );
    }
  }
  if (input.locationOptIn != null) {
    await client.query(
      `INSERT INTO consent_records (business_id, customer_id, channel, granted, source, ip) VALUES ($1,$2,'location',$3,'profile',$4)`,
      [actor.businessId, actor.customerId, input.locationOptIn, actor.ip],
    );
  }
}

export async function unsubscribe(token: string) {
  const { verifyAccess } = await import('../crypto.js');
  let claims;
  try {
    claims = verifyAccess(token);
  } catch {
    throw new ApiError(400, 'invalid_unsubscribe', 'This unsubscribe link is invalid or expired.');
  }
  if (claims.purpose !== 'access' || claims.typ !== 'customer' || !claims.businessId || !claims.customerId) {
    throw new ApiError(400, 'invalid_unsubscribe', 'This unsubscribe link is invalid or expired.');
  }
  await withContext({ businessId: claims.businessId, customerId: claims.customerId, actorRole: 'customer' }, async (client) => {
    await client.query(`UPDATE customer_business_memberships SET marketing_opt_in = false WHERE business_id = $1 AND customer_id = $2`, [claims.businessId, claims.customerId]);
    for (const channel of ['marketing', 'email', 'whatsapp']) {
      await client.query(`INSERT INTO consent_records (business_id, customer_id, channel, granted, source) VALUES ($1,$2,$3,false,'unsubscribe')`, [claims.businessId, claims.customerId, channel]);
    }
  });
}

export function unsubscribeToken(customerId: string, businessId: string) {
  return signAccess({ sub: customerId, typ: 'customer', role: 'customer', purpose: 'access', businessId, customerId }, '180d');
}

export type { StaffActor };

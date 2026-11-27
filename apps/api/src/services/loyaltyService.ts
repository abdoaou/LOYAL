import type pg from 'pg';
import { one, rows } from '../db.js';
import { ApiError } from '../errors.js';
import { calculateEarn, multiplierBps, parseCardToken, pointsReadyToExpire, weekdayInZone, type LedgerPoint } from '../loyaltyMath.js';
import { audit, notifyOwners, requireActiveBusiness, type StaffActor } from './common.js';
import { enqueueTrigger } from './growthService.js';
import { customerFacts } from './common.js';

type LockedCard = {
  id: string;
  customer_id: string;
  membership_id: string;
  program_id: string;
  points_balance: number;
  stamps_balance: number;
  type: 'stamps' | 'points';
  stamps_required: number | null;
  stamps_per_purchase: number;
  min_purchase_cents: number;
  points_per_currency_unit: string | null;
  points_expiry_days: number | null;
  weekday_multiplier_bps: unknown;
  reward_name: string | null;
  program_status: string;
  first_name: string;
  membership_status: string;
};

async function lockCard(client: pg.PoolClient, businessId: string, token: string) {
  const card = await one<LockedCard>(
    client,
    `SELECT c.id, c.customer_id, c.membership_id, c.program_id, lb.points_balance, lb.stamps_balance,
            p.type, p.stamps_required, p.stamps_per_purchase, p.min_purchase_cents, p.points_per_currency_unit,
            p.points_expiry_days, p.weekday_multiplier_bps, p.reward_name, p.status AS program_status,
            m.first_name, m.status AS membership_status
     FROM loyalty_cards c
     JOIN loyalty_balances lb ON lb.card_id = c.id
     JOIN loyalty_programs p ON p.id = c.program_id
     JOIN customer_business_memberships m ON m.id = c.membership_id AND m.deleted_at IS NULL
     WHERE c.public_token = $1 AND c.business_id = $2 AND c.status = 'active'
     FOR UPDATE OF lb`,
    [token, businessId],
  );
  if (!card || card.membership_status !== 'active') {
    throw new ApiError(404, 'card_not_found', 'No active loyalty card in this business matches that code.');
  }
  if (card.program_status !== 'active') {
    throw new ApiError(409, 'program_not_active', 'This card belongs to a program that is no longer active.');
  }
  return card;
}

async function expireCard(client: pg.PoolClient, actor: StaffActor, card: LockedCard) {
  const entries = await rows<LedgerPoint & { entry_type: LedgerPoint['entryType']; points_delta: number; created_at: Date; expires_at: Date | null }>(
    client,
    `SELECT id, entry_type, points_delta, created_at, expires_at FROM loyalty_ledger WHERE card_id = $1 ORDER BY created_at, id`,
    [card.id],
  );
  const ready = pointsReadyToExpire(
    entries.map((entry) => ({
      id: entry.id,
      entryType: entry.entry_type,
      pointsDelta: entry.points_delta,
      createdAt: new Date(entry.created_at).toISOString(),
      expiresAt: entry.expires_at ? new Date(entry.expires_at).toISOString() : null,
    })),
    new Date(),
  );
  if (ready <= 0) return card;
  const nextPoints = card.points_balance - ready;
  if (nextPoints < 0) throw new ApiError(409, 'balance_would_be_negative', 'Expiration would make the points balance negative.');
  await client.query(
    `INSERT INTO loyalty_ledger (
       business_id, card_id, customer_id, entry_type, points_delta, stamps_delta,
       points_balance_after, stamps_balance_after, reason, created_by
     ) VALUES ($1,$2,$3,'expire',$4,0,$5,$6,'Points expired under the program rule',$7)`,
    [actor.businessId, card.id, card.customer_id, -ready, nextPoints, card.stamps_balance, actor.userId],
  );
  await client.query(`UPDATE loyalty_balances SET points_balance = $2 WHERE card_id = $1`, [card.id, nextPoints]);
  card.points_balance = nextPoints;
  return card;
}

async function writeLedger(
  client: pg.PoolClient,
  input: {
    businessId: string;
    card: LockedCard;
    transactionId: string | null;
    redemptionId: string | null;
    entryType: 'earn' | 'redeem' | 'reverse' | 'adjust' | 'bonus';
    pointsDelta: number;
    stampsDelta: number;
    expiresAt: string | null;
    reason: string;
    actorId: string;
    metadata?: Record<string, unknown>;
  },
) {
  const points = input.card.points_balance + input.pointsDelta;
  const stamps = input.card.stamps_balance + input.stampsDelta;
  if (points < 0 || stamps < 0) {
    throw new ApiError(409, 'insufficient_balance', 'The loyalty balance is too low for this action.');
  }
  await client.query(
    `INSERT INTO loyalty_ledger (
       business_id, card_id, customer_id, transaction_id, redemption_id, entry_type,
       points_delta, stamps_delta, points_balance_after, stamps_balance_after, expires_at, reason, metadata, created_by
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14)`,
    [
      input.businessId,
      input.card.id,
      input.card.customer_id,
      input.transactionId,
      input.redemptionId,
      input.entryType,
      input.pointsDelta,
      input.stampsDelta,
      points,
      stamps,
      input.expiresAt,
      input.reason,
      JSON.stringify(input.metadata ?? {}),
      input.actorId,
    ],
  );
  await client.query(`UPDATE loyalty_balances SET points_balance = $2, stamps_balance = $3 WHERE card_id = $1`, [input.card.id, points, stamps]);
  input.card.points_balance = points;
  input.card.stamps_balance = stamps;
}

export async function recordPurchase(
  client: pg.PoolClient,
  actor: StaffActor,
  input: {
    cardToken: string;
    amountCents: number;
    idempotencyKey: string;
    source: 'qr' | 'manual';
    note?: string | undefined;
    locationId?: string | undefined;
    acknowledgeRapidRepeat?: boolean | undefined;
    items?: Array<{ productId?: string | undefined; name: string; quantity: number; unitPriceCents: number; lineTotalCents: number }> | undefined;
  },
) {
  const business = await requireActiveBusiness(client, actor.businessId);
  const card = await lockCard(client, actor.businessId, parseCardToken(input.cardToken));
  if (!input.acknowledgeRapidRepeat) {
    const recent = await one<{ id: string }>(
      client,
      `SELECT id FROM transactions
       WHERE card_id = $1 AND type = 'purchase' AND status = 'completed' AND amount_cents = $2
         AND created_at > now() - interval '20 seconds'
       LIMIT 1`,
      [card.id, input.amountCents],
    );
    if (recent) {
      throw new ApiError(409, 'possible_duplicate', 'A purchase for this amount was just recorded for this card.', { transactionId: recent.id });
    }
  }
  const duplicate = await one<{ id: string }>(client, `SELECT id FROM transactions WHERE business_id = $1 AND idempotency_key = $2`, [actor.businessId, input.idempotencyKey]);
  if (duplicate) return purchaseResult(client, duplicate.id, true);

  if (input.locationId) {
    const location = await one(client, `SELECT id FROM business_locations WHERE id = $1 AND business_id = $2 AND deleted_at IS NULL`, [input.locationId, actor.businessId]);
    if (!location) throw new ApiError(422, 'invalid_location', 'That location is not part of this business.');
  }
  if (input.items?.length) {
    const sum = input.items.reduce((total, item) => total + item.lineTotalCents, 0);
    if (sum !== input.amountCents) throw new ApiError(422, 'amount_mismatch', 'The purchase amount does not match the items.');
    for (const item of input.items) {
      if (item.quantity * item.unitPriceCents !== item.lineTotalCents) {
        throw new ApiError(422, 'amount_mismatch', 'An item total does not match its price and quantity.');
      }
      if (item.productId) {
        const product = await one(client, `SELECT id FROM products WHERE id = $1 AND business_id = $2 AND deleted_at IS NULL`, [item.productId, actor.businessId]);
        if (!product) throw new ApiError(422, 'invalid_product', 'One of the products is not in this business.');
      }
    }
  }

  await expireCard(client, actor, card);
  const beforeStamps = card.stamps_balance;
  const bps = card.type === 'points' ? multiplierBps(card.weekday_multiplier_bps, weekdayInZone(new Date(), business.timezone)) : 100;
  const earn = calculateEarn(
    {
      type: card.type,
      stampsPerPurchase: card.stamps_per_purchase,
      minPurchaseCents: card.min_purchase_cents,
      pointsPerCurrencyUnit: Number(card.points_per_currency_unit ?? 0),
      multiplierBps: bps,
    },
    input.amountCents,
  );
  const inserted = await one<{ id: string }>(
    client,
    `INSERT INTO transactions (
       business_id, location_id, customer_id, membership_id, card_id, employee_user_id, program_id,
       type, amount_cents, currency, idempotency_key, source, note
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,'purchase',$8,$9,$10,$11,$12)
     ON CONFLICT (business_id, idempotency_key) DO NOTHING
     RETURNING id`,
    [actor.businessId, input.locationId ?? null, card.customer_id, card.membership_id, card.id, actor.userId, card.program_id, input.amountCents, business.currency, input.idempotencyKey, input.source, input.note ?? null],
  );
  if (!inserted) {
    const raced = await one<{ id: string }>(client, `SELECT id FROM transactions WHERE business_id = $1 AND idempotency_key = $2`, [actor.businessId, input.idempotencyKey]);
    if (!raced) throw new ApiError(409, 'conflict', 'The purchase could not be saved.');
    return purchaseResult(client, raced.id, true);
  }
  if (earn.points || earn.stamps) {
    const expires = earn.points > 0 && card.points_expiry_days ? new Date(Date.now() + card.points_expiry_days * 86_400_000).toISOString() : null;
    await writeLedger(client, {
      businessId: actor.businessId,
      card,
      transactionId: inserted.id,
      redemptionId: null,
      entryType: 'earn',
      pointsDelta: earn.points,
      stampsDelta: earn.stamps,
      expiresAt: expires,
      reason: 'Purchase recorded',
      actorId: actor.userId,
      metadata: { amountCents: input.amountCents, multiplierBps: bps },
    });
  }
  for (const item of input.items ?? []) {
    await client.query(
      `INSERT INTO transaction_items (business_id, transaction_id, product_id, name, quantity, unit_price_cents, line_total_cents)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [actor.businessId, inserted.id, item.productId ?? null, item.name, item.quantity, item.unitPriceCents, item.lineTotalCents],
    );
  }
  await client.query(
    `INSERT INTO customer_visits (business_id, customer_id, location_id, transaction_id, source) VALUES ($1,$2,$3,$4,'purchase')`,
    [actor.businessId, card.customer_id, input.locationId ?? null, inserted.id],
  );
  await client.query(`UPDATE customer_business_memberships SET last_visit_at = now() WHERE id = $1`, [card.membership_id]);
  const rewardUnlocked = card.type === 'stamps' && card.stamps_required != null && beforeStamps < card.stamps_required && card.stamps_balance >= card.stamps_required;
  await audit(client, { businessId: actor.businessId, actorType: 'user', actorId: actor.userId, action: 'purchase.recorded', entityType: 'transaction', entityId: inserted.id, ip: actor.ip, metadata: { amountCents: input.amountCents, points: earn.points, stamps: earn.stamps } });
  await client.query(`INSERT INTO notifications (business_id, user_id, title, body) VALUES ($1,$2,$3,$4)`, [
    actor.businessId,
    actor.userId,
    'Purchase recorded',
    `${card.first_name}: ${earn.stamps} stamps, ${earn.points} points.`,
  ]);
  if (rewardUnlocked) {
    const facts = await customerFacts(client, actor.businessId, card.customer_id);
    await enqueueTrigger(client, { businessId: actor.businessId, customerId: card.customer_id, trigger: 'reward_unlocked', dedupeSuffix: inserted.id, vars: facts.vars });
    await notifyOwners(client, actor.businessId, 'Reward unlocked', `${card.first_name} can redeem ${card.reward_name ?? 'a reward'}.`);
  }
  return { transactionId: inserted.id, duplicate: false, pointsDelta: earn.points, stampsDelta: earn.stamps, pointsBalance: card.points_balance, stampsBalance: card.stamps_balance, rewardUnlocked };
}

async function purchaseResult(client: pg.PoolClient, transactionId: string, duplicate: boolean) {
  const row = await one<{ id: string; points_delta: number | null; stamps_delta: number | null; points_balance: number; stamps_balance: number }>(
    client,
    `SELECT t.id, l.points_delta, l.stamps_delta, lb.points_balance, lb.stamps_balance
     FROM transactions t
     JOIN loyalty_balances lb ON lb.card_id = t.card_id
     LEFT JOIN loyalty_ledger l ON l.transaction_id = t.id AND l.entry_type = 'earn'
     WHERE t.id = $1`,
    [transactionId],
  );
  if (!row) throw new ApiError(404, 'transaction_not_found', 'The original purchase could not be loaded.');
  return {
    transactionId: row.id,
    duplicate,
    pointsDelta: row.points_delta ?? 0,
    stampsDelta: row.stamps_delta ?? 0,
    pointsBalance: row.points_balance,
    stampsBalance: row.stamps_balance,
    rewardUnlocked: false,
  };
}

export async function redeemReward(client: pg.PoolClient, actor: StaffActor, input: { cardToken: string; rewardId: string; idempotencyKey: string }) {
  await requireActiveBusiness(client, actor.businessId);
  const card = await lockCard(client, actor.businessId, parseCardToken(input.cardToken));
  const existing = await one<{ id: string }>(client, `SELECT id FROM reward_redemptions WHERE business_id = $1 AND idempotency_key = $2`, [actor.businessId, input.idempotencyKey]);
  if (existing) return { redemptionId: existing.id, duplicate: true, pointsBalance: card.points_balance, stampsBalance: card.stamps_balance };
  await expireCard(client, actor, card);
  const reward = await one<{ id: string; name: string; cost_points: number | null; cost_stamps: number | null }>(
    client,
    `SELECT id, name, cost_points, cost_stamps FROM rewards WHERE id = $1 AND business_id = $2 AND active = true`,
    [input.rewardId, actor.businessId],
  );
  if (!reward) throw new ApiError(404, 'reward_not_found', 'That reward is not available.');
  const points = reward.cost_points ?? 0;
  const stamps = reward.cost_stamps ?? 0;
  if (card.points_balance < points || card.stamps_balance < stamps) {
    throw new ApiError(409, 'insufficient_balance', 'The customer has not reached this reward yet.');
  }
  const transaction = await one<{ id: string }>(
    client,
    `INSERT INTO transactions (
       business_id, customer_id, membership_id, card_id, employee_user_id, program_id,
       type, amount_cents, currency, idempotency_key, source
     )
     SELECT $1, $2, $3, $4, $5, $6, 'redemption', 0, currency, $7, 'manual' FROM businesses WHERE id = $1
     RETURNING id`,
    [actor.businessId, card.customer_id, card.membership_id, card.id, actor.userId, card.program_id, input.idempotencyKey],
  );
  if (!transaction) throw new ApiError(500, 'redemption_failed', 'The redemption could not be saved.');
  const redemption = await one<{ id: string }>(
    client,
    `INSERT INTO reward_redemptions (business_id, reward_id, customer_id, card_id, employee_user_id, transaction_id, points_spent, stamps_spent, idempotency_key)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [actor.businessId, reward.id, card.customer_id, card.id, actor.userId, transaction.id, points, stamps, input.idempotencyKey],
  );
  await writeLedger(client, {
    businessId: actor.businessId,
    card,
    transactionId: transaction.id,
    redemptionId: redemption?.id ?? null,
    entryType: 'redeem',
    pointsDelta: -points,
    stampsDelta: -stamps,
    expiresAt: null,
    reason: `Redeemed ${reward.name}`,
    actorId: actor.userId,
  });
  await audit(client, { businessId: actor.businessId, actorType: 'user', actorId: actor.userId, action: 'reward.redeemed', entityType: 'reward_redemption', entityId: redemption?.id ?? null, ip: actor.ip, metadata: { reward: reward.name } });
  return { redemptionId: redemption?.id, duplicate: false, pointsBalance: card.points_balance, stampsBalance: card.stamps_balance };
}

export async function reversePurchase(client: pg.PoolClient, actor: StaffActor, transactionId: string, idempotencyKey: string) {
  await requireActiveBusiness(client, actor.businessId);
  const original = await one<{ id: string; card_id: string; customer_id: string; membership_id: string; program_id: string; status: string; type: string; public_token: string }>(
    client,
    `SELECT t.id, t.card_id, t.customer_id, t.membership_id, t.program_id, t.status, t.type, c.public_token
     FROM transactions t JOIN loyalty_cards c ON c.id = t.card_id
     WHERE t.id = $1 AND t.business_id = $2 FOR UPDATE OF t`,
    [transactionId, actor.businessId],
  );
  if (!original || original.type !== 'purchase') throw new ApiError(404, 'transaction_not_found', 'That purchase could not be found.');
  if (original.status === 'reversed') throw new ApiError(409, 'already_reversed', 'This purchase was already reversed.');
  const card = await lockCard(client, actor.businessId, original.public_token);
  const deltas = await one<{ points: number; stamps: number }>(
    client,
    `SELECT coalesce(sum(points_delta), 0)::int AS points, coalesce(sum(stamps_delta), 0)::int AS stamps
     FROM loyalty_ledger WHERE transaction_id = $1 AND entry_type = 'earn'`,
    [original.id],
  );
  const points = deltas?.points ?? 0;
  const stamps = deltas?.stamps ?? 0;
  if (card.points_balance - points < 0 || card.stamps_balance - stamps < 0) {
    throw new ApiError(409, 'balance_would_be_negative', 'This purchase cannot be reversed because the earned loyalty was already used.');
  }
  const reversal = await one<{ id: string }>(
    client,
    `INSERT INTO transactions (
       business_id, customer_id, membership_id, card_id, employee_user_id, program_id, type, amount_cents, currency,
       idempotency_key, source, reversal_of_id
     )
     SELECT business_id, customer_id, membership_id, card_id, $3, program_id, 'reversal', amount_cents, currency, $4, 'manual', id
     FROM transactions WHERE id = $1 AND business_id = $2
     RETURNING id`,
    [original.id, actor.businessId, actor.userId, idempotencyKey],
  );
  if (!reversal) throw new ApiError(409, 'conflict', 'The reversal could not be saved.');
  if (points || stamps) {
    await writeLedger(client, {
      businessId: actor.businessId,
      card,
      transactionId: reversal.id,
      redemptionId: null,
      entryType: 'reverse',
      pointsDelta: -points,
      stampsDelta: -stamps,
      expiresAt: null,
      reason: 'Purchase reversed',
      actorId: actor.userId,
    });
  }
  await client.query(`UPDATE transactions SET status = 'reversed', reversed_at = now() WHERE id = $1`, [original.id]);
  await client.query(
    `UPDATE customer_business_memberships SET last_visit_at = (
       SELECT max(created_at) FROM transactions
       WHERE membership_id = $1 AND type = 'purchase' AND status = 'completed'
     ) WHERE id = $1`,
    [original.membership_id],
  );
  await audit(client, { businessId: actor.businessId, actorType: 'user', actorId: actor.userId, action: 'purchase.reversed', entityType: 'transaction', entityId: original.id, ip: actor.ip });
  return { reversalId: reversal.id, pointsBalance: card.points_balance, stampsBalance: card.stamps_balance };
}

export async function adjustBalance(client: pg.PoolClient, actor: StaffActor, input: { cardToken: string; pointsDelta: number; stampsDelta: number; reason: string; idempotencyKey: string }) {
  if (actor.role !== 'owner') throw new ApiError(403, 'forbidden', 'Only an owner can adjust a loyalty balance.');
  await requireActiveBusiness(client, actor.businessId);
  const card = await lockCard(client, actor.businessId, parseCardToken(input.cardToken));
  const existing = await one<{ id: string }>(client, `SELECT id FROM transactions WHERE business_id = $1 AND idempotency_key = $2`, [actor.businessId, input.idempotencyKey]);
  if (existing) return { transactionId: existing.id, duplicate: true, pointsBalance: card.points_balance, stampsBalance: card.stamps_balance };
  const transaction = await one<{ id: string }>(
    client,
    `INSERT INTO transactions (
       business_id, customer_id, membership_id, card_id, employee_user_id, program_id, type, amount_cents, currency, idempotency_key, source, note
     ) SELECT $1,$2,$3,$4,$5,$6,'adjustment',0,currency,$7,'manual',$8 FROM businesses WHERE id = $1 RETURNING id`,
    [actor.businessId, card.customer_id, card.membership_id, card.id, actor.userId, card.program_id, input.idempotencyKey, input.reason],
  );
  if (!transaction) throw new ApiError(500, 'adjustment_failed', 'The adjustment could not be saved.');
  await writeLedger(client, {
    businessId: actor.businessId,
    card,
    transactionId: transaction.id,
    redemptionId: null,
    entryType: 'adjust',
    pointsDelta: input.pointsDelta,
    stampsDelta: input.stampsDelta,
    expiresAt: null,
    reason: input.reason,
    actorId: actor.userId,
  });
  await audit(client, { businessId: actor.businessId, actorType: 'user', actorId: actor.userId, action: 'balance.adjusted', entityType: 'transaction', entityId: transaction.id, ip: actor.ip, metadata: { pointsDelta: input.pointsDelta, stampsDelta: input.stampsDelta } });
  return { transactionId: transaction.id, duplicate: false, pointsBalance: card.points_balance, stampsBalance: card.stamps_balance };
}

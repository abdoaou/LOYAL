import { one, rows, type Db } from '../db.js';
import { assignSegment, churnHeuristic, quintileScores, recencyScore, type SegmentKey } from '../intelligence.js';
import { customerFacts } from './common.js';
import { enqueueTrigger } from './growthService.js';

function daysBetween(later: Date, earlier: Date) {
  return Math.floor((later.getTime() - earlier.getTime()) / 86_400_000);
}

export async function recomputeIntelligence(client: Db, businessId: string) {
  const memberships = await rows<{ customer_id: string; joined_at: Date; segment_key: SegmentKey | null }>(
    client,
    `SELECT m.customer_id, m.joined_at, s.segment_key
     FROM customer_business_memberships m
     LEFT JOIN customer_segments s ON s.business_id = m.business_id AND s.customer_id = m.customer_id
     WHERE m.business_id = $1 AND m.deleted_at IS NULL`,
    [businessId],
  );
  const purchases = await rows<{ customer_id: string; created_at: Date; amount_cents: number }>(
    client,
    `SELECT customer_id, created_at, amount_cents
     FROM transactions
     WHERE business_id = $1 AND type = 'purchase' AND status = 'completed'
     ORDER BY customer_id, created_at`,
    [businessId],
  );
  const byCustomer = new Map<string, Array<{ created_at: Date; amount_cents: number }>>();
  for (const purchase of purchases) {
    const list = byCustomer.get(purchase.customer_id) ?? [];
    list.push(purchase);
    byCustomer.set(purchase.customer_id, list);
  }
  const now = new Date();
  const drafts = memberships.map((member) => {
    const visits = byCustomer.get(member.customer_id) ?? [];
    const frequency = visits.length;
    const monetary = visits.reduce((sum, visit) => sum + visit.amount_cents, 0);
    const last = visits.at(-1)?.created_at ?? null;
    const recency = last ? daysBetween(now, new Date(last)) : null;
    const tenure = Math.max(daysBetween(now, new Date(member.joined_at)), 0);
    const intervals: number[] = [];
    for (let index = 1; index < visits.length; index += 1) {
      const previous = visits[index - 1];
      const current = visits[index];
      if (previous && current) intervals.push(daysBetween(new Date(current.created_at), new Date(previous.created_at)));
    }
    intervals.sort((a, b) => a - b);
    const median = intervals.length ? intervals[Math.floor(intervals.length / 2)] ?? null : null;
    return { member, frequency, monetary, recency, tenure, median };
  });
  const purchasers = drafts.filter((draft) => draft.frequency > 0);
  const method = purchasers.length >= 5 ? 'quintile' : 'threshold';
  const fScores = quintileScores(purchasers.map((draft) => draft.frequency));
  const mScores = quintileScores(purchasers.map((draft) => draft.monetary));
  const fByCustomer = new Map(purchasers.map((draft, index) => [draft.member.customer_id, fScores[index] ?? 3]));
  const mByCustomer = new Map(purchasers.map((draft, index) => [draft.member.customer_id, mScores[index] ?? 3]));

  for (const draft of drafts) {
    const scored = {
      tenureDays: draft.tenure,
      recencyDays: draft.recency,
      frequency: draft.frequency,
      monetaryCents: draft.monetary,
      rScore: recencyScore(draft.recency),
      fScore: fByCustomer.get(draft.member.customer_id) ?? 1,
      mScore: mByCustomer.get(draft.member.customer_id) ?? 1,
      method: method as 'threshold' | 'quintile',
    };
    const segment = assignSegment(scored);
    await client.query(
      `INSERT INTO customer_segments (
         business_id, customer_id, segment_key, recency_days, frequency, monetary_cents, r_score, f_score, m_score, method, reasons, computed_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,now())
       ON CONFLICT (business_id, customer_id) DO UPDATE SET
         segment_key = excluded.segment_key, recency_days = excluded.recency_days, frequency = excluded.frequency,
         monetary_cents = excluded.monetary_cents, r_score = excluded.r_score, f_score = excluded.f_score, m_score = excluded.m_score,
         method = excluded.method, reasons = excluded.reasons, computed_at = now()`,
      [businessId, draft.member.customer_id, segment.segment, draft.recency, draft.frequency, draft.monetary, scored.rScore, scored.fScore, scored.mScore, method, JSON.stringify(segment.reasons)],
    );
    const churn = churnHeuristic({
      recencyDays: draft.recency,
      tenureDays: draft.tenure,
      frequency: draft.frequency,
      monetaryCents: draft.monetary,
      medianIntervalDays: draft.median,
    });
    await client.query(
      `INSERT INTO customer_predictions (
         business_id, customer_id, model_key, model_version, churn_probability, risk_category, is_heuristic, factors, recommended_action, computed_at
       ) VALUES ($1,$2,'churn','heuristic-v1',$3,$4,true,$5::jsonb,$6,now())
       ON CONFLICT (business_id, customer_id, model_key) DO UPDATE SET
         churn_probability = excluded.churn_probability, risk_category = excluded.risk_category, is_heuristic = true,
         factors = excluded.factors, recommended_action = excluded.recommended_action, model_version = excluded.model_version, computed_at = now()`,
      [businessId, draft.member.customer_id, churn.probability, churn.risk, JSON.stringify(churn.factors), churn.recommendedAction],
    );
    if (segment.segment === 'vip' && draft.member.segment_key !== 'vip') {
      const facts = await customerFacts(client, businessId, draft.member.customer_id);
      await enqueueTrigger(client, { businessId, customerId: draft.member.customer_id, trigger: 'vip', dedupeSuffix: 'entered', vars: facts.vars });
    }
  }
  await client.query(
    `INSERT INTO model_runs (business_id, model_key, sample_size, is_heuristic, notes)
     VALUES ($1, 'churn', $2, true, 'Heuristic estimate from recency, frequency, spend, and visit interval. No holdout accuracy is claimed.')`,
    [businessId, drafts.length],
  );
  return { customers: drafts.length, method };
}

export async function overview(client: Db, businessId: string, timeZone: string) {
  const counts = await one<{
    total_customers: number;
    new_customers: number;
    active_customers: number;
    inactive_customers: number;
    purchasers: number;
    returning_customers: number;
    total_visits: number;
    total_transactions: number;
    rewards_redeemed: number;
    average_purchase_cents: number | null;
  }>(
    client,
    `WITH members AS (
       SELECT customer_id, joined_at FROM customer_business_memberships
       WHERE business_id = $1 AND deleted_at IS NULL
     ), purchases AS (
       SELECT customer_id, count(*)::int AS visits, max(created_at) AS last_at, sum(amount_cents)::int AS spend
       FROM transactions
       WHERE business_id = $1 AND type = 'purchase' AND status = 'completed'
       GROUP BY customer_id
     )
     SELECT
       (SELECT count(*)::int FROM members) AS total_customers,
       (SELECT count(*)::int FROM members WHERE joined_at >= now() - interval '30 days') AS new_customers,
       (SELECT count(*)::int FROM purchases WHERE last_at >= now() - interval '30 days') AS active_customers,
       (SELECT count(*)::int FROM members m LEFT JOIN purchases p ON p.customer_id = m.customer_id
         WHERE m.joined_at < now() - interval '30 days' AND (p.last_at IS NULL OR p.last_at < now() - interval '30 days')) AS inactive_customers,
       (SELECT count(*)::int FROM purchases) AS purchasers,
       (SELECT count(*)::int FROM purchases WHERE visits >= 2) AS returning_customers,
       (SELECT coalesce(sum(visits), 0)::int FROM purchases) AS total_visits,
       (SELECT count(*)::int FROM transactions WHERE business_id = $1 AND status = 'completed') AS total_transactions,
       (SELECT count(*)::int FROM reward_redemptions WHERE business_id = $1 AND status = 'completed') AS rewards_redeemed,
       (SELECT avg(amount_cents)::int FROM transactions WHERE business_id = $1 AND type = 'purchase' AND status = 'completed') AS average_purchase_cents`,
    [businessId],
  );
  const daily = await rows<{ day: string; visits: number; revenue_cents: number }>(
    client,
    `SELECT to_char(created_at AT TIME ZONE $2, 'YYYY-MM-DD') AS day, count(*)::int AS visits, coalesce(sum(amount_cents), 0)::int AS revenue_cents
     FROM transactions
     WHERE business_id = $1 AND type = 'purchase' AND status = 'completed' AND created_at >= now() - interval '30 days'
     GROUP BY 1 ORDER BY 1`,
    [businessId, timeZone],
  );
  const redemptions = await rows<{ day: string; redeemed: number }>(
    client,
    `SELECT to_char(created_at AT TIME ZONE $2, 'YYYY-MM-DD') AS day, count(*)::int AS redeemed
     FROM reward_redemptions
     WHERE business_id = $1 AND status = 'completed' AND created_at >= now() - interval '30 days'
     GROUP BY 1 ORDER BY 1`,
    [businessId, timeZone],
  );
  const hourly = await rows<{ hour: number; visits: number }>(
    client,
    `SELECT extract(hour FROM created_at AT TIME ZONE $2)::int AS hour, count(*)::int AS visits
     FROM transactions
     WHERE business_id = $1 AND type = 'purchase' AND status = 'completed' AND created_at >= now() - interval '30 days'
     GROUP BY 1 ORDER BY 1`,
    [businessId, timeZone],
  );
  const growth = await rows<{ month: string; customers: number }>(
    client,
    `SELECT to_char(joined_at AT TIME ZONE $2, 'YYYY-MM') AS month, count(*)::int AS customers
     FROM customer_business_memberships
     WHERE business_id = $1 AND deleted_at IS NULL AND joined_at >= now() - interval '12 months'
     GROUP BY 1 ORDER BY 1`,
    [businessId, timeZone],
  );
  const purchasers = counts?.purchasers ?? 0;
  return {
    definitions: {
      activeCustomers: 'Completed a purchase in the last 30 days.',
      inactiveCustomers: 'Joined more than 30 days ago and has no completed purchase in the last 30 days.',
      retentionRate: 'Customers with at least two completed purchases divided by customers with at least one. Null when nobody has purchased.',
    },
    totalCustomers: counts?.total_customers ?? 0,
    newCustomers: counts?.new_customers ?? 0,
    activeCustomers: counts?.active_customers ?? 0,
    inactiveCustomers: counts?.inactive_customers ?? 0,
    totalVisits: counts?.total_visits ?? 0,
    totalTransactions: counts?.total_transactions ?? 0,
    rewardsRedeemed: counts?.rewards_redeemed ?? 0,
    averagePurchaseValueCents: counts?.average_purchase_cents ?? null,
    retentionRate: purchasers === 0 ? null : (counts?.returning_customers ?? 0) / purchasers,
    returningCustomerPercentage: purchasers === 0 ? null : (counts?.returning_customers ?? 0) / purchasers,
    daily,
    redemptions,
    visitsByHour: hourly,
    monthlyGrowth: growth,
  };
}

export async function behavior(client: Db, businessId: string, timeZone: string) {
  const weekdays = await rows<{ dow: number; visits: number }>(
    client,
    `SELECT extract(dow FROM created_at AT TIME ZONE $2)::int AS dow, count(*)::int AS visits
     FROM transactions
     WHERE business_id = $1 AND type = 'purchase' AND status = 'completed'
     GROUP BY 1 ORDER BY 1`,
    [businessId, timeZone],
  );
  const interval = await one<{ median_days: string | null }>(
    client,
    `SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY gap) AS median_days
     FROM (
       SELECT extract(epoch FROM (created_at - lag(created_at) OVER (PARTITION BY customer_id ORDER BY created_at))) / 86400 AS gap
       FROM transactions
       WHERE business_id = $1 AND type = 'purchase' AND status = 'completed'
     ) gaps WHERE gap IS NOT NULL`,
    [businessId],
  );
  const products = await rows<{ name: string; quantity: number; revenue_cents: number }>(
    client,
    `SELECT name, coalesce(sum(quantity), 0)::int AS quantity, coalesce(sum(line_total_cents), 0)::int AS revenue_cents
     FROM transaction_items WHERE business_id = $1 GROUP BY name ORDER BY quantity DESC LIMIT 5`,
    [businessId],
  );
  const rewards = await rows<{ name: string; redemptions: number }>(
    client,
    `SELECT r.name, count(*)::int AS redemptions
     FROM reward_redemptions rr JOIN rewards r ON r.id = rr.reward_id
     WHERE rr.business_id = $1 AND rr.status = 'completed'
     GROUP BY r.name ORDER BY redemptions DESC LIMIT 5`,
    [businessId],
  );
  const periods = await one<{ recent: number; previous: number }>(
    client,
    `SELECT
       count(*) FILTER (WHERE created_at >= now() - interval '30 days')::int AS recent,
       count(*) FILTER (WHERE created_at < now() - interval '30 days' AND created_at >= now() - interval '60 days')::int AS previous
     FROM transactions
     WHERE business_id = $1 AND type = 'purchase' AND status = 'completed'`,
    [businessId],
  );
  return {
    weekdays,
    medianVisitIntervalDays: interval?.median_days == null ? null : Number(interval.median_days),
    products,
    rewards,
    activity: {
      last30Days: periods?.recent ?? 0,
      prior30Days: periods?.previous ?? 0,
      comparable: (periods?.previous ?? 0) > 0,
    },
  };
}

export async function recommendations(client: Db, businessId: string, timeZone: string) {
  const segments = await rows<{ segment_key: string; n: number }>(
    client,
    `SELECT segment_key, count(*)::int AS n FROM customer_segments WHERE business_id = $1 GROUP BY segment_key`,
    [businessId],
  );
  const close = await one<{ n: number }>(
    client,
    `SELECT count(*)::int AS n
     FROM loyalty_cards c
     JOIN loyalty_balances b ON b.card_id = c.id
     JOIN loyalty_programs p ON p.id = c.program_id AND p.status = 'active' AND p.type = 'stamps'
     WHERE c.business_id = $1 AND c.status = 'active' AND p.stamps_required - b.stamps_balance BETWEEN 1 AND 2`,
    [businessId],
  );
  const report = await behavior(client, businessId, timeZone);
  const items: Array<{ id: string; title: string; reason: string; evidence: Record<string, number> }> = [];
  const atRisk = segments.find((segment) => segment.segment_key === 'at_risk')?.n ?? 0;
  if (atRisk > 0) {
    items.push({
      id: 'retain-at-risk',
      title: 'Review a win-back campaign',
      reason: 'These customers purchased before and have been away long enough to be marked at risk. Sending still requires an approved campaign and their opt-in.',
      evidence: { atRiskCustomers: atRisk },
    });
  }
  if ((close?.n ?? 0) > 0) {
    items.push({
      id: 'stamp-progress',
      title: 'Remind customers who are close to a reward',
      reason: 'They are one or two stamps from the published reward. The message should use their real balance.',
      evidence: { customersWithinTwoStamps: close?.n ?? 0 },
    });
  }
  const busiest = Math.max(0, ...report.weekdays.map((day) => day.visits));
  const quiet = report.weekdays.find((day) => busiest > 0 && day.visits * 2 < busiest);
  if (quiet) {
    items.push({
      id: 'quiet-day',
      title: 'Look at the quietest visit day',
      reason: 'One weekday has fewer than half the visits of the busiest weekday. This is a description of recorded visits, not a forecast.',
      evidence: { quietWeekday: quiet.dow, quietVisits: quiet.visits, busiestVisits: busiest },
    });
  }
  return { items, generatedFrom: 'recorded activity and the current segment snapshot' };
}

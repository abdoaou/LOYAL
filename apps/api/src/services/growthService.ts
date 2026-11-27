import { config } from '../config.js';
import { one, rows, type Db } from '../db.js';
import { ApiError } from '../errors.js';
import { renderTemplate } from '../intelligence.js';
import { signAccess } from '../crypto.js';
import { customerFacts, zonedDate, type StaffActor } from './common.js';

export async function enqueueTrigger(
  client: Db,
  input: {
    businessId: string;
    customerId: string;
    trigger: string;
    dedupeSuffix: string;
    vars: Record<string, string | number | null>;
  },
) {
  const rules = await rows<{ id: string; channel: 'email' | 'whatsapp'; body: string; external_template_name: string | null; trigger_type: string }>(
    client,
    `SELECT id, channel, body, external_template_name, trigger_type
     FROM automation_rules WHERE business_id = $1 AND trigger_type = $2 AND enabled = true`,
    [input.businessId, input.trigger],
  );
  if (rules.length === 0) return;
  const facts = await customerFacts(client, input.businessId, input.customerId);
  const vars = { ...facts.vars, ...input.vars };
  for (const rule of rules) {
    const dedupe = `${rule.trigger_type}:${rule.id}:${input.customerId}:${input.dedupeSuffix}`;
    const address = rule.channel === 'email' ? facts.row.email : facts.row.phone_e164;
    const blocked = !facts.row.marketing_opt_in ? 'opt_out' : !address ? 'missing_address' : null;
    const execution = await one<{ id: string }>(
      client,
      `INSERT INTO automation_executions (business_id, rule_id, customer_id, dedupe_key, status, error)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (dedupe_key) DO NOTHING
       RETURNING id`,
      [input.businessId, rule.id, input.customerId, dedupe, blocked ? 'skipped' : 'queued', blocked],
    );
    if (!execution || blocked) continue;
    const body = renderTemplate(rule.body, vars);
    await client.query(
      `INSERT INTO message_logs (
         business_id, customer_id, channel, direction, purpose, automation_execution_id,
         to_address, body_rendered, external_template_name, status
       ) VALUES ($1,$2,$3,'outbound','marketing',$4,$5,$6,$7,'queued')`,
      [input.businessId, input.customerId, rule.channel, execution.id, address, body, rule.external_template_name],
    );
  }
}

export async function evaluateScheduled(client: Db, businessId: string) {
  const business = await one<{ timezone: string; name: string }>(client, `SELECT timezone, name FROM businesses WHERE id = $1`, [businessId]);
  if (!business) return;
  const today = zonedDate(new Date(), business.timezone);
  const birthdays = await rows<{ customer_id: string }>(
    client,
    `SELECT customer_id FROM customer_business_memberships
     WHERE business_id = $1 AND deleted_at IS NULL AND status = 'active' AND birthday IS NOT NULL
       AND extract(month FROM birthday) = $2 AND extract(day FROM birthday) = $3`,
    [businessId, today.month, today.day],
  );
  for (const birthday of birthdays) {
    const facts = await customerFacts(client, businessId, birthday.customer_id);
    await enqueueTrigger(client, {
      businessId,
      customerId: birthday.customer_id,
      trigger: 'birthday',
      dedupeSuffix: String(today.year),
      vars: facts.vars,
    });
  }
  await evaluateInactive(client, businessId, 14);
  await evaluateInactive(client, businessId, 30);
}

async function evaluateInactive(client: Db, businessId: string, days: 14 | 30) {
  const interval = days === 14 ? '14 days' : '30 days';
  const customers = await rows<{ customer_id: string; marker: string }>(
    client,
    `SELECT m.customer_id, to_char(coalesce(max(t.created_at) FILTER (WHERE t.type = 'purchase' AND t.status = 'completed'), m.joined_at), 'YYYY-MM-DD') AS marker
     FROM customer_business_memberships m
     LEFT JOIN transactions t ON t.business_id = m.business_id AND t.customer_id = m.customer_id
     WHERE m.business_id = $1 AND m.deleted_at IS NULL AND m.status = 'active'
     GROUP BY m.customer_id, m.joined_at
     HAVING coalesce(max(t.created_at) FILTER (WHERE t.type = 'purchase' AND t.status = 'completed'), m.joined_at) < now() - interval '${interval}'`,
    [businessId],
  );
  for (const customer of customers) {
    const facts = await customerFacts(client, businessId, customer.customer_id);
    await enqueueTrigger(client, {
      businessId,
      customerId: customer.customer_id,
      trigger: days === 14 ? 'inactive_14' : 'inactive_30',
      dedupeSuffix: customer.marker,
      vars: facts.vars,
    });
  }
}

export function emailHtml(body: string, unsubscribeUrl: string | null) {
  const paragraphs = body
    .split(/\n{2,}/)
    .map((part) => `<p style="margin:0 0 16px;font-size:16px;line-height:1.5;color:#241912">${escape(part)}</p>`)
    .join('');
  const footer = unsubscribeUrl
    ? `<p style="margin-top:24px;font-size:12px;color:#6d5e53">You are receiving this because you opted in. <a href="${escape(unsubscribeUrl)}">Unsubscribe</a></p>`
    : '';
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f4efe8;font-family:Segoe UI,sans-serif"><div style="max-width:520px;margin:0 auto;background:#fffdfb;border:1px solid #e5d9cc;padding:28px">${paragraphs}${footer}</div></body></html>`;
}

function escape(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char);
}

export function marketingUnsubscribeUrl(customerId: string, businessId: string) {
  const token = signAccess({ sub: customerId, typ: 'customer', role: 'customer', purpose: 'access', businessId, customerId }, '180d');
  return `${config.publicAppUrl}/unsubscribe?token=${encodeURIComponent(token)}`;
}

export async function launchCampaign(client: Db, actor: StaffActor, campaignId: string) {
  const campaign = await one<{
    id: string;
    status: string;
    channel: 'email' | 'whatsapp';
    body: string;
    segment_key: string | null;
    external_template_name: string | null;
    name: string;
  }>(client, `SELECT id, status, channel, body, segment_key, external_template_name, name FROM marketing_campaigns WHERE id = $1 AND business_id = $2`, [campaignId, actor.businessId]);
  if (!campaign) throw new ApiError(404, 'campaign_not_found', 'That campaign does not exist.');
  if (campaign.status !== 'approved') throw new ApiError(409, 'campaign_not_approved', 'Approve the campaign before launching it.');
  const recipients = await rows<{ customer_id: string; marketing_opt_in: boolean; email: string | null; phone_e164: string; segment_key: string | null }>(
    client,
    `SELECT m.customer_id, m.marketing_opt_in, m.email, c.phone_e164, s.segment_key
     FROM customer_business_memberships m
     JOIN customers c ON c.id = m.customer_id
     LEFT JOIN customer_segments s ON s.business_id = m.business_id AND s.customer_id = m.customer_id
     WHERE m.business_id = $1 AND m.deleted_at IS NULL AND m.status = 'active'
       AND ($2::text IS NULL OR s.segment_key = $2)`,
    [actor.businessId, campaign.segment_key],
  );
  let queued = 0;
  let skipped = 0;
  for (const recipient of recipients) {
    const address = campaign.channel === 'email' ? recipient.email : recipient.phone_e164;
    const reason = !recipient.marketing_opt_in ? 'opt_out' : !address ? 'missing_address' : null;
    const facts = await customerFacts(client, actor.businessId, recipient.customer_id);
    let messageId: string | null = null;
    if (!reason && address) {
      const message = await one<{ id: string }>(
        client,
        `INSERT INTO message_logs (business_id, customer_id, channel, direction, purpose, campaign_id, to_address, body_rendered, external_template_name, status)
         VALUES ($1,$2,$3,'outbound','marketing',$4,$5,$6,$7,'queued') RETURNING id`,
        [actor.businessId, recipient.customer_id, campaign.channel, campaign.id, address, renderTemplate(campaign.body, facts.vars), campaign.external_template_name],
      );
      messageId = message?.id ?? null;
      queued += 1;
    } else {
      skipped += 1;
    }
    await client.query(
      `INSERT INTO campaign_recipients (business_id, campaign_id, customer_id, status, skip_reason, message_log_id)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (campaign_id, customer_id) DO NOTHING`,
      [actor.businessId, campaign.id, recipient.customer_id, reason ? 'skipped' : 'pending', reason, messageId],
    );
  }
  await client.query(`UPDATE marketing_campaigns SET status = 'running', launched_at = now() WHERE id = $1`, [campaign.id]);
  return { queued, skipped };
}

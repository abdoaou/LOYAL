import { config } from './config.js';
import { decryptSecret } from './crypto.js';
import { logger } from './logger.js';
import { getWorkerPool } from './db.js';
import { emailHtml, marketingUnsubscribeUrl } from './services/growthService.js';

type Claimed = {
  id: string;
  business_id: string;
  customer_id: string | null;
  channel: 'email' | 'whatsapp';
  to_address: string | null;
  body_rendered: string;
  purpose: string;
  attempts: number;
  external_template_name: string | null;
  secret_ciphertext: string | null;
  public_config: { phoneNumberId?: string; parameterMode?: string; language?: string };
};

export async function processOutbox() {
  const pool = getWorkerPool();
  await pool.query('SELECT app_private.requeue_stuck_messages()');
  const claimed = await pool.query<Claimed>('SELECT * FROM app_private.claim_outbound_messages($1)', [20]);
  for (const row of claimed.rows) {
    await deliver(row);
  }
  return claimed.rowCount ?? 0;
}

async function complete(row: Claimed, status: string, provider: string | null, providerId: string | null, error: string | null, retry: boolean) {
  await getWorkerPool().query('SELECT app_private.complete_outbound_message($1,$2,$3,$4,$5,$6)', [
    row.id,
    status,
    provider,
    providerId,
    error,
    retry,
  ]);
}

async function deliver(row: Claimed) {
  try {
    if (!row.to_address) {
      await complete(row, 'skipped', null, null, 'missing_address', false);
      return;
    }
    if (row.channel === 'email') {
      const html = emailHtml(
        row.body_rendered,
        row.purpose === 'marketing' && row.customer_id ? marketingUnsubscribeUrl(row.customer_id, row.business_id) : null,
      );
      const id = await sendEmail(row.to_address, 'A note from your loyalty program', html);
      await complete(row, 'sent', config.emailProvider, id, null, false);
      return;
    }
    const phoneNumberId = row.public_config.phoneNumberId;
    if (!row.secret_ciphertext || !row.external_template_name || !phoneNumberId || row.public_config.parameterMode !== 'single_text') {
      await complete(row, 'failed', 'whatsapp', null, 'whatsapp_not_configured', false);
      return;
    }
    const token = decryptSecret(row.secret_ciphertext);
    const response = await fetch(`https://graph.facebook.com/${config.whatsappApiVersion}/${phoneNumberId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: row.to_address.replace(/^\+/, ''),
        type: 'template',
        template: {
          name: row.external_template_name,
          language: { code: row.public_config.language || 'en' },
          components: [{ type: 'body', parameters: [{ type: 'text', text: row.body_rendered.slice(0, 1000) }] }],
        },
      }),
    });
    const body = (await response.json()) as { messages?: Array<{ id: string }>; error?: { message?: string } };
    if (!response.ok) {
      await complete(row, 'failed', 'whatsapp', null, body.error?.message ?? 'whatsapp_rejected', true);
      return;
    }
    await complete(row, 'sent', 'whatsapp', body.messages?.[0]?.id ?? null, null, false);
  } catch (error) {
    logger.warn({ err: error, messageId: row.id }, 'Outbound message failed');
    await complete(row, 'failed', row.channel, null, error instanceof Error ? error.message : 'send_failed', true);
  }
}

async function sendEmail(to: string, subject: string, html: string) {
  if (config.emailProvider === 'console') {
    const id = `console-${Date.now()}`;
    logger.info({ to, subject, id }, 'Email captured by the console provider');
    return id;
  }
  if (config.emailProvider === 'resend') {
    if (!config.resendApiKey) throw new Error('resend_not_configured');
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.resendApiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: config.emailFrom, to, subject, html }),
    });
    const body = (await response.json()) as { id?: string };
    if (!response.ok || !body.id) throw new Error('resend_rejected');
    return body.id;
  }
  if (!config.smtpHost) throw new Error('smtp_not_configured');
  const nodemailer = await import('nodemailer');
  const transport = nodemailer.createTransport({
    host: config.smtpHost,
    port: config.smtpPort,
    auth: config.smtpUser ? { user: config.smtpUser, pass: config.smtpPassword } : undefined,
  });
  const info = await transport.sendMail({ from: config.emailFrom, to, subject, html });
  return info.messageId;
}

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { config as loadEnv } from 'dotenv';
import { z } from 'zod';

for (const candidate of [resolve(process.cwd(), '.env'), resolve(process.cwd(), '../../.env'), resolve(process.cwd(), '../../../.env')]) {
  if (existsSync(candidate)) loadEnv({ path: candidate, override: false });
}

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  WEB_ORIGIN: z.string().default('http://localhost:3000'),
  PUBLIC_APP_URL: z.string().default('http://localhost:3000'),
  TRUST_PROXY: z.enum(['true', 'false']).default('false'),
  DATABASE_ADMIN_URL: z.string().min(1),
  DATABASE_URL: z.string().min(1),
  DATABASE_WORKER_URL: z.string().optional(),
  APP_DB_PASSWORD: z.string().min(8),
  ALLOW_SUPERUSER_DB: z.enum(['true', 'false']).default('false'),
  JWT_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  AUTO_APPROVE_BUSINESSES: z.enum(['true', 'false']).default('false'),
  UNLOCK_ALL_FEATURES: z.enum(['true', 'false']).default('false'),
  REDIS_URL: z.string().optional().default(''),
  INTEGRATION_ENCRYPTION_KEY: z.string().optional().default(''),
  EMAIL_PROVIDER: z.enum(['console', 'smtp', 'resend']).default('console'),
  EMAIL_FROM: z.string().default('LoyaltyAI <noreply@example.com>'),
  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASSWORD: z.string().optional().default(''),
  RESEND_API_KEY: z.string().optional().default(''),
  SMS_PROVIDER: z.enum(['console', '']).optional().default(''),
  WHATSAPP_APP_SECRET: z.string().optional().default(''),
  WHATSAPP_VERIFY_TOKEN: z.string().optional().default(''),
  WHATSAPP_API_VERSION: z.string().default('v21.0'),
  LLM_API_KEY: z.string().optional().default(''),
  LLM_BASE_URL: z.string().default('https://api.openai.com/v1/chat/completions'),
  LLM_MODEL: z.string().default('gpt-4o-mini'),
  PAYMENT_PROVIDER: z.enum(['none', 'stripe']).default('none'),
  STRIPE_SECRET_KEY: z.string().optional().default(''),
  STRIPE_WEBHOOK_SECRET: z.string().optional().default(''),
  APPLE_PASS_TYPE_ID: z.string().optional().default(''),
  APPLE_TEAM_ID: z.string().optional().default(''),
  APPLE_PASS_CERT_PATH: z.string().optional().default(''),
  APPLE_PASS_KEY_PATH: z.string().optional().default(''),
  APPLE_WWDR_CERT_PATH: z.string().optional().default(''),
  GOOGLE_WALLET_ISSUER_ID: z.string().optional().default(''),
  GOOGLE_WALLET_SERVICE_ACCOUNT_PATH: z.string().optional().default(''),
  SUPABASE_URL: z.string().optional().default(''),
  SUPABASE_STORAGE_SERVICE_ROLE_KEY: z.string().optional().default(''),
  SUPABASE_STORAGE_BUCKET: z.string().default('business-assets'),
  AI_SERVICE_URL: z.string().optional().default(''),
  LOG_LEVEL: z.string().default('info'),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const missing = parsed.error.issues.map((issue) => issue.path.join('.')).join(', ');
  throw new Error(`Invalid environment: ${missing}`);
}

const env = parsed.data;
const workerUrl = env.DATABASE_WORKER_URL || withDbUser(env.DATABASE_URL, 'loyalty_worker');

function withDbUser(value: string, user: string) {
  const url = new URL(value);
  const current = decodeURIComponent(url.username);
  const suffix = current.includes('.') ? current.slice(current.indexOf('.')) : '';
  url.username = `${user}${suffix}`;
  return url.toString();
}

export const config = {
  env: env.NODE_ENV,
  port: env.PORT,
  webOrigin: env.WEB_ORIGIN,
  publicAppUrl: env.PUBLIC_APP_URL.replace(/\/$/, ''),
  trustProxy: env.TRUST_PROXY === 'true',
  databaseAdminUrl: env.DATABASE_ADMIN_URL,
  databaseUrl: env.DATABASE_URL,
  databaseWorkerUrl: workerUrl,
  appDbPassword: env.APP_DB_PASSWORD,
  allowSuperuserDb: env.ALLOW_SUPERUSER_DB === 'true',
  jwtSecret: env.JWT_SECRET,
  jwtRefreshSecret: env.JWT_REFRESH_SECRET,
  autoApprove: env.AUTO_APPROVE_BUSINESSES === 'true',
  unlockAllFeatures: env.NODE_ENV !== 'production' && env.UNLOCK_ALL_FEATURES === 'true',
  redisUrl: env.REDIS_URL,
  encryptionKey: env.INTEGRATION_ENCRYPTION_KEY,
  emailProvider: env.EMAIL_PROVIDER,
  emailFrom: env.EMAIL_FROM,
  smtpHost: env.SMTP_HOST,
  smtpPort: env.SMTP_PORT,
  smtpUser: env.SMTP_USER,
  smtpPassword: env.SMTP_PASSWORD,
  resendApiKey: env.RESEND_API_KEY,
  smsProvider: env.NODE_ENV === 'production' && env.SMS_PROVIDER === 'console' ? '' : env.SMS_PROVIDER,
  whatsappAppSecret: env.WHATSAPP_APP_SECRET,
  whatsappVerifyToken: env.WHATSAPP_VERIFY_TOKEN,
  whatsappApiVersion: env.WHATSAPP_API_VERSION,
  llmApiKey: env.LLM_API_KEY,
  llmBaseUrl: env.LLM_BASE_URL,
  llmModel: env.LLM_MODEL,
  paymentProvider: env.PAYMENT_PROVIDER,
  stripeSecretKey: env.STRIPE_SECRET_KEY,
  stripeWebhookSecret: env.STRIPE_WEBHOOK_SECRET,
  apple: {
    passTypeId: env.APPLE_PASS_TYPE_ID,
    teamId: env.APPLE_TEAM_ID,
    certPath: env.APPLE_PASS_CERT_PATH,
    keyPath: env.APPLE_PASS_KEY_PATH,
    wwdrPath: env.APPLE_WWDR_CERT_PATH,
  },
  googleWallet: {
    issuerId: env.GOOGLE_WALLET_ISSUER_ID,
    serviceAccountPath: env.GOOGLE_WALLET_SERVICE_ACCOUNT_PATH,
  },
  supabaseUrl: env.SUPABASE_URL,
  supabaseServiceRoleKey: env.SUPABASE_STORAGE_SERVICE_ROLE_KEY,
  supabaseBucket: env.SUPABASE_STORAGE_BUCKET,
  aiServiceUrl: env.AI_SERVICE_URL,
  logLevel: env.LOG_LEVEL,
};

export function integrationStatus() {
  return {
    email: config.emailProvider === 'console' || (config.emailProvider === 'resend' && config.resendApiKey) || (config.emailProvider === 'smtp' && config.smtpHost)
      ? config.emailProvider
      : 'not_configured',
    whatsappPlatform: Boolean(config.whatsappAppSecret && config.whatsappVerifyToken),
    llm: Boolean(config.llmApiKey),
    payments: config.paymentProvider === 'stripe' && Boolean(config.stripeSecretKey) ? 'stripe' : 'not_configured',
    appleWallet: Boolean(config.apple.passTypeId && config.apple.teamId && config.apple.certPath && config.apple.keyPath && config.apple.wwdrPath),
    googleWallet: Boolean(config.googleWallet.issuerId && config.googleWallet.serviceAccountPath),
    storage: Boolean(config.supabaseUrl && config.supabaseServiceRoleKey),
    sms: config.smsProvider || 'not_configured',
    redis: Boolean(config.redisUrl),
    encryption: Boolean(config.encryptionKey),
    featureEnforcement: config.unlockAllFeatures ? 'development_unlock' : 'plan',
  };
}

import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { config } from './config.js';
import { ApiError } from './errors.js';

export type AccessClaims = {
  sub: string;
  typ: 'business_user' | 'customer' | 'platform_admin';
  role: string;
  businessId?: string;
  businessUserId?: string;
  customerId?: string;
  purpose: 'access' | 'selection';
};

export async function hashPassword(password: string) {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(password: string, hash: string) {
  return bcrypt.compare(password, hash);
}

export function signAccess(claims: AccessClaims, expiresIn: SignOptions['expiresIn'] = '15m') {
  return jwt.sign(claims, config.jwtSecret, { expiresIn, issuer: 'loyaltyai' });
}

export function verifyAccess(token: string): AccessClaims {
  try {
    const payload = jwt.verify(token, config.jwtSecret, { issuer: 'loyaltyai' });
    if (typeof payload === 'string' || payload.purpose == null || payload.typ == null || payload.sub == null) {
      throw new ApiError(401, 'invalid_session', 'Sign in again.');
    }
    return payload as AccessClaims;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(401, 'invalid_session', 'Sign in again.');
  }
}

export function newRefreshToken() {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

export function verificationCode() {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export function hashCode(code: string) {
  return createHash('sha256').update(`${config.jwtSecret}:${code}`).digest('hex');
}

export function verifyWhatsAppSignature(rawBody: Buffer, header: string | undefined) {
  if (!config.whatsappAppSecret || !header) return false;
  const expected = `sha256=${createHmac('sha256', config.whatsappAppSecret).update(rawBody).digest('hex')}`;
  const left = Buffer.from(header);
  const right = Buffer.from(expected);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function encryptSecret(plain: string) {
  const key = decodeKey(config.encryptionKey);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString('base64');
}

export function decryptSecret(payload: string) {
  const key = decodeKey(config.encryptionKey);
  const buffer = Buffer.from(payload, 'base64');
  const iv = buffer.subarray(0, 12);
  const tag = buffer.subarray(12, 28);
  const encrypted = buffer.subarray(28);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}

function decodeKey(value: string) {
  if (!value) throw new ApiError(503, 'encryption_not_configured', 'Set INTEGRATION_ENCRYPTION_KEY before saving integration secrets.');
  const key = Buffer.from(value, 'base64');
  if (key.length !== 32) {
    throw new ApiError(503, 'encryption_not_configured', 'INTEGRATION_ENCRYPTION_KEY must be 32 bytes encoded as base64.');
  }
  return key;
}

const SECRET_KEY = /token|secret|password|authorization|ciphertext|api[-_]?key/i;

export function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => redact(item));
  if (!value || typeof value !== 'object') return value;
  const output: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    output[key] = SECRET_KEY.test(key) ? '[redacted]' : redact(entry);
  }
  return output;
}

import { ApiError } from './errors.js';

export type ProgramRules = {
  type: 'stamps' | 'points';
  stampsPerPurchase: number;
  minPurchaseCents: number;
  pointsPerCurrencyUnit: number;
  multiplierBps: number;
};

export function multiplierBps(map: unknown, weekday: number): number {
  if (!map || typeof map !== 'object') return 100;
  const raw = (map as Record<string, unknown>)[String(weekday)];
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 100 || raw > 1000) return 100;
  return raw;
}

export function weekdayInZone(date: Date, timeZone: string): number {
  const label = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' }).format(date);
  const index = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(label);
  if (index < 0) throw new ApiError(422, 'invalid_timezone', 'Choose a valid timezone.');
  return index;
}

export function calculateEarn(program: ProgramRules, amountCents: number): { points: number; stamps: number } {
  if (!Number.isInteger(amountCents) || amountCents < 0 || amountCents > 100_000_000) {
    throw new ApiError(422, 'invalid_amount', 'Enter a purchase amount of at least 0.');
  }
  if (amountCents < program.minPurchaseCents) return { points: 0, stamps: 0 };
  if (program.type === 'stamps') {
    if (!Number.isInteger(program.stampsPerPurchase) || program.stampsPerPurchase < 1 || program.stampsPerPurchase > 10) {
      throw new ApiError(422, 'invalid_program', 'The stamp program is configured incorrectly.');
    }
    return { points: 0, stamps: program.stampsPerPurchase };
  }
  if (!(program.pointsPerCurrencyUnit > 0) || program.pointsPerCurrencyUnit > 10_000) {
    throw new ApiError(422, 'invalid_program', 'The points program is configured incorrectly.');
  }
  if (!Number.isInteger(program.multiplierBps) || program.multiplierBps < 100 || program.multiplierBps > 1000) {
    throw new ApiError(422, 'invalid_program', 'The points multiplier is configured incorrectly.');
  }
  const points = Math.floor((amountCents * program.pointsPerCurrencyUnit * program.multiplierBps) / 10_000);
  return { points, stamps: 0 };
}

export type LedgerPoint = {
  id: string;
  entryType: 'earn' | 'redeem' | 'expire' | 'reverse' | 'bonus' | 'adjust';
  pointsDelta: number;
  createdAt: string;
  expiresAt: string | null;
};

type Lot = { remaining: number; expiresAt: number | null };

function consume(lots: Lot[], amount: number, accept: (lot: Lot) => boolean) {
  let need = amount;
  for (const lot of lots) {
    if (need === 0) break;
    if (lot.remaining === 0 || !accept(lot)) continue;
    const take = Math.min(lot.remaining, need);
    lot.remaining -= take;
    need -= take;
  }
}

/** Points that should receive an expiration entry now. Existing expiration entries are not counted twice. */
export function pointsReadyToExpire(entries: LedgerPoint[], now: Date): number {
  const lots: Lot[] = [];
  const sorted = [...entries].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  for (const entry of sorted) {
    if (entry.pointsDelta > 0 && (entry.entryType === 'earn' || entry.entryType === 'bonus' || entry.entryType === 'adjust')) {
      lots.push({
        remaining: entry.pointsDelta,
        expiresAt: entry.expiresAt ? Date.parse(entry.expiresAt) : null,
      });
      continue;
    }
    if (entry.pointsDelta < 0 && entry.entryType !== 'expire') {
      consume(lots, -entry.pointsDelta, () => true);
      continue;
    }
    if (entry.entryType === 'expire' && entry.pointsDelta < 0) {
      const at = Date.parse(entry.createdAt);
      consume(lots, -entry.pointsDelta, (lot) => lot.expiresAt != null && lot.expiresAt <= at);
    }
  }
  const nowMs = now.getTime();
  return lots.reduce(
    (sum, lot) => sum + (lot.remaining > 0 && lot.expiresAt != null && lot.expiresAt <= nowMs ? lot.remaining : 0),
    0,
  );
}

export function parseCardToken(raw: string): string {
  const trimmed = raw.trim();
  let token = trimmed;
  try {
    const url = new URL(trimmed);
    const parts = url.pathname.split('/').filter(Boolean);
    const index = parts.findIndex((part) => part === 'c');
    const found = index >= 0 ? parts[index + 1] : undefined;
    if (found) token = decodeURIComponent(found);
  } catch {
    // Scanners can pass the opaque token without a URL.
  }
  if (!/^[A-Za-z0-9_-]{20,80}$/.test(token)) {
    throw new ApiError(422, 'invalid_card_token', 'That QR code is not a LoyaltyAI card.');
  }
  return token;
}

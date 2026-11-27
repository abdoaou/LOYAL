import { describe, expect, it } from 'vitest';
import { createHmac } from 'node:crypto';
import { calculateEarn, parseCardToken, pointsReadyToExpire } from '../src/loyaltyMath.js';
import { assignSegment, churnHeuristic, quintileScores, renderTemplate, usesOnlyKnownNumbers } from '../src/intelligence.js';
import { buildApplePassJson } from '../src/passes.js';
import { verifyWhatsAppSignature } from '../src/crypto.js';

describe('loyalty calculation', () => {
  it('awards one stamp per qualifying purchase and floors points', () => {
    expect(calculateEarn({ type: 'stamps', stampsPerPurchase: 1, minPurchaseCents: 300, pointsPerCurrencyUnit: 1, multiplierBps: 100 }, 250)).toEqual({ points: 0, stamps: 0 });
    expect(calculateEarn({ type: 'stamps', stampsPerPurchase: 1, minPurchaseCents: 0, pointsPerCurrencyUnit: 1, multiplierBps: 100 }, 450)).toEqual({ points: 0, stamps: 1 });
    expect(calculateEarn({ type: 'points', stampsPerPurchase: 1, minPurchaseCents: 0, pointsPerCurrencyUnit: 1, multiplierBps: 100 }, 150)).toEqual({ points: 1, stamps: 0 });
    expect(calculateEarn({ type: 'points', stampsPerPurchase: 1, minPurchaseCents: 0, pointsPerCurrencyUnit: 1, multiplierBps: 200 }, 1000)).toEqual({ points: 20, stamps: 0 });
  });

  it('expires only the unredeemed remainder once', () => {
    const earn = { id: 'a', entryType: 'earn' as const, pointsDelta: 10, createdAt: '2026-01-01T00:00:00.000Z', expiresAt: '2026-01-11T00:00:00.000Z' };
    const redeem = { id: 'b', entryType: 'redeem' as const, pointsDelta: -4, createdAt: '2026-01-02T00:00:00.000Z', expiresAt: null };
    expect(pointsReadyToExpire([earn, redeem], new Date('2026-01-12T00:00:00.000Z'))).toBe(6);
    const expired = { id: 'c', entryType: 'expire' as const, pointsDelta: -6, createdAt: '2026-01-12T00:00:00.000Z', expiresAt: null };
    expect(pointsReadyToExpire([earn, redeem, expired], new Date('2026-01-13T00:00:00.000Z'))).toBe(0);
    expect(pointsReadyToExpire([earn], new Date('2026-01-05T00:00:00.000Z'))).toBe(0);
  });

  it('rejects QR values that are not opaque card tokens', () => {
    expect(parseCardToken('https://loyalty.example/c/abcdefghijklmnopqrstuvwxyz0123456789')).toBe('abcdefghijklmnopqrstuvwxyz0123456789');
    expect(() => parseCardToken('https://loyalty.example/join/cafe')).toThrow(/LoyaltyAI card/);
    expect(() => parseCardToken('short-token')).toThrow(/LoyaltyAI card/);
  });
});

describe('customer intelligence', () => {
  it('explains segment rules and does not call a small sample VIP by quintile', () => {
    expect(assignSegment({ tenureDays: 3, recencyDays: null, frequency: 0, monetaryCents: 0, rScore: 1, fScore: 1, mScore: 1, method: 'threshold' }).segment).toBe('new');
    expect(assignSegment({ tenureDays: 40, recencyDays: 10, frequency: 6, monetaryCents: 9000, rScore: 3, fScore: 4, mScore: 3, method: 'quintile' }).segment).toBe('loyal');
    const vip = assignSegment({ tenureDays: 200, recencyDays: 5, frequency: 10, monetaryCents: 50_000, rScore: 5, fScore: 5, mScore: 5, method: 'quintile' });
    expect(vip.segment).toBe('vip');
    expect(vip.reasons[0]).toMatch(/RFM scores/);
    expect(churnHeuristic({ recencyDays: 3, tenureDays: 100, frequency: 8, monetaryCents: 20_000, medianIntervalDays: 7 }).isHeuristic).toBe(true);
  });

  it('scores tied customers in the middle and blanks unknown template fields', () => {
    expect(quintileScores([4, 4, 4])).toEqual([3, 3, 3]);
    expect(renderTemplate('Hi {{first_name}}. Reward: {{reward_name}}.', { first_name: 'Karim', reward_name: null })).toBe('Hi Karim. Reward: .');
    expect(usesOnlyKnownNumbers('You have 2 stamps left', { stamps_away: 2 })).toBe(true);
    expect(usesOnlyKnownNumbers('Take 20% off', { stamps_away: 2 })).toBe(false);
  });
});

describe('wallet preview and webhook signature', () => {
  it('puts the opaque token, not a name, in the barcode', () => {
    const pass = buildApplePassJson({
      businessName: 'North Roast',
      customerName: 'Karim Haddad',
      token: 'abcdefghijklmnopqrstuvwxyz0123456789',
      balanceLabel: 'Stamps',
      balanceValue: '3/9',
      rewardName: 'Free filter coffee',
      locations: [],
      accent: '#8d4b32',
    });
    expect(JSON.stringify(pass.barcodes)).toContain('abcdefghijklmnopqrstuvwxyz0123456789');
    expect(JSON.stringify(pass.barcodes)).not.toContain('Karim');
  });

  it('verifies a Meta signature', () => {
    process.env.WHATSAPP_APP_SECRET = process.env.WHATSAPP_APP_SECRET || 'test-secret';
    const body = Buffer.from('{"ok":true}');
    const signature = `sha256=${createHmac('sha256', 'test-secret').update(body).digest('hex')}`;
    expect(verifyWhatsAppSignature(body, signature)).toBe(true);
    expect(verifyWhatsAppSignature(body, 'sha256=00')).toBe(false);
  });
});

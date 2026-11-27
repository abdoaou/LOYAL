import { describe, expect, it } from 'vitest';
import { buildInvoice, plans } from '../../../config/plans';

describe('plan prices', () => {
  it('stores the published USD prices as cents', () => {
    expect(plans.starter).toMatchObject({ monthlyCents: 1300, yearlyCents: 13000, extraBranchMonthlyCents: null });
    expect(plans.pro).toMatchObject({ monthlyCents: 2400, yearlyCents: 24000, extraBranchMonthlyCents: 800 });
    expect(plans.business).toMatchObject({ monthlyCents: 6600, yearlyCents: 66000, extraBranchMonthlyCents: 500 });
  });

  it('shows SAR as an approximate display amount and does not mark it chargeable', () => {
    const quote = buildInvoice({ plan: 'starter', interval: 'month', currency: 'SAR', country: 'SA' });
    expect(quote.subtotalCents).toBe(4875);
    expect(quote.approximate).toBe(true);
    expect(quote.chargeable).toBe(false);
    expect(quote.taxRate).toBeNull();
    expect(quote.taxCents).toBe(0);
    expect(quote.totalCents).toBe(4875);
  });

  it('keeps tax separate and reads the rate for the country', () => {
    const quote = buildInvoice({ plan: 'pro', interval: 'month', currency: 'USD', country: 'US', extraBranches: 1 }, { US: 0.08 });
    expect(quote.subtotalCents).toBe(3200);
    expect(quote.taxRate).toBe(0.08);
    expect(quote.taxCents).toBe(256);
    expect(quote.totalCents).toBe(3456);
    expect(quote.chargeable).toBe(true);
    expect(quote.currency).toBe('USD');
  });

  it('refuses an extra branch on Starter', () => {
    expect(() => buildInvoice({ plan: 'starter', interval: 'month', currency: 'USD', extraBranches: 1 })).toThrow('extra_branch_not_allowed');
  });
});

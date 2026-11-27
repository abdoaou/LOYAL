export const billingCurrency = 'USD' as const;

/** Add a code here only after the payment gateway can charge it. */
export const chargeCurrencies = ['USD'] as const;

export const displayCurrencies = ['USD', 'SAR'] as const;

/** Display-only. 1 USD = 3.75 SAR. Not a charge rate. */
export const sarPerUsd = 3.75;

export type PlanKey = 'starter' | 'pro' | 'business';
export type BillingInterval = 'month' | 'year';
export type DisplayCurrency = (typeof displayCurrencies)[number];
export type ChargeCurrency = (typeof chargeCurrencies)[number];

export type PlanPrice = {
  key: PlanKey;
  name: string;
  monthlyCents: number;
  yearlyCents: number;
  /** Null means an extra branch cannot be added. */
  extraBranchMonthlyCents: number | null;
};

export const plans: Record<PlanKey, PlanPrice> = {
  starter: { key: 'starter', name: 'Starter', monthlyCents: 1300, yearlyCents: 13000, extraBranchMonthlyCents: null },
  pro: { key: 'pro', name: 'Pro', monthlyCents: 2400, yearlyCents: 24000, extraBranchMonthlyCents: 800 },
  business: { key: 'business', name: 'Business', monthlyCents: 6600, yearlyCents: 66000, extraBranchMonthlyCents: 500 },
};

export const planList = [plans.starter, plans.pro, plans.business] as const;

export const trial = {
  days: 30,
  cardRequired: false,
  entitlements: 'pro',
} as const;

/**
 * Decimal tax rates by ISO country code. Empty means no rate is configured.
 * The invoice math reads this map. It does not assume a rate.
 */
export const taxRatesByCountry: Record<string, number> = {};

export function canCharge(currency: string): currency is ChargeCurrency {
  return (chargeCurrencies as readonly string[]).includes(currency);
}

export function approximateSarCents(usdCents: number) {
  return Math.round(usdCents * sarPerUsd);
}

export function planAmountCents(plan: PlanKey, interval: BillingInterval) {
  const price = plans[plan];
  return interval === 'year' ? price.yearlyCents : price.monthlyCents;
}

export type InvoiceQuote = {
  plan: PlanKey;
  interval: BillingInterval;
  currency: DisplayCurrency;
  approximate: boolean;
  chargeable: boolean;
  extraBranches: number;
  subtotalCents: number;
  taxRate: number | null;
  taxCents: number;
  totalCents: number;
};

export function buildInvoice(
  input: {
    plan: PlanKey;
    interval: BillingInterval;
    currency: DisplayCurrency;
    country?: string | null;
    extraBranches?: number;
  },
  rates: Record<string, number> = taxRatesByCountry,
): InvoiceQuote {
  const price = plans[input.plan];
  const extraBranches = input.extraBranches ?? 0;
  if (extraBranches > 0 && price.extraBranchMonthlyCents == null) {
    throw new Error('extra_branch_not_allowed');
  }
  const months = input.interval === 'year' ? 10 : 1;
  const usdCents = planAmountCents(input.plan, input.interval) + extraBranches * (price.extraBranchMonthlyCents ?? 0) * months;
  const subtotalCents = input.currency === 'SAR' ? approximateSarCents(usdCents) : usdCents;
  const country = input.country?.trim().toUpperCase() ?? '';
  const taxRate = country && typeof rates[country] === 'number' ? rates[country] : null;
  const taxCents = taxRate == null ? 0 : Math.round(subtotalCents * taxRate);
  return {
    plan: input.plan,
    interval: input.interval,
    currency: input.currency,
    approximate: input.currency !== billingCurrency,
    chargeable: canCharge(input.currency),
    extraBranches,
    subtotalCents,
    taxRate,
    taxCents,
    totalCents: subtotalCents + taxCents,
  };
}

export function formatCents(cents: number, currency: DisplayCurrency, locale: 'en' | 'ar' = 'en') {
  return new Intl.NumberFormat(locale === 'ar' ? 'ar' : 'en', { style: 'currency', currency }).format(cents / 100);
}

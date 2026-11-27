'use client';

import { useState } from 'react';
import { Status, useRemote } from '@/components/remote';
import { Button, Notice } from '@/components/ui';
import { api } from '@/lib/utils';
import { buildInvoice, displayCurrencies, formatCents, type BillingInterval, type DisplayCurrency, type PlanKey } from '../../../../../config/plans';

type Billing = {
  plans: Array<{ key: string; name: string; price_cents: number | null; yearly_price_cents: number | null; extra_branch_cents: number | null; currency: string; limits: Record<string, number | null>; features: Record<string, boolean> }>;
  current: { key: string; name: string; status: string };
  country: string | null;
  enforcement: string;
  checkout: string;
};

const publicPlans = new Set(['starter', 'pro', 'business']);

export default function BillingPage() {
  const remote = useRemote<Billing>('billing');
  const [error, setError] = useState<string | null>(null);
  const [currency, setCurrency] = useState<DisplayCurrency>('USD');
  const [interval, setInterval] = useState<BillingInterval>('month');

  async function checkout(planKey: string) {
    setError(null);
    try {
      await api('staff', 'billing/checkout', { method: 'POST', body: JSON.stringify({ planKey, interval, currency, extraBranches: 0 }) });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Checkout is unavailable.');
    }
  }

  const country = remote.data?.country ?? null;

  return (
    <div className="space-y-6">
      <h1 className="font-display text-4xl">Billing</h1>
      <Status loading={remote.loading} error={remote.error} />
      {remote.data ? <p className="text-sm text-muted">Current plan: {remote.data.current.name} ({remote.data.current.status}). Enforcement: {remote.data.enforcement}. Checkout: {remote.data.checkout}.</p> : null}
      <div className="flex flex-wrap gap-2 text-sm">
        {displayCurrencies.map((code) => (
          <button key={code} type="button" className={`rounded-full border px-3 py-1 ${currency === code ? 'border-moss bg-[#e7f6ee]' : 'border-line'}`} onClick={() => setCurrency(code)}>{code}</button>
        ))}
        <button type="button" className={`rounded-full border px-3 py-1 ${interval === 'month' ? 'border-moss bg-[#e7f6ee]' : 'border-line'}`} onClick={() => setInterval('month')}>Monthly</button>
        <button type="button" className={`rounded-full border px-3 py-1 ${interval === 'year' ? 'border-moss bg-[#e7f6ee]' : 'border-line'}`} onClick={() => setInterval('year')}>Yearly</button>
      </div>
      {currency === 'SAR' ? <p className="text-sm text-muted">SAR is marked approx. at 1 USD = 3.75 SAR. Checkout charges USD until the gateway supports SAR.</p> : null}
      {error ? <Notice>{error}</Notice> : null}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {remote.data?.plans.map((plan) => {
          const priced = publicPlans.has(plan.key);
          const invoice = priced ? buildInvoice({ plan: plan.key as PlanKey, interval, currency, country, extraBranches: 0 }) : null;
          return (
            <article key={plan.key} className="rounded-3xl border border-line bg-card p-5">
              <h2 className="font-display text-2xl">{plan.name}</h2>
              {invoice ? (
                <div className="mt-2 space-y-1 text-sm">
                  <p>Subtotal {formatCents(invoice.subtotalCents, currency)}{invoice.approximate ? ' approx.' : ''}</p>
                  <p>Tax {invoice.taxRate == null ? 'not configured for this country' : `${Math.round(invoice.taxRate * 1000) / 10}%`} · {formatCents(invoice.taxCents, currency)}</p>
                  <p className="text-lg">Total {formatCents(invoice.totalCents, currency)} {currency}</p>
                </div>
              ) : <p className="mt-2 text-lg">{plan.price_cents == null ? 'Custom' : formatCents(plan.price_cents, 'USD')} / month</p>}
              <ul className="mt-3 space-y-1 text-sm text-muted">
                {Object.entries(plan.features).filter(([, enabled]) => enabled).map(([feature]) => <li key={feature}>{feature}</li>)}
              </ul>
              <Button variant="secondary" className="mt-4" onClick={() => checkout(plan.key)}>Request checkout</Button>
            </article>
          );
        })}
      </div>
    </div>
  );
}

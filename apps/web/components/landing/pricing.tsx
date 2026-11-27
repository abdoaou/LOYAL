'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { LandingCopy, Locale } from '@/components/landing/copy';
import { approximateSarCents, buildInvoice, displayCurrencies, formatCents, planList, trial, type BillingInterval, type DisplayCurrency } from '../../../../config/plans';

const ring = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]';

export function Pricing({ locale, text }: { locale: Locale; text: LandingCopy['pricing'] }) {
  const [currency, setCurrency] = useState<DisplayCurrency>('USD');
  const [interval, setInterval] = useState<BillingInterval>('month');

  return (
    <section id="pricing" className="scroll-mt-20 bg-[var(--soft)] px-4 py-20">
      <div className="mx-auto max-w-[1200px]">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">{text.title}</h2>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-[var(--muted)]">{text.trial}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <div className="flex rounded-2xl border border-[var(--line)] bg-white p-1" role="radiogroup" aria-label={text.currency}>
              {displayCurrencies.map((code) => (
                <button key={code} type="button" role="radio" aria-checked={currency === code} className={`h-9 rounded-xl px-3 text-sm font-medium ${currency === code ? 'bg-[var(--accent)] text-[var(--accent-ink)]' : ''} ${ring}`} onClick={() => setCurrency(code)}>{code}</button>
              ))}
            </div>
            <div className="flex rounded-2xl border border-[var(--line)] bg-white p-1" role="radiogroup" aria-label={text.interval}>
              {(['month', 'year'] as const).map((value) => (
                <button key={value} type="button" role="radio" aria-checked={interval === value} className={`h-9 rounded-xl px-3 text-sm font-medium ${interval === value ? 'bg-[var(--accent)] text-[var(--accent-ink)]' : ''} ${ring}`} onClick={() => setInterval(value)}>{text[value]}</button>
              ))}
            </div>
          </div>
        </div>
        {currency === 'SAR' ? <p className="mt-4 text-sm text-[var(--muted)]">{text.approx}</p> : null}
        <div className="mt-8 grid gap-4 lg:grid-cols-3">
          {planList.map((plan) => {
            const quote = buildInvoice({ plan: plan.key, interval, currency });
            return (
              <article key={plan.key} className="flex flex-col rounded-3xl border border-[var(--line)] bg-white p-5">
                <h3 className="text-lg font-semibold">{text.names[plan.key]}</h3>
                <p className="mt-3 text-3xl font-semibold tracking-tight">
                  {formatCents(quote.subtotalCents, currency, locale)}
                  {currency === 'SAR' ? <span className="ms-2 text-sm font-medium text-[var(--muted)]">{text.approxLabel}</span> : null}
                </p>
                <p className="mt-1 text-sm text-[var(--muted)]">{interval === 'year' ? text.perYear : text.perMonth}</p>
                <p className="mt-4 text-sm text-[var(--ink)]">
                  {plan.extraBranchMonthlyCents == null
                    ? text.noExtra
                    : text.extra.replace('{price}', formatCents(currency === 'SAR' ? approximateSarCents(plan.extraBranchMonthlyCents) : plan.extraBranchMonthlyCents, currency, locale))}
                </p>
                {plan.key === trial.entitlements ? <p className="mt-3 text-sm text-[var(--muted)]">{text.trialIncludes}</p> : null}
                <Link href="/register" className={`mt-6 inline-flex h-11 items-center justify-center rounded-2xl bg-[var(--accent)] text-sm font-semibold text-[var(--accent-ink)] ${ring}`}>{text.start}</Link>
              </article>
            );
          })}
        </div>
        <p className="mt-4 text-sm text-[var(--muted)]">{text.tax}</p>
      </div>
    </section>
  );
}

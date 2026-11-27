'use client';

import Link from 'next/link';
import { useLanguage } from '@/components/language';
import { Bars, Status, useRemote } from '@/components/remote';
import { useStaff } from '@/components/shell';
import { money } from '@/lib/utils';

type Overview = {
  totalCustomers: number;
  newCustomers: number;
  activeCustomers: number;
  inactiveCustomers: number;
  totalVisits: number;
  totalTransactions: number;
  rewardsRedeemed: number;
  averagePurchaseValueCents: number | null;
  retentionRate: number | null;
  returningCustomerPercentage: number | null;
  definitions: Record<string, string>;
  daily: Array<{ day: string; visits: number; revenue_cents: number }>;
  visitsByHour: Array<{ hour: number; visits: number }>;
  monthlyGrowth: Array<{ month: string; customers: number }>;
  redemptions: Array<{ day: string; redeemed: number }>;
  setup: { hasProgram: boolean; hasCustomers: boolean; hasTransactions: boolean };
};

function rate(value: number | null) {
  return value == null ? '—' : `${Math.round(value * 100)}%`;
}

export default function OverviewPage() {
  const me = useStaff();
  const { text } = useLanguage();
  const remote = useRemote<Overview>('analytics/overview');
  if (me?.role === 'employee') {
    return (
      <div className="max-w-xl">
        <h1 className="font-display text-4xl">{text.purchases}</h1>
        <p className="mt-3 text-muted">{text.employeeHome}</p>
        <Link href="/app/transactions" className="mt-6 inline-block rounded-full bg-copper px-4 py-2 text-sm text-white">{text.openPurchases}</Link>
      </div>
    );
  }
  const data = remote.data;
  const stats = data
    ? [
        [text.stats[0], String(data.totalCustomers)],
        [text.stats[1], String(data.newCustomers)],
        [text.stats[2], String(data.activeCustomers)],
        [text.stats[3], String(data.inactiveCustomers)],
        [text.stats[4], String(data.totalVisits)],
        [text.stats[5], String(data.totalTransactions)],
        [text.stats[6], String(data.rewardsRedeemed)],
        [text.stats[7], money(data.averagePurchaseValueCents, me?.profile.currency)],
        [text.stats[8], rate(data.retentionRate)],
        [text.stats[9], rate(data.returningCustomerPercentage)],
      ]
    : [];
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-4xl">{text.overview}</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">{data?.definitions.activeCustomers} {data?.definitions.inactiveCustomers}</p>
      </div>
      <Status loading={remote.loading} error={remote.error} />
      {data && !data.setup.hasProgram ? <p className="rounded-2xl bg-[#f6efe4] px-4 py-3 text-sm">{text.setupProgram} <Link href="/app/loyalty" className="text-copper">{text.setItUp}</Link></p> : null}
      {data ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            {stats.map(([label, value]) => (
              <article key={label} className="rounded-3xl border border-line bg-card p-4">
                <p className="text-xs uppercase tracking-[0.14em] text-muted">{label}</p>
                <p className="mt-2 font-display text-3xl">{value}</p>
              </article>
            ))}
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <section className="rounded-3xl border border-line bg-card p-5"><h2 className="mb-4 font-display text-2xl">{text.byHour}</h2><Bars rows={(data.visitsByHour ?? []).map((row) => ({ label: String(row.hour).padStart(2, '0'), value: row.visits }))} /></section>
            <section className="rounded-3xl border border-line bg-card p-5"><h2 className="mb-4 font-display text-2xl">{text.byDay}</h2><Bars rows={data.daily.map((row) => ({ label: row.day.slice(5), value: row.visits }))} /></section>
            <section className="rounded-3xl border border-line bg-card p-5"><h2 className="mb-4 font-display text-2xl">{text.newCustomers}</h2><Bars rows={data.monthlyGrowth.map((row) => ({ label: row.month, value: row.customers }))} /></section>
            <section className="rounded-3xl border border-line bg-card p-5"><h2 className="mb-4 font-display text-2xl">{text.redemptions}</h2><Bars rows={data.redemptions.map((row) => ({ label: row.day.slice(5), value: row.redeemed }))} /></section>
          </div>
        </>
      ) : null}
    </div>
  );
}

'use client';

import { Bars, Status, useRemote } from '@/components/remote';
import { money } from '@/lib/utils';
import { useStaff } from '@/components/shell';

type SegmentCount = { segment_key: string; customers: number };
type Revenue = { day: string; revenue_cents: number; purchases: number };
type Retention = { weekdays: Array<{ dow: number; visits: number }>; medianVisitIntervalDays: number | null; activity: { last30Days: number; prior30Days: number } };

const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function AnalyticsPage() {
  const me = useStaff();
  const segments = useRemote<SegmentCount[]>('analytics/customers');
  const revenue = useRemote<Revenue[]>('analytics/revenue');
  const retention = useRemote<Retention>('analytics/retention');
  return (
    <div className="space-y-6">
      <h1 className="font-display text-4xl">Analytics</h1>
      <p className="text-sm text-muted">Counts come from completed purchases and the latest segment snapshot.</p>
      <Status loading={segments.loading || revenue.loading || retention.loading} error={segments.error || revenue.error || retention.error} />
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-3xl border border-line bg-card p-5">
          <h2 className="mb-4 font-display text-2xl">Revenue, 30 days</h2>
          <Bars rows={(revenue.data ?? []).map((row) => ({ label: row.day.slice(5), value: Math.round(row.revenue_cents / 100) }))} />
          <p className="mt-3 text-xs text-muted">Bar height is whole {me?.profile.currency ?? 'currency'} units. Purchases: {(revenue.data ?? []).reduce((sum, row) => sum + row.purchases, 0)}. Total {money((revenue.data ?? []).reduce((sum, row) => sum + row.revenue_cents, 0), me?.profile.currency)}.</p>
        </section>
        <section className="rounded-3xl border border-line bg-card p-5">
          <h2 className="mb-4 font-display text-2xl">Segments</h2>
          <Bars rows={(segments.data ?? []).map((row) => ({ label: row.segment_key, value: row.customers }))} />
        </section>
        {retention.data ? (
          <section className="rounded-3xl border border-line bg-card p-5 lg:col-span-2">
            <h2 className="mb-4 font-display text-2xl">Visit days</h2>
            <Bars rows={retention.data.weekdays.map((day) => ({ label: days[day.dow] ?? String(day.dow), value: day.visits }))} />
            <p className="mt-3 text-sm">Median interval {retention.data.medianVisitIntervalDays == null ? 'needs repeat visits' : `${retention.data.medianVisitIntervalDays.toFixed(1)} days`}. Last 30 days {retention.data.activity.last30Days}, prior 30 days {retention.data.activity.prior30Days}.</p>
          </section>
        ) : null}
      </div>
    </div>
  );
}

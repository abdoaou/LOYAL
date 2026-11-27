'use client';

import { FormEvent, useState } from 'react';
import { Bars, Status, useRemote } from '@/components/remote';
import { Button, Field, Input, Notice } from '@/components/ui';
import { api } from '@/lib/utils';

const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

type Segment = { customer_id: string; segment_key: string; recency_days: number | null; frequency: number; monetary_cents: number; method: string; reasons: string[] };
type Prediction = { customer_id: string; churn_probability: number; risk_category: string; is_heuristic: boolean; model_version: string; factors: Array<{ label: string }>; recommended_action: string };
type Behavior = { weekdays: Array<{ dow: number; visits: number }>; medianVisitIntervalDays: number | null; products: Array<{ name: string; quantity: number }>; rewards: Array<{ name: string; redemptions: number }>; activity: { last30Days: number; prior30Days: number; comparable: boolean } };
type Recommendation = { id: string; title: string; reason: string; evidence: Record<string, number> };

export default function InsightsPage() {
  const segments = useRemote<Segment[]>('ai/segments');
  const churn = useRemote<Prediction[]>('ai/churn-predictions');
  const behavior = useRemote<Behavior>('ai/behavior');
  const recommendations = useRemote<Recommendation[]>('ai/recommendations');
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function recompute() {
    setError(null);
    try {
      await api('staff', 'ai/recompute', { method: 'POST' });
      segments.reload();
      churn.reload();
      behavior.reload();
      recommendations.reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Recompute failed.');
    }
  }

  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      const result = await api<{ text: string; generator: string; isHeuristic: boolean }>('staff', 'ai/generate-message', {
        method: 'POST',
        body: JSON.stringify({ customerId: form.get('customerId'), purpose: form.get('purpose') }),
      });
      setDraft(`${result.text}\n\nSource: ${result.generator}${result.isHeuristic ? ' (template, not a model prediction)' : ''}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The message was not generated.');
    }
  }

  const counts = new Map<string, number>();
  for (const segment of segments.data ?? []) counts.set(segment.segment_key, (counts.get(segment.segment_key) ?? 0) + 1);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl">Insights</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted">Segments use recorded visits and spend. Churn scores on this page are heuristic estimates, not a validated accuracy claim.</p>
        </div>
        <Button onClick={recompute}>Recompute</Button>
      </div>
      {error ? <Notice>{error}</Notice> : null}
      <Status loading={segments.loading || churn.loading} error={segments.error || churn.error || behavior.error || recommendations.error} />
      <section className="rounded-3xl border border-line bg-card p-5">
        <h2 className="font-display text-2xl">Segments</h2>
        <div className="mt-4"><Bars rows={[...counts.entries()].map(([label, value]) => ({ label, value }))} /></div>
        <ul className="mt-4 space-y-2 text-sm">
          {(segments.data ?? []).slice(0, 12).map((segment) => (
            <li key={segment.customer_id}><span className="font-medium">{segment.segment_key}</span> · {segment.method} · {segment.reasons.join(' ')}</li>
          ))}
        </ul>
      </section>
      <section className="rounded-3xl border border-line bg-card p-5">
        <h2 className="font-display text-2xl">Churn estimates</h2>
        <ul className="mt-4 space-y-3 text-sm">
          {(churn.data ?? []).slice(0, 12).map((item) => (
            <li key={item.customer_id}>
              <span className="font-medium">{item.risk_category}</span> · {Math.round(item.churn_probability * 100)}% · {item.model_version}{item.is_heuristic ? ' · heuristic' : ''}
              <p className="text-muted">{item.factors.map((factor) => factor.label).join(' · ')} {item.recommended_action}</p>
            </li>
          ))}
        </ul>
        {churn.data?.length === 0 ? <p className="mt-3 text-sm text-muted">Recompute after customers have purchase history.</p> : null}
      </section>
      {behavior.data ? (
        <section className="rounded-3xl border border-line bg-card p-5">
          <h2 className="font-display text-2xl">Behavior</h2>
          <div className="mt-4"><Bars rows={behavior.data.weekdays.map((day) => ({ label: days[day.dow] ?? String(day.dow), value: day.visits }))} /></div>
          <p className="mt-3 text-sm">Median return interval: {behavior.data.medianVisitIntervalDays == null ? 'not enough repeat visits' : `${behavior.data.medianVisitIntervalDays.toFixed(1)} days`}.</p>
          <p className="text-sm">Last 30 days: {behavior.data.activity.last30Days} purchases. Prior 30 days: {behavior.data.activity.prior30Days}{behavior.data.activity.comparable ? '' : ' (too little history to compare)'}.</p>
        </section>
      ) : null}
      <section className="rounded-3xl border border-line bg-card p-5">
        <h2 className="font-display text-2xl">Recommendations</h2>
        <ul className="mt-3 space-y-3 text-sm">{(recommendations.data ?? []).map((item) => <li key={item.id}><span className="font-medium">{item.title}</span><p className="text-muted">{item.reason}</p></li>)}</ul>
        {recommendations.data?.length === 0 ? <p className="mt-3 text-sm text-muted">No recommendation until the recorded activity supports one.</p> : null}
      </section>
      <form onSubmit={generate} className="max-w-xl space-y-3">
        <h2 className="font-display text-2xl">Draft a message</h2>
        <Field label="Customer ID"><Input name="customerId" required /></Field>
        <Field label="Purpose"><Input name="purpose" defaultValue="win back" required /></Field>
        <Button>Generate from verified facts</Button>
        {draft ? <pre className="whitespace-pre-wrap rounded-2xl bg-[#f6efe4] p-4 text-sm">{draft}</pre> : null}
      </form>
    </div>
  );
}

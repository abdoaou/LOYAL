'use client';

import { Status, useRemote } from '@/components/remote';

type Segment = { customer_id: string; segment_key: string; recency_days: number | null; frequency: number; monetary_cents: number; r_score: number; f_score: number; m_score: number; method: string; reasons: string[] };

export default function SegmentsPage() {
  const remote = useRemote<Segment[]>('ai/segments');
  return (
    <div className="space-y-4">
      <h1 className="font-display text-4xl">Segments</h1>
      <p className="max-w-2xl text-sm text-muted">Recency, frequency, and spend are scored from completed purchases. Open Insights and recompute after new visits.</p>
      <Status loading={remote.loading} error={remote.error} />
      <div className="overflow-x-auto rounded-3xl border border-line bg-card">
        <table className="w-full min-w-[40rem] text-left text-sm">
          <thead className="text-xs uppercase tracking-[0.12em] text-muted"><tr><th className="px-4 py-3">Segment</th><th>R</th><th>F</th><th>M</th><th>Days since visit</th><th>Why</th></tr></thead>
          <tbody>
            {remote.data?.map((segment) => (
              <tr key={segment.customer_id} className="border-t border-line">
                <td className="px-4 py-3 font-medium">{segment.segment_key}</td>
                <td>{segment.r_score}</td>
                <td>{segment.f_score}</td>
                <td>{segment.m_score}</td>
                <td>{segment.recency_days ?? '—'}</td>
                <td>{segment.reasons.join(' ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {remote.data?.length === 0 ? <p className="text-sm text-muted">No segment snapshot yet.</p> : null}
    </div>
  );
}

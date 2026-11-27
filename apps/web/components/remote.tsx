'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/utils';

export function useRemote<T>(path: string, audience: 'staff' | 'customer' | 'public' | 'admin' = 'staff') {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const reload = useCallback(() => {
    setLoading(true);
    api<T>(audience, path)
      .then((value) => {
        setData(value);
        setError(null);
      })
      .catch((reason: Error) => setError(reason.message))
      .finally(() => setLoading(false));
  }, [audience, path]);
  useEffect(() => {
    reload();
  }, [reload]);
  return { data, error, loading, reload };
}

export function Status({ loading, error }: { loading: boolean; error: string | null }) {
  const [shown, setShown] = useState(false);
  useEffect(() => setShown(true), []);
  if (!shown || (!loading && !error)) return null;
  if (loading) return <p className="text-sm text-muted">Loading...</p>;
  return <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-900">{error}</p>;
}

export function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-3xl border border-line bg-card p-5 shadow-card">
      <h2 className="font-display text-2xl">{title}</h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function Bars({ rows }: { rows: Array<{ label: string; value: number }> }) {
  const max = Math.max(1, ...rows.map((row) => row.value));
  if (rows.length === 0) return <p className="text-sm text-muted">No recorded activity in this range.</p>;
  return (
    <div className="space-y-2">
      {rows.map((row) => (
        <div key={row.label} className="grid grid-cols-[5.5rem_1fr_2.5rem] items-center gap-2 text-xs">
          <span className="text-muted">{row.label}</span>
          <span className="h-2 overflow-hidden rounded-full bg-paper">
            <span className="block h-full rounded-full bg-copper" style={{ width: `${(row.value / max) * 100}%` }} />
          </span>
          <span className="text-right">{row.value}</span>
        </div>
      ))}
    </div>
  );
}

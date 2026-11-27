'use client';

import { FormEvent, use, useState } from 'react';
import { Status, useRemote } from '@/components/remote';
import { Button, Notice, TextArea } from '@/components/ui';
import { api, money } from '@/lib/utils';
import { useStaff } from '@/components/shell';

type Detail = {
  customer: {
    customer_id: string;
    first_name: string;
    last_name: string;
    email: string | null;
    phone_e164: string;
    birthday: string | null;
    marketing_opt_in: boolean;
    location_opt_in: boolean;
    joined_at: string;
    segment_key: string | null;
    reasons: string[] | null;
    points_balance: number | null;
    stamps_balance: number | null;
  };
  transactions: Array<{ id: string; type: string; status: string; amount_cents: number; created_at: string }>;
  notes: Array<{ id: string; body: string; created_at: string }>;
  messages: Array<{ id: string; channel: string; purpose: string; status: string; error: string | null }>;
};

export default function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const me = useStaff();
  const remote = useRemote<Detail>(`customers/${id}`);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const customer = remote.data?.customer;

  async function note(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = new FormData(form).get('body');
    try {
      await api(`staff`, `customers/${id}/notes`, { method: 'POST', body: JSON.stringify({ body }) });
      form.reset();
      remote.reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The note was not saved.');
    }
  }

  async function anonymize() {
    if (!confirm('Replace this customer’s name, phone, and email in this business? Purchase history stays for the ledger.')) return;
    try {
      await api('staff', `customers/${id}/anonymize`, { method: 'POST' });
      setDone('The profile was anonymized.');
      remote.reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Deletion request failed.');
    }
  }

  return (
    <div className="space-y-5">
      <Status loading={remote.loading} error={remote.error} />
      {customer ? (
        <>
          <div>
            <h1 className="font-display text-4xl">{customer.first_name} {customer.last_name}</h1>
            <p className="mt-2 text-sm text-muted">{customer.phone_e164} · {customer.email ?? 'No email'} · joined {customer.joined_at.slice(0, 10)}</p>
            <p className="mt-1 text-sm">Balance {customer.stamps_balance ?? 0} stamps and {customer.points_balance ?? 0} points. Segment: {customer.segment_key ?? 'not computed'}.</p>
            {customer.reasons?.length ? <p className="mt-2 text-sm text-muted">{customer.reasons.join(' ')}</p> : null}
            <p className="mt-1 text-sm">Marketing {customer.marketing_opt_in ? 'opted in' : 'opted out'} · location preference {customer.location_opt_in ? 'allowed' : 'not allowed'}</p>
          </div>
          {error ? <Notice>{error}</Notice> : null}
          {done ? <Notice tone="info">{done}</Notice> : null}
          <section className="rounded-3xl border border-line bg-card p-5">
            <h2 className="font-display text-2xl">Purchases</h2>
            {remote.data?.transactions.length === 0 ? <p className="mt-3 text-sm text-muted">No transactions yet.</p> : null}
            <ul className="mt-3 space-y-2 text-sm">
              {remote.data?.transactions.map((item) => (
                <li key={item.id} className="flex justify-between border-b border-line py-2"><span>{item.type} · {item.status}</span><span>{money(item.amount_cents, me?.profile.currency)} · {item.created_at.slice(0, 10)}</span></li>
              ))}
            </ul>
          </section>
          <section className="rounded-3xl border border-line bg-card p-5">
            <h2 className="font-display text-2xl">Notes</h2>
            <form onSubmit={note} className="mt-3 space-y-3">
              <TextArea name="body" required placeholder="Internal note" />
              <Button>Save note</Button>
            </form>
            <ul className="mt-4 space-y-2 text-sm">{remote.data?.notes.map((item) => <li key={item.id}>{item.body}</li>)}</ul>
          </section>
          {me?.role === 'owner' ? (
            <section className="rounded-3xl border border-line bg-card p-5">
              <h2 className="font-display text-2xl">Messages</h2>
              {remote.data?.messages.length === 0 ? <p className="mt-3 text-sm text-muted">No messages logged.</p> : null}
              <ul className="mt-3 space-y-2 text-sm">{remote.data?.messages.map((item) => <li key={item.id}>{item.channel} · {item.purpose} · {item.status}{item.error ? ` · ${item.error}` : ''}</li>)}</ul>
              <Button variant="danger" className="mt-4" onClick={anonymize}>Anonymize this profile</Button>
            </section>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

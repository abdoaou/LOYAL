'use client';

import Link from 'next/link';
import { FormEvent, useState } from 'react';
import { Status, useRemote } from '@/components/remote';
import { Button, Input } from '@/components/ui';
import { money } from '@/lib/utils';
import { useStaff } from '@/components/shell';

type Customer = {
  customer_id: string;
  first_name: string;
  last_name: string;
  phone_e164: string;
  email: string | null;
  segment_key: string | null;
  points_balance: number;
  stamps_balance: number;
  visits: number;
  spend_cents: number;
  last_visit_at: string | null;
};

export default function CustomersPage() {
  const me = useStaff();
  const [query, setQuery] = useState('');
  const [segment, setSegment] = useState('');
  const [sort, setSort] = useState('newest');
  const path = `customers?q=${encodeURIComponent(query)}&sort=${sort}${segment ? `&segment=${segment}` : ''}`;
  const remote = useRemote<Customer[]>(path);

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setQuery(String(form.get('q') ?? ''));
    setSegment(String(form.get('segment') ?? ''));
    setSort(String(form.get('sort') ?? 'newest'));
  }

  async function download() {
    const csv = await fetch('/api/bff/staff/customers/export.csv').then((response) => response.text());
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'customers.csv';
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-display text-4xl">Customers</h1>
        {me?.role === 'owner' ? <Button variant="secondary" onClick={download}>Export CSV</Button> : null}
      </div>
      <form onSubmit={search} className="grid gap-2 sm:grid-cols-[1fr_10rem_10rem_auto]">
        <Input name="q" placeholder="Name, phone, or email" defaultValue={query} />
        <select name="segment" defaultValue={segment} className="rounded-xl border border-line bg-white px-3 text-sm">
          <option value="">All segments</option>
          {['new', 'regular', 'loyal', 'vip', 'at_risk', 'inactive', 'lost'].map((key) => <option key={key} value={key}>{key}</option>)}
        </select>
        <select name="sort" defaultValue={sort} className="rounded-xl border border-line bg-white px-3 text-sm">
          <option value="newest">Newest</option>
          <option value="recent">Last visit</option>
          <option value="spend">Spending</option>
          <option value="name">Name</option>
        </select>
        <Button variant="secondary">Search</Button>
      </form>
      <Status loading={remote.loading} error={remote.error} />
      {remote.data && remote.data.length === 0 ? <p className="text-sm text-muted">No customers match this search. Share the registration QR from Loyalty.</p> : null}
      <div className="overflow-x-auto rounded-3xl border border-line bg-card">
        <table className="w-full min-w-[44rem] text-left text-sm">
          <thead className="text-xs uppercase tracking-[0.12em] text-muted"><tr><th className="px-4 py-3">Customer</th><th>Phone</th><th>Segment</th><th>Balance</th><th>Visits</th><th>Spent</th></tr></thead>
          <tbody>
            {remote.data?.map((customer) => (
              <tr key={customer.customer_id} className="border-t border-line">
                <td className="px-4 py-3"><Link href={`/app/customers/${customer.customer_id}`} className="font-medium">{customer.first_name} {customer.last_name}</Link></td>
                <td>{customer.phone_e164}</td>
                <td>{customer.segment_key ?? '—'}</td>
                <td>{customer.stamps_balance} stamps · {customer.points_balance} pts</td>
                <td>{customer.visits}</td>
                <td>{money(customer.spend_cents, me?.profile.currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

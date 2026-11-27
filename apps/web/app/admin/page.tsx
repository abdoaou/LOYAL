'use client';

import { FormEvent, useState } from 'react';
import { Button, Field, Input, Notice } from '@/components/ui';
import { api } from '@/lib/utils';

type Business = { id: string; name: string; slug: string; status: string; plan: string | null; created_at: string };

export default function AdminPage() {
  const [error, setError] = useState<string | null>(null);
  const [businesses, setBusinesses] = useState<Business[] | null>(null);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await api('admin', 'auth/admin/login', { method: 'POST', body: JSON.stringify({ email: form.get('email'), password: form.get('password') }) });
      setBusinesses(await api<Business[]>('admin', 'admin/businesses'));
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Admin sign-in failed.');
    }
  }

  async function status(id: string, next: 'active' | 'suspended') {
    await api('admin', `admin/businesses/${id}/status`, { method: 'POST', body: JSON.stringify({ status: next }) });
    setBusinesses(await api<Business[]>('admin', 'admin/businesses'));
  }

  return (
    <main className="mx-auto max-w-3xl px-6 py-12">
      <h1 className="font-display text-4xl">Platform</h1>
      <p className="mt-2 text-sm text-muted">Create the first admin with the API script. This page does not invent an admin account.</p>
      {businesses ? (
        <ul className="mt-6 space-y-3">
          {businesses.map((business) => (
            <li key={business.id} className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-line bg-card px-4 py-3">
              <div>
                <p className="font-medium">{business.name}</p>
                <p className="text-sm text-muted">{business.slug} · {business.status} · {business.plan ?? 'no plan'}</p>
              </div>
              <div className="flex gap-2">
                <Button variant="secondary" onClick={() => status(business.id, 'active')}>Approve</Button>
                <Button variant="danger" onClick={() => status(business.id, 'suspended')}>Suspend</Button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <form onSubmit={login} className="mt-8 max-w-md space-y-3">
          <Field label="Email"><Input name="email" type="email" required /></Field>
          <Field label="Password"><Input name="password" type="password" required /></Field>
          {error ? <Notice>{error}</Notice> : null}
          <Button>Sign in</Button>
        </form>
      )}
    </main>
  );
}

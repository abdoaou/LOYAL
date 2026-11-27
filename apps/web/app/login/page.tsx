'use client';

import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useLanguage } from '@/components/language';
import { Button, Field, Input, Notice } from '@/components/ui';
import { api } from '@/lib/utils';

type LoginResult = { selectionRequired?: boolean; businesses?: Array<{ id: string; name: string; role: string }> };

export default function LoginPage() {
  const router = useRouter();
  const { text } = useLanguage();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [choices, setChoices] = useState<Array<{ id: string; name: string; role: string }>>([]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const form = new FormData(event.currentTarget);
    try {
      const result = await api<LoginResult>('staff', 'auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: form.get('email'), password: form.get('password') }),
      });
      if (result.selectionRequired) setChoices(result.businesses ?? []);
      else router.push('/app');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Sign in failed.');
    } finally {
      setBusy(false);
    }
  }

  async function choose(businessId: string) {
    setBusy(true);
    try {
      await api('staff', 'auth/select-business', { method: 'POST', body: JSON.stringify({ businessId }) });
      router.push('/app');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not open that business.');
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-md px-6 py-16">
      <p className="text-sm uppercase tracking-[0.18em] text-copper">{text.staff}</p>
      <h1 className="mt-2 font-display text-4xl">{text.signIn}</h1>
      <form onSubmit={submit} className="mt-8 space-y-4">
        <Field label={text.email}><Input name="email" type="email" required autoComplete="username" /></Field>
        <Field label={text.password}><Input name="password" type="password" required autoComplete="current-password" /></Field>
        {error ? <Notice>{error}</Notice> : null}
        <Button disabled={busy} className="w-full">{busy ? text.checking : text.continue}</Button>
      </form>
      {choices.length > 0 ? (
        <div className="mt-6 space-y-2">
          <p className="text-sm text-muted">{text.chooseBusiness}</p>
          {choices.map((business) => (
            <button key={business.id} onClick={() => choose(business.id)} className="block w-full rounded-2xl border border-line bg-card px-4 py-3 text-left">
              <span className="font-medium">{business.name}</span>
              <span className="ml-2 text-sm text-muted">{business.role}</span>
            </button>
          ))}
        </div>
      ) : null}
      <p className="mt-6 text-sm text-muted">{text.newBusiness} <Link href="/register" className="text-copper">{text.createAccount}</Link></p>
    </main>
  );
}

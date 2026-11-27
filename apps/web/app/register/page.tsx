'use client';

import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useLanguage } from '@/components/language';
import { Button, Field, Input, Notice } from '@/components/ui';
import { api } from '@/lib/utils';

const categories = ['coffee_shop', 'cafe', 'restaurant', 'bakery', 'barbershop', 'gym', 'retail', 'beauty', 'other'] as const;

export default function RegisterPage() {
  const router = useRouter();
  const { text } = useLanguage();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const form = new FormData(event.currentTarget);
    try {
      await api('staff', 'auth/register', {
        method: 'POST',
        body: JSON.stringify({
          businessName: form.get('businessName'),
          category: form.get('category'),
          country: String(form.get('country') || 'US').toUpperCase(),
          timezone: form.get('timezone'),
          currency: String(form.get('currency') || 'USD').toUpperCase(),
          email: form.get('email'),
          password: form.get('password'),
          firstName: form.get('firstName'),
          lastName: form.get('lastName'),
        }),
      });
      router.push('/app');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Registration failed.');
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-lg px-6 py-16">
      <h1 className="font-display text-4xl">{text.openBusiness}</h1>
      <p className="mt-2 text-sm text-muted">{text.registerNote}</p>
      <form onSubmit={submit} className="mt-8 grid gap-4 sm:grid-cols-2">
        <Field label={text.businessName}><Input name="businessName" required minLength={2} /></Field>
        <Field label={text.category}>
          <select name="category" className="w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm">
            {categories.map((category) => <option key={category} value={category}>{text.categories[category]}</option>)}
          </select>
        </Field>
        <Field label={text.firstName}><Input name="firstName" required /></Field>
        <Field label={text.lastName}><Input name="lastName" required /></Field>
        <Field label={text.email}><Input name="email" type="email" required /></Field>
        <Field label={text.password}><Input name="password" type="password" required minLength={10} /></Field>
        <Field label={text.country}><Input name="country" defaultValue="US" maxLength={2} required /></Field>
        <Field label={text.currency}><Input name="currency" defaultValue="USD" maxLength={3} required /></Field>
        <div className="sm:col-span-2">
          <Field label={text.timezone}><Input name="timezone" defaultValue="America/New_York" required /></Field>
        </div>
        {error ? <div className="sm:col-span-2"><Notice>{error}</Notice></div> : null}
        <div className="sm:col-span-2"><Button disabled={busy} className="w-full">{busy ? text.creating : text.createBusiness}</Button></div>
      </form>
      <p className="mt-6 text-sm text-muted">{text.alreadyRegistered} <Link href="/login" className="text-copper">{text.signIn}</Link></p>
    </main>
  );
}

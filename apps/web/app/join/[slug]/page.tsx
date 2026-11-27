'use client';

import { FormEvent, use, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Field, Input, Notice } from '@/components/ui';
import { api } from '@/lib/utils';
import { Status, useRemote } from '@/components/remote';

type PublicBusiness = {
  name: string;
  status: string;
  phoneVerificationRequired: boolean;
  currency: string;
  program: { type: string; stampsRequired: number | null; rewardName: string | null; pointsPerCurrencyUnit: number | null } | null;
};

export default function JoinPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const router = useRouter();
  const remote = useRemote<PublicBusiness>(`public/businesses/${slug}`, 'public');
  const [error, setError] = useState<string | null>(null);
  const [codeHint, setCodeHint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function sendCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const phone = String(new FormData(event.currentTarget).get('phone') || '');
    try {
      const result = await api<{ sent: boolean; devCode?: string }>(`public`, `public/businesses/${slug}/verification`, { method: 'POST', body: JSON.stringify({ phone }) });
      setCodeHint(result.devCode ? `Development code: ${result.devCode}` : 'A code was sent.');
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The code was not sent.');
    }
  }

  async function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    const form = new FormData(event.currentTarget);
    if (form.get('terms') !== 'on') {
      setError('Accept the terms to create a card.');
      setBusy(false);
      return;
    }
    try {
      const result = await api<{ cardToken: string }>(`public`, `public/businesses/${slug}/register`, {
        method: 'POST',
        body: JSON.stringify({
          firstName: form.get('firstName'),
          lastName: form.get('lastName'),
          phone: form.get('phone'),
          email: String(form.get('email') || '') || undefined,
          birthday: String(form.get('birthday') || '') || undefined,
          marketingOptIn: form.get('marketing') === 'on',
          acceptedTerms: true,
          code: String(form.get('code') || '') || undefined,
        }),
      });
      router.push(`/c/${result.cardToken}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Registration failed.');
      setBusy(false);
    }
  }

  const business = remote.data;
  return (
    <main className="mx-auto max-w-md px-5 py-10">
      <Status loading={remote.loading} error={remote.error} />
      {business ? (
        <>
          <p className="text-sm uppercase tracking-[0.18em] text-copper">{business.name}</p>
          <h1 className="mt-2 font-display text-4xl">Join the card</h1>
          <p className="mt-3 text-sm text-muted">
            {business.program
              ? business.program.type === 'stamps'
                ? `${business.program.stampsRequired} stamps unlock ${business.program.rewardName}.`
                : `${business.program.pointsPerCurrencyUnit} points per ${business.currency}.`
              : 'This business has not published a loyalty program yet.'}
          </p>
          {business.phoneVerificationRequired ? (
            <form onSubmit={sendCode} className="mt-6 flex gap-2">
              <Input name="phone" placeholder="+1 555 0100" required />
              <Button type="submit" variant="secondary">Code</Button>
            </form>
          ) : null}
          {codeHint ? <p className="mt-2 text-sm">{codeHint}</p> : null}
          <form onSubmit={register} className="mt-6 space-y-3">
            <Field label="First name"><Input name="firstName" required /></Field>
            <Field label="Last name"><Input name="lastName" required /></Field>
            <Field label="Phone"><Input name="phone" required placeholder="+1 555 0100" /></Field>
            <Field label="Email, optional"><Input name="email" type="email" /></Field>
            <Field label="Birthday, optional"><Input name="birthday" type="date" /></Field>
            {business.phoneVerificationRequired ? <Field label="Verification code"><Input name="code" inputMode="numeric" pattern="\d{6}" /></Field> : null}
            <label className="flex items-start gap-2 text-sm"><input name="marketing" type="checkbox" /> Send me offers from this business. I can opt out later.</label>
            <label className="flex items-start gap-2 text-sm"><input name="terms" type="checkbox" /> I agree to the loyalty terms and privacy notice for this business.</label>
            {error ? <Notice>{error}</Notice> : null}
            <Button disabled={busy || business.status !== 'active'} className="w-full">{busy ? 'Creating the card…' : 'Create my card'}</Button>
          </form>
        </>
      ) : null}
    </main>
  );
}

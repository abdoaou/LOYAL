'use client';

import { FormEvent, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Status, useRemote } from '@/components/remote';
import { Button, Field, Input, Notice } from '@/components/ui';
import { api } from '@/lib/utils';
import { useStaff } from '@/components/shell';

type Program = {
  id: string;
  name: string;
  type: 'stamps' | 'points';
  stamps_required: number | null;
  stamps_per_purchase: number;
  min_purchase_cents: number;
  points_per_currency_unit: string | null;
  points_expiry_days: number | null;
  reward_name: string | null;
} | null;

export default function LoyaltyPage() {
  const me = useStaff();
  const remote = useRemote<Program>('loyalty/program');
  const [error, setError] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const program = remote.data;

  useEffect(() => {
    if (!me?.profile.slug || typeof window === 'undefined') return;
    QRCode.toDataURL(`${window.location.origin}/join/${me.profile.slug}`, { margin: 1, width: 280 }).then(setQr).catch(() => setQr(null));
  }, [me?.profile.slug]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const form = new FormData(event.currentTarget);
    const type = String(form.get('type'));
    try {
      await api('staff', 'loyalty/program', {
        method: 'POST',
        body: JSON.stringify({
          name: form.get('name'),
          type,
          stampsRequired: type === 'stamps' ? Number(form.get('stampsRequired')) : undefined,
          stampsPerPurchase: Number(form.get('stampsPerPurchase') || 1),
          minPurchaseCents: Math.round(Number(form.get('minPurchase') || 0) * 100),
          pointsPerCurrencyUnit: type === 'points' ? Number(form.get('rate')) : undefined,
          pointsExpiryDays: form.get('expiry') ? Number(form.get('expiry')) : null,
          rewardName: String(form.get('rewardName') || '') || undefined,
        }),
      });
      remote.reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The program was not saved.');
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
      <section>
        <h1 className="font-display text-4xl">Loyalty program</h1>
        <Status loading={remote.loading} error={remote.error} />
        <form onSubmit={save} className="mt-6 grid gap-4 sm:grid-cols-2">
          <Field label="Name"><Input name="name" required defaultValue={program?.name ?? 'House card'} /></Field>
          <Field label="Type">
            <select name="type" defaultValue={program?.type ?? 'stamps'} className="w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm">
              <option value="stamps">Stamps</option>
              <option value="points">Points</option>
            </select>
          </Field>
          <Field label="Stamps for a reward"><Input name="stampsRequired" type="number" min={2} defaultValue={program?.stamps_required ?? 9} /></Field>
          <Field label="Reward name"><Input name="rewardName" defaultValue={program?.reward_name ?? 'Free coffee'} /></Field>
          <Field label="Stamps per qualifying purchase"><Input name="stampsPerPurchase" type="number" min={1} defaultValue={program?.stamps_per_purchase ?? 1} /></Field>
          <Field label="Minimum purchase"><Input name="minPurchase" type="number" min={0} step="0.01" defaultValue={(program?.min_purchase_cents ?? 0) / 100} /></Field>
          <Field label="Points per currency unit"><Input name="rate" type="number" min={0} step="0.1" defaultValue={program?.points_per_currency_unit ?? 1} /></Field>
          <Field label="Points expire after days"><Input name="expiry" type="number" min={7} defaultValue={program?.points_expiry_days ?? ''} /></Field>
          {error ? <div className="sm:col-span-2"><Notice>{error}</Notice></div> : null}
          {me?.role === 'owner' ? <div className="sm:col-span-2"><Button>Save program</Button></div> : <p className="text-sm text-muted sm:col-span-2">Only the owner can change the program.</p>}
        </form>
      </section>
      <section className="rounded-3xl bg-espresso p-6 text-[#f6efe6]">
        <h2 className="font-display text-3xl">Registration QR</h2>
        <p className="mt-2 text-sm text-[#d7b7a6]">Customers open {me ? `/join/${me.profile.slug}` : 'the join page'}. The code contains the page address, not a customer record.</p>
        {qr ? <img src={qr} alt="Registration QR code" className="mt-6 rounded-2xl bg-white p-3" /> : <p className="mt-6 text-sm">Preparing the code…</p>}
      </section>
    </div>
  );
}

'use client';

import { FormEvent, use, useState } from 'react';
import QRCode from 'qrcode';
import { useEffect } from 'react';
import { Button, Field, Input, Notice } from '@/components/ui';
import { Status, useRemote } from '@/components/remote';
import { api, money } from '@/lib/utils';

type CardPayload = {
  card: {
    first_name: string;
    business_name: string;
    accent_color: string;
    currency: string;
    program_type: 'stamps' | 'points' | null;
    stamps_required: number | null;
    reward_name: string | null;
    points_balance: number;
    stamps_balance: number;
  } | null;
  history: Array<{ id: string; type: string; amount_cents: number; created_at: string; status: string; points_delta: number | null; stamps_delta: number | null }>;
  rewards: Array<{ id: string; name: string; cost_points: number | null; cost_stamps: number | null }>;
  offers: Array<{ title: string | null; body: string }>;
  wallet: { apple: string; google: string };
};

export default function CardPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const remote = useRemote<CardPayload>(`public/cards/${token}`, 'public');
  const [qr, setQr] = useState<string | null>(null);
  const [profile, setProfile] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const card = remote.data?.card;

  useEffect(() => {
    QRCode.toDataURL(token, { margin: 1, width: 220 }).then(setQr).catch(() => setQr(null));
  }, [token]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await api('customer', 'auth/customer/exchange', { method: 'POST', body: JSON.stringify({ cardToken: token }) });
      await api('customer', 'me', {
        method: 'PATCH',
        body: JSON.stringify({
          firstName: form.get('firstName'),
          lastName: form.get('lastName'),
          email: String(form.get('email') || '') || null,
          birthday: String(form.get('birthday') || '') || null,
          marketingOptIn: form.get('marketing') === 'on',
          locationOptIn: form.get('location') === 'on',
        }),
      });
      setProfile('Profile saved for this business.');
      setError(null);
      remote.reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The profile was not saved.');
    }
  }

  async function remove() {
    if (!confirm('Anonymize your profile at this business? The ledger of past purchases stays.')) return;
    try {
      await api('customer', 'auth/customer/exchange', { method: 'POST', body: JSON.stringify({ cardToken: token }) });
      await api('customer', 'me/delete', { method: 'POST' });
      setProfile('The profile was anonymized.');
      remote.reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The deletion request failed.');
    }
  }

  const stamps = card?.stamps_required ?? 0;
  return (
    <main className="mx-auto max-w-md px-5 py-8">
      <Status loading={remote.loading} error={remote.error} />
      {card ? (
        <article className="rounded-[2rem] p-6 text-[#f6efe6]" style={{ background: card.accent_color || '#2a1c14' }}>
          <p className="text-sm uppercase tracking-[0.16em] opacity-80">{card.business_name}</p>
          <h1 className="mt-4 font-display text-4xl">{card.first_name}</h1>
          {card.program_type === 'stamps' ? (
            <>
              <div className="mt-6 grid grid-cols-5 gap-2">
                {Array.from({ length: Math.max(stamps, card.stamps_balance) }, (_, index) => (
                  <span key={index} className={`aspect-square rounded-full border ${index < card.stamps_balance ? 'border-transparent bg-[#f6efe6]' : 'border-white/40'}`} />
                ))}
              </div>
              <p className="mt-4 text-sm">{card.stamps_balance} of {stamps} stamps{card.reward_name ? ` toward ${card.reward_name}` : ''}</p>
            </>
          ) : (
            <p className="mt-6 font-display text-5xl">{card.points_balance}<span className="ml-2 text-lg">points</span></p>
          )}
          {qr ? <img src={qr} alt="Loyalty card code" className="mt-6 rounded-2xl bg-white p-3" /> : null}
          <p className="mt-3 text-xs opacity-75">Show this code at the counter. It does not contain your name or phone number.</p>
        </article>
      ) : null}
      {remote.data?.offers.length ? (
        <section className="mt-6 space-y-2">
          {remote.data.offers.map((offer, index) => (
            <article key={index} className="rounded-3xl border border-line bg-card p-4">
              <h2 className="font-medium">{offer.title ?? 'Offer'}</h2>
              <p className="text-sm text-muted">{offer.body}</p>
            </article>
          ))}
        </section>
      ) : null}
      <section className="mt-6">
        <h2 className="font-display text-2xl">Rewards</h2>
        <ul className="mt-2 space-y-2 text-sm">{remote.data?.rewards.map((reward) => <li key={reward.id}>{reward.name} · {reward.cost_stamps ? `${reward.cost_stamps} stamps` : `${reward.cost_points} points`}</li>)}</ul>
      </section>
      <section className="mt-6">
        <h2 className="font-display text-2xl">History</h2>
        <ul className="mt-2 space-y-2 text-sm">
          {remote.data?.history.map((item) => (
            <li key={item.id} className="flex justify-between"><span>{item.type} · {item.status}</span><span>{money(item.amount_cents, card?.currency)} · {item.stamps_delta ?? 0} stamps</span></li>
          ))}
        </ul>
      </section>
      <section className="mt-6 rounded-3xl border border-line bg-card p-4">
        <h2 className="font-display text-2xl">Your details</h2>
        <p className="mt-1 text-xs text-muted">Wallet passes: Apple {remote.data?.wallet.apple}, Google {remote.data?.wallet.google}. The card above works either way.</p>
        <form onSubmit={save} className="mt-3 space-y-3">
          <Field label="First name"><Input name="firstName" defaultValue={card?.first_name} required /></Field>
          <Field label="Last name"><Input name="lastName" required /></Field>
          <Field label="Email"><Input name="email" type="email" /></Field>
          <Field label="Birthday"><Input name="birthday" type="date" /></Field>
          <label className="flex items-center gap-2 text-sm"><input name="marketing" type="checkbox" /> Marketing messages</label>
          <label className="flex items-center gap-2 text-sm"><input name="location" type="checkbox" /> Allow this business to store a location preference</label>
          {error ? <Notice>{error}</Notice> : null}
          {profile ? <Notice tone="info">{profile}</Notice> : null}
          <Button className="w-full">Save</Button>
        </form>
        <Button variant="danger" className="mt-3 w-full" onClick={remove}>Request deletion</Button>
      </section>
    </main>
  );
}

'use client';

import { FormEvent, useRef, useState } from 'react';
import { Status, useRemote } from '@/components/remote';
import { Button, Field, Input, Notice } from '@/components/ui';
import { api, money } from '@/lib/utils';
import { useStaff } from '@/components/shell';

type Transaction = { id: string; type: string; status: string; amount_cents: number; first_name: string; last_name: string; created_at: string; currency: string };
type Reward = { id: string; name: string; cost_points: number | null; cost_stamps: number | null; active: boolean };

export default function TransactionsPage() {
  const me = useStaff();
  const remote = useRemote<Transaction[]>('loyalty/transactions');
  const rewards = useRemote<Reward[]>('rewards');
  const video = useRef<HTMLVideoElement>(null);
  const [token, setToken] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function scan() {
    setError(null);
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }).catch(() => null);
    if (!stream || !video.current) {
      setError('The camera is unavailable. Paste the card code instead.');
      return;
    }
    video.current.srcObject = stream;
    await video.current.play();
    const Detector = (window as Window & { BarcodeDetector?: new (options: { formats: string[] }) => { detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue: string }>> } }).BarcodeDetector;
    if (!Detector) {
      stream.getTracks().forEach((track) => track.stop());
      setError('This browser cannot read QR codes. Paste the card code.');
      return;
    }
    const detector = new Detector({ formats: ['qr_code'] });
    const read = async () => {
      if (!video.current) return;
      const found = await detector.detect(video.current).catch(() => []);
      const value = found[0]?.rawValue;
      if (value) {
        setToken(value);
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      requestAnimationFrame(() => void read());
    };
    void read();
  }

  async function purchase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const form = new FormData(event.currentTarget);
    try {
      const result = await api<{ pointsDelta?: number; stampsDelta?: number; duplicate?: boolean }>('staff', 'loyalty/transactions', {
        method: 'POST',
        body: JSON.stringify({
          cardToken: token,
          amountCents: Math.round(Number(form.get('amount')) * 100),
          idempotencyKey: crypto.randomUUID(),
          source: 'manual',
          note: String(form.get('note') || '') || undefined,
          acknowledgeRapidRepeat: form.get('repeat') === 'on',
        }),
      });
      setMessage(result.duplicate ? 'That purchase was already recorded.' : `Saved. Earned ${result.stampsDelta ?? 0} stamps and ${result.pointsDelta ?? 0} points.`);
      remote.reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The purchase was not saved.');
    } finally {
      setBusy(false);
    }
  }

  async function redeem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const rewardId = String(new FormData(event.currentTarget).get('rewardId'));
    try {
      await api('staff', 'loyalty/redeem', { method: 'POST', body: JSON.stringify({ cardToken: token, rewardId, idempotencyKey: crypto.randomUUID() }) });
      setMessage('Reward redeemed.');
      remote.reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The reward was not redeemed.');
    }
  }

  async function reverse(id: string) {
    try {
      await api('staff', `loyalty/transactions/${id}/reverse`, { method: 'POST', body: JSON.stringify({ idempotencyKey: crypto.randomUUID() }) });
      setMessage('The purchase was reversed in the ledger.');
      remote.reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The reversal failed.');
    }
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[22rem_1fr]">
      <section className="space-y-4">
        <h1 className="font-display text-4xl">Purchases</h1>
        <video ref={video} muted playsInline className="hidden aspect-square w-full rounded-3xl bg-black [&:not([srcObject])]:hidden" />
        <Button variant="secondary" onClick={scan}>Scan customer QR</Button>
        <Field label="Card code or URL"><Input value={token} onChange={(event) => setToken(event.target.value)} placeholder="Paste the code from the card" /></Field>
        <form onSubmit={purchase} className="space-y-3 rounded-3xl border border-line bg-card p-4">
          <Field label={`Amount (${me?.profile.currency ?? 'USD'})`}><Input name="amount" type="number" min={0} step="0.01" required /></Field>
          <Field label="Note"><Input name="note" maxLength={200} /></Field>
          <label className="flex items-center gap-2 text-sm"><input name="repeat" type="checkbox" /> Allow a repeat of the same amount within 20 seconds</label>
          <Button disabled={busy || token.length < 8}>Record purchase</Button>
        </form>
        <form onSubmit={redeem} className="space-y-3 rounded-3xl border border-line bg-card p-4">
          <Field label="Reward">
            <select name="rewardId" className="w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm" required>
              {(rewards.data ?? []).filter((reward) => reward.active).map((reward) => <option key={reward.id} value={reward.id}>{reward.name}</option>)}
            </select>
          </Field>
          <Button variant="secondary" disabled={token.length < 8}>Redeem</Button>
        </form>
        {error ? <Notice>{error}</Notice> : null}
        {message ? <Notice tone="info">{message}</Notice> : null}
      </section>
      <section>
        <h2 className="font-display text-2xl">Recent transactions</h2>
        <Status loading={remote.loading} error={remote.error} />
        <ul className="mt-4 space-y-2">
          {remote.data?.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-card px-4 py-3 text-sm">
              <span>{item.first_name} {item.last_name} · {item.type} · {item.status}</span>
              <span>{money(item.amount_cents, item.currency)} · {item.created_at.slice(0, 16).replace('T', ' ')}</span>
              {item.type === 'purchase' && item.status === 'completed' ? <Button variant="ghost" onClick={() => reverse(item.id)}>Reverse</Button> : null}
            </li>
          ))}
        </ul>
        {remote.data?.length === 0 ? <p className="mt-4 text-sm text-muted">No transactions yet.</p> : null}
      </section>
    </div>
  );
}

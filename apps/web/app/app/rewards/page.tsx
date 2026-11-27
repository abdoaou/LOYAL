'use client';

import { FormEvent, useState } from 'react';
import { Status, useRemote } from '@/components/remote';
import { Button, Field, Input, Notice } from '@/components/ui';
import { api } from '@/lib/utils';
import { useStaff } from '@/components/shell';

type Reward = { id: string; name: string; description: string | null; cost_points: number | null; cost_stamps: number | null; active: boolean };

export default function RewardsPage() {
  const me = useStaff();
  const remote = useRemote<Reward[]>('rewards');
  const [error, setError] = useState<string | null>(null);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const form = new FormData(event.currentTarget);
    try {
      await api('staff', 'rewards', {
        method: 'POST',
        body: JSON.stringify({
          name: form.get('name'),
          description: String(form.get('description') || '') || undefined,
          costPoints: form.get('costPoints') ? Number(form.get('costPoints')) : undefined,
          costStamps: form.get('costStamps') ? Number(form.get('costStamps')) : undefined,
        }),
      });
      event.currentTarget.reset();
      remote.reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The reward was not created.');
    }
  }

  return (
    <div className="space-y-6">
      <h1 className="font-display text-4xl">Rewards</h1>
      <Status loading={remote.loading} error={remote.error} />
      <ul className="grid gap-3 md:grid-cols-2">
        {remote.data?.map((reward) => (
          <li key={reward.id} className="rounded-3xl border border-line bg-card p-4">
            <p className="font-medium">{reward.name}</p>
            <p className="text-sm text-muted">{reward.cost_stamps ? `${reward.cost_stamps} stamps` : ''} {reward.cost_points ? `${reward.cost_points} points` : ''}</p>
            {reward.description ? <p className="mt-2 text-sm">{reward.description}</p> : null}
          </li>
        ))}
      </ul>
      {remote.data?.length === 0 ? <p className="text-sm text-muted">No rewards yet. A stamp program creates its reward when you save it.</p> : null}
      {me?.role === 'owner' ? (
        <form onSubmit={create} className="grid max-w-xl gap-3">
          <Field label="Name"><Input name="name" required /></Field>
          <Field label="Description"><Input name="description" /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Stamp cost"><Input name="costStamps" type="number" min={1} /></Field>
            <Field label="Point cost"><Input name="costPoints" type="number" min={1} /></Field>
          </div>
          {error ? <Notice>{error}</Notice> : null}
          <Button className="w-fit">Add reward</Button>
        </form>
      ) : null}
    </div>
  );
}

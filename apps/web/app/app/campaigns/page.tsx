'use client';

import { FormEvent, useState } from 'react';
import { Status, useRemote } from '@/components/remote';
import { Button, Field, Input, Notice, TextArea } from '@/components/ui';
import { api } from '@/lib/utils';

type Campaign = { id: string; name: string; channel: string; status: string; segment_key: string | null; body: string; show_on_card: boolean };

export default function CampaignsPage() {
  const remote = useRemote<Campaign[]>('campaigns');
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const form = new FormData(event.currentTarget);
    try {
      await api('staff', 'campaigns', {
        method: 'POST',
        body: JSON.stringify({
          name: form.get('name'),
          channel: form.get('channel'),
          segmentKey: form.get('segment') || null,
          body: form.get('body'),
          publicTitle: String(form.get('publicTitle') || '') || undefined,
          showOnCard: form.get('showOnCard') === 'on',
          externalTemplateName: String(form.get('template') || '') || undefined,
        }),
      });
      event.currentTarget.reset();
      remote.reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The campaign was not saved.');
    }
  }

  async function act(id: string, action: 'approve' | 'preview' | 'launch') {
    setError(null);
    try {
      const result = await api<{ previews?: Array<{ firstName: string; body: string }> }>(`staff`, `campaigns/${id}/${action}`, { method: 'POST' });
      if (result.previews) setPreview(result.previews.map((item) => `${item.firstName}: ${item.body}`).join('\n') || 'No matching customers to preview.');
      else remote.reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'That action failed.');
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
      <div>
        <h1 className="font-display text-4xl">Campaigns</h1>
        <Status loading={remote.loading} error={remote.error} />
        <ul className="mt-4 space-y-3">
          {remote.data?.map((campaign) => (
            <li key={campaign.id} className="rounded-3xl border border-line bg-card p-4">
              <p className="font-medium">{campaign.name}</p>
              <p className="text-sm text-muted">{campaign.channel} · {campaign.status} · {campaign.segment_key ?? 'all segments'}</p>
              <p className="mt-2 text-sm">{campaign.body}</p>
              <div className="mt-3 flex gap-2">
                <Button variant="secondary" onClick={() => act(campaign.id, 'preview')}>Preview</Button>
                <Button variant="secondary" onClick={() => act(campaign.id, 'approve')}>Approve</Button>
                <Button onClick={() => act(campaign.id, 'launch')}>Launch</Button>
              </div>
            </li>
          ))}
        </ul>
        {preview ? <pre className="mt-4 whitespace-pre-wrap rounded-2xl bg-[#f6efe4] p-4 text-sm">{preview}</pre> : null}
      </div>
      <form onSubmit={create} className="space-y-3">
        <Field label="Name"><Input name="name" required /></Field>
        <Field label="Channel">
          <select name="channel" className="w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm"><option value="email">Email</option><option value="whatsapp">WhatsApp template</option></select>
        </Field>
        <Field label="Segment">
          <select name="segment" className="w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm">
            <option value="">Everyone with consent</option>
            {['new', 'regular', 'loyal', 'vip', 'at_risk', 'inactive', 'lost'].map((key) => <option key={key}>{key}</option>)}
          </select>
        </Field>
        <Field label="Message"><TextArea name="body" required placeholder="Hi {{first_name}}, you have {{stamps_balance}} stamps at {{business_name}}." /></Field>
        <Field label="Card title, optional"><Input name="publicTitle" /></Field>
        <label className="flex items-center gap-2 text-sm"><input name="showOnCard" type="checkbox" /> Show this offer on the loyalty card after launch</label>
        <Field label="WhatsApp template name, if that channel"><Input name="template" /></Field>
        {error ? <Notice>{error}</Notice> : null}
        <Button>Save draft</Button>
      </form>
    </div>
  );
}

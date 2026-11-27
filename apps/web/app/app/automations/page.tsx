'use client';

import { FormEvent, useState } from 'react';
import { Status, useRemote } from '@/components/remote';
import { Button, Field, Input, Notice, TextArea } from '@/components/ui';
import { api } from '@/lib/utils';

type Rule = { id: string; name: string; trigger_type: string; channel: string; body: string; enabled: boolean; external_template_name: string | null };

export default function AutomationsPage() {
  const remote = useRemote<Rule[]>('automations');
  const [error, setError] = useState<string | null>(null);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await api('staff', 'automations', {
        method: 'POST',
        body: JSON.stringify({
          name: form.get('name'),
          triggerType: form.get('triggerType'),
          channel: form.get('channel'),
          body: form.get('body'),
          externalTemplateName: String(form.get('template') || '') || undefined,
          enabled: false,
        }),
      });
      event.currentTarget.reset();
      remote.reload();
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The automation was not saved.');
    }
  }

  async function toggle(rule: Rule) {
    try {
      await api('staff', `automations/${rule.id}`, { method: 'PATCH', body: JSON.stringify({ enabled: !rule.enabled }) });
      remote.reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The automation was not updated.');
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div>
        <h1 className="font-display text-4xl">Automations</h1>
        <p className="mt-2 text-sm text-muted">Rules stay off until you enable them. Marketing messages are skipped when the customer has not opted in.</p>
        <Status loading={remote.loading} error={remote.error} />
        <ul className="mt-4 space-y-3">
          {remote.data?.map((rule) => (
            <li key={rule.id} className="rounded-3xl border border-line bg-card p-4">
              <div className="flex items-center justify-between gap-3">
                <p className="font-medium">{rule.name}</p>
                <Button variant="secondary" onClick={() => toggle(rule)}>{rule.enabled ? 'Disable' : 'Enable'}</Button>
              </div>
              <p className="mt-1 text-sm text-muted">{rule.trigger_type} · {rule.channel} · {rule.enabled ? 'enabled' : 'disabled'}</p>
              <p className="mt-2 text-sm">{rule.body}</p>
            </li>
          ))}
        </ul>
      </div>
      <form onSubmit={create} className="space-y-3">
        <Field label="Name"><Input name="name" required /></Field>
        <Field label="Trigger">
          <select name="triggerType" className="w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm">
            {['new_registration', 'birthday', 'inactive_14', 'inactive_30', 'reward_unlocked', 'vip'].map((trigger) => <option key={trigger}>{trigger}</option>)}
          </select>
        </Field>
        <Field label="Channel">
          <select name="channel" className="w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm"><option value="email">Email</option><option value="whatsapp">WhatsApp</option></select>
        </Field>
        <Field label="Message"><TextArea name="body" required placeholder="Hi {{first_name}}, welcome to {{business_name}}." /></Field>
        <Field label="Approved WhatsApp template name"><Input name="template" /></Field>
        {error ? <Notice>{error}</Notice> : null}
        <Button>Save disabled rule</Button>
      </form>
    </div>
  );
}

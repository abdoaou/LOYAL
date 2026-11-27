'use client';

import { FormEvent, useState } from 'react';
import { Status, useRemote } from '@/components/remote';
import { Button, Field, Input, Notice } from '@/components/ui';
import { api } from '@/lib/utils';

type Integrations = {
  saved: Array<{ provider: string; status: string; public_config: Record<string, string>; has_secret: boolean; last_error: string | null }>;
  platform: Record<string, string | boolean>;
  wallets: { apple: string; google: string; note?: string };
};

export default function IntegrationsPage() {
  const remote = useRemote<Integrations>('integrations');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const whatsapp = remote.data?.saved.find((item) => item.provider === 'whatsapp');

  async function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaved(false);
    const form = new FormData(event.currentTarget);
    try {
      await api('staff', 'integrations/whatsapp', {
        method: 'PUT',
        body: JSON.stringify({
          phoneNumberId: form.get('phoneNumberId'),
          businessAccountId: form.get('businessAccountId'),
          accessToken: form.get('accessToken'),
          language: form.get('language') || 'en',
        }),
      });
      setError(null);
      setSaved(true);
      remote.reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'WhatsApp was not saved.');
    }
  }

  const platform = remote.data?.platform;
  return (
    <div className="space-y-6">
      <h1 className="font-display text-4xl">Integrations</h1>
      <Status loading={remote.loading} error={remote.error} />
      {platform ? (
        <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Object.entries(platform).map(([key, value]) => (
            <div key={key} className="rounded-3xl border border-line bg-card p-4">
              <dt className="text-xs uppercase tracking-[0.14em] text-muted">{key}</dt>
              <dd className="mt-1 font-medium">{String(value)}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <section className="rounded-3xl border border-line bg-card p-5">
        <h2 className="font-display text-2xl">WhatsApp Cloud API</h2>
        <p className="mt-2 text-sm text-muted">
          {whatsapp ? `Saved as ${whatsapp.status}. The access token stays on the server${whatsapp.has_secret ? '' : ''}.` : 'Not connected. Messages stay queued or fail with whatsapp_not_configured until a token and an approved template are present.'}
          {' '}Sends use an approved template with one text variable. Browser automation is not used.
        </p>
        <form onSubmit={connect} className="mt-4 grid gap-3 sm:grid-cols-2">
          <Field label="Phone number ID"><Input name="phoneNumberId" required minLength={4} defaultValue={whatsapp?.public_config?.phoneNumberId} /></Field>
          <Field label="Business account ID"><Input name="businessAccountId" required minLength={4} defaultValue={whatsapp?.public_config?.businessAccountId} /></Field>
          <Field label="Access token"><Input name="accessToken" type="password" required minLength={10} autoComplete="off" /></Field>
          <Field label="Language"><Input name="language" defaultValue={whatsapp?.public_config?.language ?? 'en'} /></Field>
          {error ? <div className="sm:col-span-2"><Notice>{error}</Notice></div> : null}
          {saved ? <p className="text-sm text-moss sm:col-span-2">Credentials stored. Delivery still depends on Meta approving the template.</p> : null}
          <div className="sm:col-span-2"><Button>Save WhatsApp credentials</Button></div>
        </form>
      </section>
      <section className="rounded-3xl border border-line bg-card p-5">
        <h2 className="font-display text-2xl">Wallet passes</h2>
        <p className="mt-2 text-sm text-muted">Apple: {remote.data?.wallets.apple ?? 'unknown'}. Google: {remote.data?.wallets.google ?? 'unknown'}. The web loyalty card works without either certificate.</p>
      </section>
    </div>
  );
}

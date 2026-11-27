'use client';

import { FormEvent, useState } from 'react';
import { Status, useRemote } from '@/components/remote';
import { Button, Field, Input, Notice } from '@/components/ui';
import { api } from '@/lib/utils';

type Business = { name: string; slug: string; timezone: string; accent_color: string; phone_verification_required: boolean; currency: string; country: string };
type Location = { id: string; name: string; address: string | null; latitude: number | null; longitude: number | null };
type Audit = { id: string; action: string; actor_type: string; created_at: string };

export default function SettingsPage() {
  const business = useRemote<Business>('businesses/current');
  const locations = useRemote<Location[]>('locations');
  const audit = useRemote<Audit[]>('audit');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await api('staff', 'businesses/current', {
        method: 'PATCH',
        body: JSON.stringify({
          name: form.get('name'),
          accentColor: form.get('accentColor'),
          timezone: form.get('timezone'),
          phoneVerificationRequired: form.get('phoneVerification') === 'on',
        }),
      });
      setSaved(true);
      setError(null);
      business.reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Settings were not saved.');
    }
  }

  async function addLocation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const latitude = form.get('latitude');
    const longitude = form.get('longitude');
    try {
      await api('staff', 'locations', {
        method: 'POST',
        body: JSON.stringify({
          name: form.get('locationName'),
          address: String(form.get('address') || '') || undefined,
          latitude: latitude ? Number(latitude) : undefined,
          longitude: longitude ? Number(longitude) : undefined,
          isPrimary: form.get('primary') === 'on',
        }),
      });
      event.currentTarget.reset();
      locations.reload();
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The location was not saved.');
    }
  }

  const current = business.data;
  return (
    <div className="space-y-6">
      <h1 className="font-display text-4xl">Settings</h1>
      <Status loading={business.loading} error={business.error} />
      {current ? (
        <form onSubmit={save} className="grid max-w-xl gap-3">
          <p className="text-sm text-muted">Join link: /join/{current.slug} · {current.country} · {current.currency}</p>
          <Field label="Business name"><Input name="name" defaultValue={current.name} required /></Field>
          <Field label="Accent"><Input name="accentColor" defaultValue={current.accent_color} pattern="#[0-9a-fA-F]{6}" /></Field>
          <Field label="Timezone"><Input name="timezone" defaultValue={current.timezone} required /></Field>
          <label className="flex items-center gap-2 text-sm"><input name="phoneVerification" type="checkbox" defaultChecked={current.phone_verification_required} /> Require a phone code before registration</label>
          <p className="text-xs text-muted">Phone codes use the console logger in local development. Production needs an SMS provider.</p>
          {saved ? <p className="text-sm text-moss">Saved.</p> : null}
          {error ? <Notice>{error}</Notice> : null}
          <Button className="w-fit">Save settings</Button>
        </form>
      ) : null}
      <section className="max-w-xl">
        <h2 className="font-display text-2xl">Locations</h2>
        <p className="mt-2 text-sm text-muted">Coordinates are for wallet relevance and future native geofencing. This website does not track customers in the background.</p>
        <ul className="mt-3 space-y-2 text-sm">{locations.data?.map((location) => <li key={location.id}>{location.name} · {location.address ?? 'No address'} · {location.latitude ?? '—'}</li>)}</ul>
        <form onSubmit={addLocation} className="mt-4 grid gap-3">
          <Field label="Name"><Input name="locationName" required /></Field>
          <Field label="Address"><Input name="address" /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Latitude"><Input name="latitude" type="number" step="any" /></Field>
            <Field label="Longitude"><Input name="longitude" type="number" step="any" /></Field>
          </div>
          <label className="flex items-center gap-2 text-sm"><input name="primary" type="checkbox" /> Primary location</label>
          <Button variant="secondary" className="w-fit">Add location</Button>
        </form>
      </section>
      <section>
        <h2 className="font-display text-2xl">Recent activity</h2>
        <ul className="mt-3 space-y-1 text-sm">{audit.data?.map((item) => <li key={item.id}>{item.created_at.slice(0, 16).replace('T', ' ')} · {item.actor_type} · {item.action}</li>)}</ul>
      </section>
    </div>
  );
}

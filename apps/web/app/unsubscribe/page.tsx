'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { api } from '@/lib/utils';

function UnsubscribeBody() {
  const token = useSearchParams().get('token');
  const [message, setMessage] = useState('Updating your preference…');

  useEffect(() => {
    if (!token) {
      setMessage('This unsubscribe link is missing its token.');
      return;
    }
    api('public', `public/unsubscribe?token=${encodeURIComponent(token)}`)
      .then(() => setMessage('Marketing email for this business is turned off.'))
      .catch((reason: Error) => setMessage(reason.message));
  }, [token]);

  return (
    <main className="mx-auto max-w-md px-6 py-20">
      <h1 className="font-display text-4xl">Preferences</h1>
      <p className="mt-4 text-muted">{message}</p>
    </main>
  );
}

export default function UnsubscribePage() {
  return (
    <Suspense fallback={<main className="px-6 py-20 text-muted">Loading…</main>}>
      <UnsubscribeBody />
    </Suspense>
  );
}

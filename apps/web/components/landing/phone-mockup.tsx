'use client';

import { useEffect, useState } from 'react';

export function PhoneMockup({ filled, powered, preview }: { filled: string; powered: string; preview: string }) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setCount(5);
      return;
    }
    const timer = window.setInterval(() => {
      setCount((current) => (current >= 8 ? 0 : current + 1));
    }, 700);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <figure className="mx-auto w-[280px]" aria-label={preview}>
      <div className="rounded-[36px] border-[10px] border-[var(--accent)] bg-[var(--accent)] shadow-[0_24px_60px_rgba(111,191,154,0.28)]">
        <div className="overflow-hidden rounded-[26px] bg-[var(--soft)] px-4 pb-5 pt-3">
          <div className="mx-auto mb-4 h-5 w-24 rounded-full bg-[var(--deep)]" />
          <div className="rounded-3xl border border-white/10 bg-[var(--surface)] p-4 text-[var(--ink)] shadow-sm">
            <p className="text-xs font-medium text-[var(--muted)]">LoyaltyAI</p>
            <p className="mt-3 text-lg font-semibold">{filled.replace('{n}', String(count))}</p>
            <ul className="mt-4 grid grid-cols-4 gap-2" aria-hidden="true">
              {Array.from({ length: 8 }, (_, index) => (
                <li key={index} className={`flex h-11 items-center justify-center rounded-full border-2 transition duration-150 ${index < count ? 'border-[var(--accent)] bg-[var(--accent)]' : 'border-[var(--line)] bg-transparent'}`}>
                  <Cup filled={index < count} />
                </li>
              ))}
            </ul>
            <p className="mt-4 text-xs text-[var(--muted)]">{powered}</p>
          </div>
        </div>
      </div>
    </figure>
  );
}

function Cup({ filled }: { filled: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className={`h-5 w-5 ${filled ? 'text-[var(--accent-ink)]' : 'text-[var(--muted)]'}`} fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M6 8h10v6a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4V8Z" />
      <path d="M16 9h2.2a2 2 0 0 1 0 4H16" />
      <path d="M8 4c.4 1 .4 1.6 0 2.6M12 4c.4 1 .4 1.6 0 2.6" />
    </svg>
  );
}

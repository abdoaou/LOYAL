import Link from 'next/link';
import { Check } from 'lucide-react';
import type { LandingCopy } from '@/components/landing/copy';
import { PhoneMockup } from '@/components/landing/phone-mockup';

const ring = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]';

export function Hero({ text }: { text: LandingCopy['hero'] }) {
  return (
    <section className="mx-auto grid max-w-[1200px] items-center gap-12 px-4 py-16 lg:grid-cols-2 lg:py-24">
      <div>
        <p className="text-sm font-semibold text-[var(--muted)]">{text.label}</p>
        <h1 className="mt-3 max-w-xl text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">{text.title}</h1>
        <p className="mt-4 max-w-xl text-lg leading-8 text-[var(--muted)]">{text.subtitle}</p>
        <ul className="mt-6 grid gap-3">
          {text.benefits.map((benefit) => (
            <li key={benefit} className="flex items-center gap-3 text-sm font-medium">
              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-ink)]">
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              {benefit}
            </li>
          ))}
        </ul>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/register" className={`inline-flex h-12 items-center rounded-2xl bg-[var(--accent)] px-5 text-sm font-semibold text-[var(--accent-ink)] transition duration-150 hover:brightness-95 ${ring}`}>{text.start}</Link>
          <a href="#how" className={`inline-flex h-12 items-center rounded-2xl border border-[var(--line)] bg-[var(--surface)] px-5 text-sm font-semibold transition duration-150 hover:border-[var(--accent)] ${ring}`}>{text.how}</a>
        </div>
        <p className="mt-4 text-sm text-[var(--muted)]">{text.trust}</p>
      </div>
      <PhoneMockup filled={text.filled} powered={text.powered} preview={text.preview} />
    </section>
  );
}

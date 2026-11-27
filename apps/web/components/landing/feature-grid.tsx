import { Bell, Gift, Smartphone, Timer, Users, Zap } from 'lucide-react';
import type { LandingCopy } from '@/components/landing/copy';
import { FadeUp } from '@/components/landing/fade';

const icons = [Smartphone, Timer, Bell, Users, Zap, Gift];

export default function FeatureGrid({ text }: { text: LandingCopy['features'] }) {
  return (
    <section id="how" className="scroll-mt-20 mx-auto max-w-[1200px] px-4 py-20">
      <FadeUp>
        <h2 className="max-w-2xl text-3xl font-semibold tracking-tight sm:text-4xl">{text.title}</h2>
      </FadeUp>
      <div className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {text.items.map((item, index) => {
          const Icon = icons[index] ?? Smartphone;
          const wide = index === 2;
          return (
            <FadeUp key={item.title} className={wide ? 'md:col-span-2 lg:col-span-1' : undefined}>
              <article className="h-full rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[0_10px_30px_rgba(111,191,154,0.12)]">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-[var(--soft)] text-[var(--accent-ink)]">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <h3 className="mt-4 text-lg font-semibold">{item.title}</h3>
                <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{item.body}</p>
                {wide && <LockNote message={text.notice} />}
              </article>
            </FadeUp>
          );
        })}
      </div>
    </section>
  );
}

function LockNote({ message }: { message: string }) {
  return (
    <div className="mt-5 rounded-2xl bg-[var(--soft)] px-4 py-4 text-[var(--ink)]" aria-hidden="true">
      <p className="text-center text-3xl font-semibold tracking-tight">21:40</p>
      <div className="mt-3 rounded-2xl bg-white p-3">
        <p className="text-xs text-[var(--muted)]">LoyaltyAI</p>
        <p className="mt-1 text-sm">{message}</p>
      </div>
    </div>
  );
}

'use client';

import dynamic from 'next/dynamic';
import { useState } from 'react';
import type { LandingCopy } from '@/components/landing/copy';
import { BrowserMockup } from '@/components/landing/browser-mockup';
import { FadeUp } from '@/components/landing/fade';

const VisitChart = dynamic(() => import('@/components/landing/visit-chart').then((mod) => mod.VisitChart), { ssr: false });

const ring = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]';

const points = [
  [
    { x: '8', returning: 6, fresh: 4 },
    { x: '12', returning: 11, fresh: 5 },
    { x: '16', returning: 9, fresh: 7 },
    { x: '20', returning: 14, fresh: 6 },
  ],
  [
    { x: '1', returning: 40, fresh: 22 },
    { x: '2', returning: 36, fresh: 18 },
    { x: '3', returning: 52, fresh: 24 },
    { x: '4', returning: 44, fresh: 20 },
    { x: '5', returning: 61, fresh: 27 },
    { x: '6', returning: 58, fresh: 19 },
    { x: '7', returning: 49, fresh: 16 },
  ],
  [
    { x: '1', returning: 180, fresh: 90 },
    { x: '8', returning: 210, fresh: 80 },
    { x: '15', returning: 240, fresh: 110 },
    { x: '22', returning: 200, fresh: 70 },
    { x: '30', returning: 260, fresh: 95 },
  ],
];

const kpis = [
  [48, 31, 70, 6],
  [326, 210, 640, 28],
  [1410, 860, 2680, 96],
];

export default function ProductShowcase({ text }: { text: LandingCopy['product'] }) {
  const [range, setRange] = useState(0);
  const [tab, setTab] = useState(0);
  const [name, setName] = useState<string>(text.sampleName);
  const [card, setCard] = useState('#e8f8f0');
  const [stamp, setStamp] = useState('#7ecfb0');
  const [stamps, setStamps] = useState(8);
  const numbers = kpis[range] ?? kpis[0];
  const labels = [text.customers, text.returning, text.visits, text.atRisk];
  const ink = readableInk(card);

  return (
    <section className="mx-auto max-w-[1200px] px-4 pb-20">
      <FadeUp>
        <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">{text.title}</h2>
      </FadeUp>
      <div className="mt-10 grid gap-6 lg:grid-cols-2">
        <FadeUp className="lg:col-span-2">
          <BrowserMockup title={text.dashboard}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="grid flex-1 grid-cols-2 gap-3 sm:grid-cols-4" role="group" aria-label={text.range}>
                {labels.map((label, index) => (
                  <div key={label} className="rounded-2xl border border-[var(--line)] bg-[var(--soft)] p-3">
                    <p className="text-xs text-[var(--muted)]">{label}</p>
                    <p className="mt-1 text-2xl font-semibold tabular-nums">{numbers[index]?.toLocaleString('en-US')}</p>
                  </div>
                ))}
              </div>
            </div>
            <div className="mt-4 flex gap-2" role="radiogroup" aria-label={text.range}>
              {text.ranges.map((label, index) => (
                <button
                  key={label}
                  type="button"
                  role="radio"
                  aria-checked={range === index}
                  className={`h-9 rounded-xl px-3 text-sm font-medium ${range === index ? 'bg-[var(--accent)] text-[var(--accent-ink)]' : 'border border-[var(--line)]'} ${ring}`}
                  onClick={() => setRange(index)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="mt-4 h-56 w-full">
              <VisitChart data={points[range] ?? []} returning={text.returningLine} fresh={text.newLine} />
            </div>
          </BrowserMockup>
        </FadeUp>

        <FadeUp>
          <BrowserMockup title={text.scanner}>
            <div className="relative mx-auto flex h-64 max-w-xs items-center justify-center rounded-2xl bg-[var(--soft)]">
              <span className="absolute start-6 top-6 h-8 w-8 border-s-2 border-t-2 border-[var(--deep)]" />
              <span className="absolute end-6 top-6 h-8 w-8 border-e-2 border-t-2 border-[var(--deep)]" />
              <span className="absolute bottom-6 start-6 h-8 w-8 border-b-2 border-s-2 border-[var(--deep)]" />
              <span className="absolute bottom-6 end-6 h-8 w-8 border-b-2 border-e-2 border-[var(--deep)]" />
              <div className="h-24 w-24 rounded-2xl border border-[var(--line)] bg-white" />
              <p className="absolute bottom-5 rounded-full bg-[var(--accent)] px-3 py-1 text-sm font-semibold text-[var(--accent-ink)]">{text.stampAdded}</p>
            </div>
          </BrowserMockup>
        </FadeUp>

        <FadeUp>
          <BrowserMockup title={text.designer}>
            <div className="flex flex-wrap gap-2" role="tablist" aria-label={text.designer}>
              {[text.wallet, text.join, text.notes].map((label, index) => (
                <button
                  key={label}
                  type="button"
                  role="tab"
                  aria-selected={tab === index}
                  className={`h-9 rounded-xl px-3 text-sm font-medium ${tab === index ? 'bg-[var(--accent)] text-[var(--accent-ink)]' : 'border border-[var(--line)]'} ${ring}`}
                  onClick={() => setTab(index)}
                >
                  {label}
                </button>
              ))}
            </div>
            <label className="mt-4 grid gap-1 text-xs font-medium text-[var(--muted)]">
              {text.name}
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                className={`h-10 rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3 text-sm text-[var(--ink)] ${ring}`}
              />
            </label>
            <div className="mt-3 flex flex-wrap items-center gap-4 text-xs font-medium text-[var(--muted)]">
              <label className="inline-flex items-center gap-2">
                {text.cardColor}
                <input type="color" value={card} aria-label={text.cardColor} onChange={(event) => setCard(event.target.value)} className="h-8 w-8 cursor-pointer rounded-lg border border-[var(--line)] bg-transparent" />
              </label>
              <label className="inline-flex items-center gap-2">
                {text.stampColor}
                <input type="color" value={stamp} aria-label={text.stampColor} onChange={(event) => setStamp(event.target.value)} className="h-8 w-8 cursor-pointer rounded-lg border border-[var(--line)] bg-transparent" />
              </label>
              <div className="inline-flex items-center gap-2">
                <span>{text.stamps}</span>
                <button type="button" className={`h-8 w-8 rounded-lg border border-[var(--line)] ${ring}`} aria-label="-" onClick={() => setStamps((count) => Math.max(4, count - 1))}>−</button>
                <span className="tabular-nums text-[var(--ink)]">{stamps}</span>
                <button type="button" className={`h-8 w-8 rounded-lg border border-[var(--line)] ${ring}`} aria-label="+" onClick={() => setStamps((count) => Math.min(12, count + 1))}>+</button>
              </div>
            </div>
            <div className="mt-4">
              {tab === 0 && <WalletPreview name={name || text.sampleName} card={card} stamp={stamp} ink={ink} stamps={stamps} />}
              {tab === 1 && <JoinPreview name={name || text.sampleName} hint={text.joinHint} stamp={stamp} />}
              {tab === 2 && <NotePreview name={name || text.sampleName} hint={text.noteHint} />}
            </div>
          </BrowserMockup>
        </FadeUp>
      </div>
      <p className="mt-4 text-sm text-[var(--muted)]">{text.footnote}</p>
    </section>
  );
}

function WalletPreview({ name, card, stamp, ink, stamps }: { name: string; card: string; stamp: string; ink: string; stamps: number }) {
  return (
    <div className="rounded-2xl p-4" style={{ background: card, color: ink }}>
      <p className="text-sm font-semibold">{name}</p>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {Array.from({ length: stamps }, (_, index) => (
          <span key={index} className="h-4 w-4 rounded-full" style={{ background: index < Math.ceil(stamps / 2) ? stamp : 'transparent', border: `2px solid ${stamp}` }} />
        ))}
      </div>
    </div>
  );
}

function JoinPreview({ name, hint, stamp }: { name: string; hint: string; stamp: string }) {
  return (
    <div className="rounded-2xl border border-[var(--line)] bg-[var(--soft)] p-4">
      <p className="text-lg font-semibold">{name}</p>
      <p className="mt-1 text-sm text-[var(--muted)]">{hint}</p>
      <div className="mt-3 h-10 rounded-xl border border-dashed border-[var(--line)]" />
      <div className="mt-3 h-10 rounded-xl" style={{ background: stamp }} />
    </div>
  );
}

function NotePreview({ name, hint }: { name: string; hint: string }) {
  return (
    <div className="rounded-2xl bg-[var(--soft)] p-4 text-[var(--ink)]">
      <p className="text-xs text-[var(--muted)]">{name}</p>
      <p className="mt-1 text-sm">{hint}</p>
    </div>
  );
}

function readableInk(hex: string) {
  const value = Number.parseInt(hex.slice(1), 16);
  if (Number.isNaN(value)) return '#245445';
  const red = (value >> 16) & 255;
  const green = (value >> 8) & 255;
  const blue = value & 255;
  const light = (0.299 * red + 0.587 * green + 0.114 * blue) / 255;
  return light > 0.62 ? '#245445' : '#ffffff';
}

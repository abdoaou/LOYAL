'use client';

import { useEffect, useRef, useState } from 'react';
import type { LandingCopy } from '@/components/landing/copy';
import { FadeUp } from '@/components/landing/fade';

export default function StatsStrip({ items }: { items: LandingCopy['stats'] }) {
  return (
    <section className="border-y border-[var(--line)] bg-[var(--soft)]">
      <FadeUp>
        <ul className="mx-auto grid max-w-[1200px] gap-8 px-4 py-10 sm:grid-cols-2 lg:grid-cols-4">
          {items.map((item) => (
            <li key={item.label}>
              <p className="text-4xl font-semibold tabular-nums tracking-tight">
                <Counter value={item.value} />
              </p>
              <p className="mt-2 text-sm text-[var(--muted)]">{item.label}</p>
            </li>
          ))}
        </ul>
      </FadeUp>
    </section>
  );
}

function Counter({ value }: { value: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [current, setCurrent] = useState(0);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    let frame = 0;
    let started = false;
    let shown = 0;
    const run = () => {
      if (started) return;
      started = true;
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        setCurrent(value);
        return;
      }
      const start = performance.now();
      const tick = (now: number) => {
        const progress = Math.min(1, (now - start) / 700);
        const bucket = Math.min(6, Math.floor(progress * 6));
        const next = bucket === 6 ? value : Math.round((value * bucket) / 6);
        if (next !== shown) {
          shown = next;
          setCurrent(next);
        }
        if (progress < 1) frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    };
    const rect = node.getBoundingClientRect();
    if (rect.bottom > 0 && rect.top < window.innerHeight) run();
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) run();
    }, { threshold: 0.4 });
    observer.observe(node);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [value]);

  return <span ref={ref}>{current.toLocaleString('en-US')}</span>;
}

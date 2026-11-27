import type { ReactNode } from 'react';

export function BrowserMockup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <figure className="overflow-hidden rounded-3xl border border-[var(--line)] bg-[var(--surface)] shadow-[0_16px_40px_rgba(111,191,154,0.14)]">
      <figcaption className="flex items-center gap-2 border-b border-[var(--line)] px-4 py-3">
        <span className="h-2.5 w-2.5 rounded-full bg-[#fda4af]" aria-hidden="true" />
        <span className="h-2.5 w-2.5 rounded-full bg-[#fcd34d]" aria-hidden="true" />
        <span className="h-2.5 w-2.5 rounded-full bg-[#6ee7b7]" aria-hidden="true" />
        <span className="ms-2 text-xs font-medium text-[var(--muted)]">{title}</span>
      </figcaption>
      <div className="p-4 sm:p-5">{children}</div>
    </figure>
  );
}

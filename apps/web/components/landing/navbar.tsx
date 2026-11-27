'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { Menu, X } from 'lucide-react';
import type { LandingCopy, Locale } from '@/components/landing/copy';
import { motionConfig } from '@/components/landing/motion/config';
import { onLandingScroll } from '@/components/landing/motion/context';

const ring = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]';

const links = [
  ['how', '#how'],
  ['pricing', '#pricing'],
  ['faq', '#faq'],
  ['fit', '#fit'],
] as const;

export function Navbar({ locale, text }: { locale: Locale; text: LandingCopy['nav'] }) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const header = useRef<HTMLElement>(null);
  const home = locale === 'ar' ? '/' : '/en';
  const other = locale === 'ar' ? '/en' : '/';

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  useEffect(() => onLandingScroll((scroll) => {
    header.current?.classList.toggle('is-scrolled', scroll > motionConfig.navbarShadowAt);
  }), []);

  return (
    <header ref={header} className="landing-nav sticky top-0 z-40 border-b border-[var(--line)]">
      <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-4 px-4">
        <Link href={home} className={`inline-flex items-center gap-2 text-base font-semibold ${ring}`}>
          <StampMark />
          LoyaltyAI
        </Link>
        <nav aria-label={text.menu} className="hidden items-center gap-5 text-sm text-[var(--muted)] lg:flex">
          {links.map(([key, href]) => (
            <a key={key} href={href} className={`transition duration-150 hover:text-[var(--ink)] ${ring}`}>{text[key]}</a>
          ))}
        </nav>
        <div className="hidden items-center gap-3 lg:flex">
          <Link href={other} hrefLang={locale === 'ar' ? 'en' : 'ar'} className={`rounded-xl px-2 py-2 text-sm font-medium ${ring}`}>{text.language}</Link>
          <Link href="/login" className={`text-sm font-medium ${ring}`}>{text.signIn}</Link>
          <Link href="/register" className={`inline-flex h-10 items-center rounded-2xl bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--accent-ink)] transition duration-150 hover:brightness-95 ${ring}`}>{text.start}</Link>
        </div>
        <button type="button" className={`inline-flex h-10 w-10 items-center justify-center rounded-2xl border border-[var(--line)] lg:hidden ${ring}`} aria-expanded={open} aria-controls={menuId} onClick={() => setOpen(true)}>
          <Menu className="h-5 w-5" aria-hidden="true" />
          <span className="sr-only">{text.openMenu}</span>
        </button>
      </div>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button type="button" className="absolute inset-0 bg-[#245445]/25" aria-label={text.closeMenu} onClick={() => setOpen(false)} />
          <div id={menuId} role="dialog" aria-modal="true" aria-label={text.menu} className="absolute inset-y-0 end-0 flex w-[min(100%,20rem)] flex-col gap-2 bg-[var(--surface)] p-4 shadow-xl">
            <div className="flex items-center justify-between">
              <p className="font-semibold">LoyaltyAI</p>
              <button type="button" className={`inline-flex h-10 w-10 items-center justify-center rounded-2xl ${ring}`} onClick={() => setOpen(false)}>
                <X className="h-5 w-5" aria-hidden="true" />
                <span className="sr-only">{text.closeMenu}</span>
              </button>
            </div>
            <nav className="mt-2 grid gap-1" aria-label={text.menu}>
              {links.map(([key, href]) => (
                <a key={key} href={href} className={`rounded-2xl px-3 py-3 text-base hover:bg-[var(--soft)] ${ring}`} onClick={() => setOpen(false)}>{text[key]}</a>
              ))}
            </nav>
            <Link href={other} className={`mt-2 rounded-2xl px-3 py-3 text-base ${ring}`} onClick={() => setOpen(false)}>{text.language}</Link>
            <Link href="/login" className={`rounded-2xl px-3 py-3 text-base ${ring}`} onClick={() => setOpen(false)}>{text.signIn}</Link>
            <Link href="/register" className={`mt-2 inline-flex h-12 items-center justify-center rounded-2xl bg-[var(--accent)] font-semibold text-[var(--accent-ink)] ${ring}`}>{text.start}</Link>
          </div>
        </div>
      )}
    </header>
  );
}

function StampMark() {
  return (
    <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--surface)]" aria-hidden="true">
      <span className="h-3.5 w-3.5 rounded-full border-2 border-[var(--accent)]" />
    </span>
  );
}

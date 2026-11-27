'use client';

import { createContext, useContext, useEffect, type ReactNode } from 'react';

type MotionState = {
  reduce: boolean;
  hidden: boolean;
  rtl: boolean;
};

const MotionContext = createContext<MotionState>({ reduce: false, hidden: false, rtl: false });

type ScrollListener = (scroll: number, progress: number) => void;
const scrollListeners = new Set<ScrollListener>();

export function onLandingScroll(listener: ScrollListener) {
  scrollListeners.add(listener);
  return () => {
    scrollListeners.delete(listener);
  };
}

function emitScroll(scroll: number) {
  const limit = document.documentElement.scrollHeight - window.innerHeight;
  const progress = limit > 0 ? Math.min(1, Math.max(0, scroll / limit)) : 0;
  scrollListeners.forEach((listener) => listener(scroll, progress));
}

export function useLandingMotion() {
  return useContext(MotionContext);
}

export function MotionProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => emitScroll(window.scrollY));
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  return (
    <>
      <div className="pointer-events-none fixed inset-x-0 top-0 z-[70] h-0.5" aria-hidden="true">
        <div data-scroll-progress className="h-full w-full origin-left bg-[var(--accent)] rtl:origin-right" style={{ transform: 'scaleX(0)' }} />
      </div>
      <ProgressBar />
      {children}
    </>
  );
}

function ProgressBar() {
  useEffect(() => {
    const bar = document.querySelector<HTMLElement>('[data-scroll-progress]');
    return onLandingScroll((_scroll, progress) => {
      if (bar) bar.style.transform = `scaleX(${progress})`;
    });
  }, []);

  return null;
}

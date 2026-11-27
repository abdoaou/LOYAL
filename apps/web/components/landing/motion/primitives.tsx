'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { motionConfig } from '@/components/landing/motion/config';
import { useLandingMotion } from '@/components/landing/motion/context';

export function StampIn({ children, className, delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const { reduce, rtl } = useLandingMotion();
  const [landed, setLanded] = useState(false);
  if (reduce) {
    return (
      <motion.div className={className} initial={{ opacity: 0 }} whileInView={{ opacity: 1 }} viewport={{ once: true, amount: motionConfig.reveal.amount }} transition={{ duration: 0.25, delay }}>
        {children}
      </motion.div>
    );
  }
  return (
    <motion.div
      className={`relative ${className ?? ''}`}
      initial={{ opacity: 0, scale: motionConfig.stamp.scale, rotate: rtl ? motionConfig.stamp.rotate : -motionConfig.stamp.rotate }}
      whileInView={{ opacity: 1, scale: 1, rotate: 0 }}
      viewport={{ once: true, amount: motionConfig.reveal.amount }}
      transition={{ duration: motionConfig.stamp.duration, ease: motionConfig.stamp.ease, delay }}
      onAnimationComplete={(definition) => {
        if (definition && typeof definition === 'object' && 'scale' in definition && definition.scale === 1) setLanded(true);
      }}
    >
      {children}
      <Ripple play={landed} />
    </motion.div>
  );
}

export function Ripple({ play }: { play: boolean }) {
  const { reduce } = useLandingMotion();
  if (!play || reduce) return null;
  // TODO: a finished clip at /motion/hero-stamp-fill.webm (with an MP4 fallback) can replace this CSS ring.
  return <span className="stamp-ripple" aria-hidden="true" />;
}

export function CountUp({ value, className }: { value: number; className?: string }) {
  const { reduce } = useLandingMotion();
  const ref = useRef<HTMLSpanElement>(null);
  const [current, setCurrent] = useState(0);
  const [bounce, setBounce] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    let frame = 0;
    let started = false;
    const run = () => {
      if (started) return;
      started = true;
      if (reduce) {
        setCurrent(value);
        return;
      }
      const start = performance.now();
      const tick = (now: number) => {
        const progress = Math.min(1, (now - start) / (motionConfig.count.duration * 1000));
        setCurrent(Math.round(value * (1 - (1 - progress) ** 3)));
        if (progress < 1) frame = requestAnimationFrame(tick);
        else setBounce(true);
      };
      frame = requestAnimationFrame(tick);
    };
    const rect = node.getBoundingClientRect();
    if (rect.bottom > 0 && rect.top < window.innerHeight) run();
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) run();
    }, { threshold: motionConfig.reveal.amount });
    observer.observe(node);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [reduce, value]);

  return (
    <motion.span
      ref={ref}
      className={className}
      animate={bounce ? { scale: [1, 1.08, 1] } : { scale: 1 }}
      transition={{ duration: motionConfig.count.bounce, ease: motionConfig.stamp.ease }}
    >
      {current.toLocaleString('en-US')}
    </motion.span>
  );
}

export function Float({ children, className }: { children: ReactNode; className?: string }) {
  const { reduce, hidden } = useLandingMotion();
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const phase = useRef(0);

  useEffect(() => {
    phase.current = Math.random() * motionConfig.float.duration;
    const node = ref.current;
    if (!node) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(Boolean(entry?.isIntersecting)), { threshold: 0.2 });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const play = visible && !reduce && !hidden;
  return (
    <motion.div
      ref={ref}
      className={className}
      animate={play ? { y: [0, -motionConfig.float.distance, 0] } : { y: 0 }}
      transition={play ? { duration: motionConfig.float.duration, repeat: Infinity, ease: 'easeInOut', delay: phase.current } : { duration: 0.2 }}
    >
      {children}
    </motion.div>
  );
}

export function DrawLine({ d, className }: { d: string; className?: string }) {
  const { reduce } = useLandingMotion();
  const ref = useRef<SVGPathElement>(null);
  const gradientId = useId().replace(/:/g, '');

  useEffect(() => {
    const path = ref.current;
    if (!path) return;
    const length = path.getTotalLength();
    path.style.strokeDasharray = `${length}`;
    if (reduce) {
      path.style.strokeDashoffset = '0';
      return;
    }
    path.style.strokeDashoffset = `${length}`;
    let cancelled = false;
    let kill = () => {};
    void import('gsap').then(async ({ default: gsap }) => {
      const { ScrollTrigger } = await import('gsap/ScrollTrigger');
      if (cancelled) return;
      gsap.registerPlugin(ScrollTrigger);
      const tween = gsap.to(path, {
        strokeDashoffset: 0,
        duration: 1.1,
        ease: 'power2.out',
        scrollTrigger: { trigger: path, start: 'top 75%', once: true },
      });
      kill = () => {
        tween.scrollTrigger?.kill();
        tween.kill();
      };
    });
    return () => {
      cancelled = true;
      kill();
    };
  }, [reduce, d]);

  return (
    <svg viewBox="0 0 120 16" className={`h-4 w-full text-[var(--accent)] rtl:-scale-x-100 ${className ?? ''}`} aria-hidden="true">
      <defs>
        <linearGradient id={gradientId}>
          <stop offset="0" stopColor="currentColor" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0.2" />
        </linearGradient>
      </defs>
      <path ref={ref} d={d} fill="none" stroke={`url(#${gradientId})`} strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function Magnetic({ children, className }: { children: ReactNode; className?: string }) {
  const { reduce } = useLandingMotion();
  const ref = useRef<HTMLDivElement>(null);

  const move = (event: React.MouseEvent<HTMLDivElement>) => {
    if (reduce) return;
    const node = ref.current;
    if (!node) return;
    const box = node.getBoundingClientRect();
    const x = event.clientX - (box.left + box.width / 2);
    const y = event.clientY - (box.top + box.height / 2);
    const limit = motionConfig.magnetic.distance;
    const clamp = (value: number) => Math.max(-limit, Math.min(limit, value));
    node.style.transform = `translate3d(${clamp(x)}px, ${clamp(y)}px, 0)`;
  };

  const leave = () => {
    if (ref.current) ref.current.style.transform = '';
  };

  return (
    <div ref={ref} className={className} onMouseMove={move} onMouseLeave={leave}>
      {children}
    </div>
  );
}

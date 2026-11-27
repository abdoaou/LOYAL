import { IBM_Plex_Sans_Arabic, Inter } from 'next/font/google';
import type { ReactNode } from 'react';
import { DirSync } from '@/components/landing/dir-sync';
import type { Locale } from '@/components/landing/copy';
import { MotionProvider } from '@/components/landing/motion/context';
import './landing.css';

const inter = Inter({ subsets: ['latin'], variable: '--font-landing', display: 'swap' });
const arabic = IBM_Plex_Sans_Arabic({
  subsets: ['arabic', 'latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-landing',
  display: 'swap',
});

export function LandingFrame({ locale, children }: { locale: Locale; children: ReactNode }) {
  const font = locale === 'ar' ? arabic : inter;
  return (
    <div className={`landing ${font.variable} ${font.className}`}>
      <DirSync locale={locale} />
      <MotionProvider>{children}</MotionProvider>
    </div>
  );
}

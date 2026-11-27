import type { Metadata } from 'next';
import { copy } from '@/components/landing/copy';
import { LandingPage } from '@/components/landing/page';

const text = copy.ar;

export const metadata: Metadata = {
  title: text.metaTitle,
  description: text.metaDescription,
  alternates: {
    canonical: '/',
    languages: { ar: '/', en: '/en', 'x-default': '/' },
  },
};

export default function HomePage() {
  return <LandingPage locale="ar" />;
}

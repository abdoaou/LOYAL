import type { Metadata } from 'next';
import { copy } from '@/components/landing/copy';
import { LandingPage } from '@/components/landing/page';

const text = copy.en;

export const metadata: Metadata = {
  title: text.metaTitle,
  description: text.metaDescription,
  alternates: {
    canonical: '/en',
    languages: { ar: '/', en: '/en', 'x-default': '/' },
  },
};

export default function EnglishHomePage() {
  return <LandingPage locale="en" />;
}

import dynamic from 'next/dynamic';
import { copy, type Locale } from '@/components/landing/copy';
import { LandingFrame } from '@/components/landing/frame';
import { Hero } from '@/components/landing/hero';
import { Navbar } from '@/components/landing/navbar';
import { Pricing } from '@/components/landing/pricing';

const StatsStrip = dynamic(() => import('@/components/landing/stats-strip'));
const FeatureGrid = dynamic(() => import('@/components/landing/feature-grid'));
const ProductShowcase = dynamic(() => import('@/components/landing/product-showcase'));

export function LandingPage({ locale }: { locale: Locale }) {
  const text = copy[locale];
  return (
    <LandingFrame locale={locale}>
      <Navbar locale={locale} text={text.nav} />
      <main>
        <Hero text={text.hero} />
        <StatsStrip items={text.stats} />
        <FeatureGrid text={text.features} />
        <ProductShowcase text={text.product} />
        <Pricing locale={locale} text={text.pricing} />
      </main>
    </LandingFrame>
  );
}

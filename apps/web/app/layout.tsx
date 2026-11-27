import type { Metadata, Viewport } from 'next';
import { cookies, headers } from 'next/headers';
import { Cairo, Fraunces, Outfit } from 'next/font/google';
import { LanguageButton, LanguageProvider, type Lang } from '@/components/language';
import './globals.css';

const display = Fraunces({ subsets: ['latin'], variable: '--font-display' });
const sans = Outfit({ subsets: ['latin'], variable: '--font-sans' });
const arabic = Cairo({ subsets: ['arabic', 'latin'], variable: '--font-arabic' });

export const metadata: Metadata = {
  title: 'LoyaltyAI',
  description: 'Digital loyalty cards, customer recognition, and retention for independent businesses.',
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'LoyaltyAI', statusBarStyle: 'default' },
};

export const viewport: Viewport = {
  themeColor: '#2a1c14',
  width: 'device-width',
  initialScale: 1,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const pathname = (await headers()).get('x-pathname') ?? '';
  const saved = (await cookies()).get('la_lang')?.value;
  const appLang: Lang = saved === 'ar' ? 'ar' : 'en';
  const lang: Lang = pathname === '/' ? 'ar' : pathname === '/en' ? 'en' : appLang;
  return (
    <html lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'} suppressHydrationWarning>
      <body className={`${display.variable} ${sans.variable} ${arabic.variable} min-h-screen font-sans antialiased`} suppressHydrationWarning>
        <LanguageProvider initialLang={appLang}>
          <LanguageButton />
          {children}
        </LanguageProvider>
      </body>
    </html>
  );
}

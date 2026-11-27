'use client';

import { useEffect } from 'react';
import type { Locale } from '@/components/landing/copy';

export function DirSync({ locale }: { locale: Locale }) {
  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr';
  }, [locale]);

  return null;
}

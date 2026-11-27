'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useLanguage } from '@/components/language';
import { api } from '@/lib/utils';

export type StaffSession = {
  type: string;
  role: 'owner' | 'employee';
  enforcement: string;
  profile: {
    first_name: string;
    last_name: string;
    name: string;
    slug: string;
    status: string;
    currency: string;
    timezone: string;
    accent_color: string;
    phone_verification_required: boolean;
  };
};

const StaffContext = createContext<StaffSession | null>(null);
export function useStaff() {
  return useContext(StaffContext);
}

const ownerLinks = ['/app', '/app/customers', '/app/segments', '/app/loyalty', '/app/transactions', '/app/rewards', '/app/campaigns', '/app/insights', '/app/automations', '/app/analytics', '/app/employees', '/app/integrations', '/app/billing', '/app/settings'];
const employeeLinks = ['/app/transactions', '/app/customers', '/app/rewards', '/app/loyalty'];

export function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { text } = useLanguage();
  const [me, setMe] = useState<StaffSession | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<StaffSession>('staff', 'auth/me').then(setMe).catch((reason: Error) => setError(reason.message));
  }, []);

  async function logout() {
    await api('staff', 'auth/logout', { method: 'POST' }).catch(() => undefined);
    router.push('/login');
  }

  if (error) {
    return (
      <main className="mx-auto max-w-md px-6 py-20">
        <h1 className="font-display text-3xl">{text.signInRequired}</h1>
        <p className="mt-3 text-muted">{error}</p>
        <Link href="/login" className="mt-6 inline-block rounded-full bg-copper px-4 py-2 text-sm text-white">{text.signIn}</Link>
      </main>
    );
  }
  if (!me) return <main className="px-6 py-20 text-muted">{text.loadingBusiness}</main>;
  const links = me.role === 'owner' ? ownerLinks : employeeLinks;

  return (
    <StaffContext.Provider value={me}>
      <div className="min-h-screen lg:grid lg:grid-cols-[16rem_1fr]">
        <aside className="border-b border-line bg-card px-4 py-5 lg:min-h-screen lg:border-b-0 lg:border-r">
          <p className="px-2 font-display text-2xl">LoyaltyAI</p>
          <p className="mt-1 truncate px-2 text-sm text-muted">{me.profile.name}</p>
          <nav className="mt-6 flex gap-2 overflow-x-auto lg:block lg:space-y-1">
            {links.map((href) => (
              <Link key={href} href={href} className={`block whitespace-nowrap rounded-full px-3 py-2 text-sm ${pathname === href ? 'bg-espresso text-white' : 'text-ink hover:bg-paper'}`}>
                {text.nav[href as keyof typeof text.nav]}
              </Link>
            ))}
          </nav>
          <button onClick={logout} className="mt-6 px-3 text-sm text-muted">{text.signOut}</button>
        </aside>
        <div>
          <header className="flex items-center justify-between border-b border-line px-6 py-4">
            <div>
              <p className="text-xs uppercase tracking-[0.16em] text-copper">{me.role === 'owner' ? text.owner : text.employee}</p>
              <p className="font-medium">{me.profile.first_name} {me.profile.last_name}</p>
            </div>
            <span className="rounded-full bg-[#f6efe4] px-3 py-1 text-xs">{me.profile.status}</span>
          </header>
          <main className="px-4 py-6 sm:px-6">{children}</main>
        </div>
      </div>
    </StaffContext.Provider>
  );
}

'use client';

import { usePathname } from 'next/navigation';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

export type Lang = 'en' | 'ar';

const copy = {
  en: {
    switchLabel: 'العربية',
    staff: 'Staff',
    signIn: 'Sign in',
    email: 'Email',
    password: 'Password',
    continue: 'Continue',
    checking: 'Checking…',
    chooseBusiness: 'This email belongs to more than one business.',
    newBusiness: 'New business?',
    createAccount: 'Create an account',
    openBusiness: 'Open a business',
    registerNote: 'The account starts on the Starter plan. Approval is automatic in this local setup.',
    businessName: 'Business name',
    category: 'Category',
    firstName: 'Your first name',
    lastName: 'Your last name',
    country: 'Country',
    currency: 'Currency',
    timezone: 'Timezone',
    creating: 'Creating…',
    createBusiness: 'Create business',
    alreadyRegistered: 'Already registered?',
    signInRequired: 'Sign in required',
    loadingBusiness: 'Loading the business…',
    signOut: 'Sign out',
    owner: 'owner',
    employee: 'employee',
    categories: {
      coffee_shop: 'coffee shop',
      cafe: 'cafe',
      restaurant: 'restaurant',
      bakery: 'bakery',
      barbershop: 'barbershop',
      gym: 'gym',
      retail: 'retail',
      beauty: 'beauty',
      other: 'other',
    },
    nav: {
      '/app': 'Overview',
      '/app/customers': 'Customers',
      '/app/segments': 'Segments',
      '/app/loyalty': 'Loyalty',
      '/app/transactions': 'Purchases',
      '/app/rewards': 'Rewards',
      '/app/campaigns': 'Campaigns',
      '/app/insights': 'Insights',
      '/app/automations': 'Automations',
      '/app/analytics': 'Analytics',
      '/app/employees': 'Employees',
      '/app/integrations': 'Integrations',
      '/app/billing': 'Billing',
      '/app/settings': 'Settings',
    },
    overview: 'Overview',
    purchases: 'Purchases',
    employeeHome: 'Record a visit, look up a customer, or redeem a reward.',
    openPurchases: 'Open the purchase screen',
    stats: ['Customers', 'New, 30 days', 'Active', 'Inactive', 'Visits', 'Transactions', 'Rewards redeemed', 'Average purchase', 'Retention', 'Returning customers'],
    byHour: 'Visits by hour',
    byDay: 'Daily visits',
    newCustomers: 'New customers',
    redemptions: 'Redemptions',
    setupProgram: 'Create a loyalty program before purchases can earn stamps or points.',
    setItUp: 'Set it up',
    home: {
      kicker: 'Digital loyalty card',
      title: 'Bring customers back. No app to install.',
      lead: 'A branded stamp card, staff scanner, win-back and birthday messages, and visit reports. The customer scans a code and opens the card in the browser.',
      open: 'Open your business',
      staff: 'Staff sign in',
      stepsTitle: 'From the code to the card',
      messagesTitle: 'Messages at the right time',
      planTitle: 'The plan',
      start: 'Start the business',
      steps: [
        ['01', 'Scan', 'The customer scans the shop code.'],
        ['02', 'Join', 'They enter a name and phone number in the browser.'],
        ['03', 'Save', 'Their digital card opens immediately.'],
        ['04', 'Show', 'On the next visit they show the code to the cashier.'],
      ],
      messages: [
        'Away for 30 days: a visit reminder, only if they opted in.',
        'First registration: a welcome message.',
        'Birthday: a greeting you write. A gift is not invented automatically.',
      ],
      plan: 'The published prices are in USD: Starter $13 a month, Pro $24 a month, Business $66 a month. Yearly is ten times the monthly price. A new business starts on a 30-day Pro trial with no card. Card checkout is not charging here until a payment provider is connected and tested.',
      services: [
        ['Your branded card', 'A stamp or points card in the shop colors. The customer scans a code. They do not install an app.', 'Working now'],
        ['Stamp and redeem in the browser', 'Staff sign in, scan the card or paste the code, then add a stamp or redeem a reward.', 'Working now'],
        ['A role for each employee', 'The cashier can stamp, redeem, and search. Billing and sensitive settings stay with the owner.', 'Working now'],
        ['Numbers for the shop', 'Customer count, returning-customer rate, visits by day and by hour, and redeemed rewards. The figures come from recorded purchases.', 'Working now'],
        ['A reminder for someone who stopped visiting', 'A message after 14 or 30 days away, a welcome at registration, and a birthday note. Nothing is sent without consent.', 'Working now'],
        ['Recent activity', 'A record of each stamp and reward, with the time and the employee, plus a reversal in the ledger.', 'Working now'],
        ['Export and deletion', 'Export customers to CSV, keep internal notes, and anonymize a profile when deletion is requested.', 'Working now'],
        ['Branch locations', 'Store several branches with coordinates. A lock-screen “nearby” alert needs a signed wallet pass. The site does not track people in the background.', 'Location is saved'],
        ['Apple Wallet and Google Wallet', 'The web card works today. Saving it in a wallet, and lock-screen alerts, turn on after the Apple certificates and Google account are added.', 'Waiting on certificates'],
      ],
    },
  },
  ar: {
    switchLabel: 'English',
    staff: 'الموظفون',
    signIn: 'تسجيل الدخول',
    email: 'البريد',
    password: 'كلمة المرور',
    continue: 'متابعة',
    checking: 'جارٍ التحقق…',
    chooseBusiness: 'هذا البريد مرتبط بأكثر من محل.',
    newBusiness: 'محل جديد؟',
    createAccount: 'أنشئ حساباً',
    openBusiness: 'افتح محلاً',
    registerNote: 'يبدأ الحساب على الخطة الأولى. الموافقة تلقائية في هذا الإعداد المحلي.',
    businessName: 'اسم المحل',
    category: 'النشاط',
    firstName: 'اسمك الأول',
    lastName: 'اسم العائلة',
    country: 'الدولة',
    currency: 'العملة',
    timezone: 'التوقيت',
    creating: 'جارٍ الإنشاء…',
    createBusiness: 'أنشئ المحل',
    alreadyRegistered: 'مسجّل من قبل؟',
    signInRequired: 'يلزم تسجيل الدخول',
    loadingBusiness: 'جارٍ تحميل المحل…',
    signOut: 'خروج',
    owner: 'المالك',
    employee: 'الموظف',
    categories: {
      coffee_shop: 'مقهى مختص',
      cafe: 'كافيه',
      restaurant: 'مطعم',
      bakery: 'مخبز',
      barbershop: 'حلاقة',
      gym: 'نادي',
      retail: 'تجزئة',
      beauty: 'تجميل',
      other: 'أخرى',
    },
    nav: {
      '/app': 'نظرة عامة',
      '/app/customers': 'العملاء',
      '/app/segments': 'الشرائح',
      '/app/loyalty': 'الولاء',
      '/app/transactions': 'المشتريات',
      '/app/rewards': 'المكافآت',
      '/app/campaigns': 'الحملات',
      '/app/insights': 'الرؤى',
      '/app/automations': 'الرسائل التلقائية',
      '/app/analytics': 'التحليلات',
      '/app/employees': 'الموظفون',
      '/app/integrations': 'الربط',
      '/app/billing': 'الاشتراك',
      '/app/settings': 'الإعدادات',
    },
    overview: 'نظرة عامة',
    purchases: 'المشتريات',
    employeeHome: 'سجّل زيارة، أو ابحث عن عميل، أو استبدل مكافأة.',
    openPurchases: 'افتح شاشة الشراء',
    stats: ['العملاء', 'جدد خلال 30 يوماً', 'نشطون', 'غير نشطين', 'الزيارات', 'العمليات', 'مكافآت مستبدلة', 'متوسط الشراء', 'الاحتفاظ', 'العملاء العائدون'],
    byHour: 'الزيارات حسب الساعة',
    byDay: 'الزيارات اليومية',
    newCustomers: 'عملاء جدد',
    redemptions: 'الاستبدال',
    setupProgram: 'أنشئ برنامج ولاء قبل أن تربح المشتريات أختاماً أو نقاطاً.',
    setItUp: 'أعدّه',
    home: {
      kicker: 'بطاقة ولاء رقمية',
      title: 'خلّ عميلك يرجع. بدون تطبيق.',
      lead: 'بطاقة بهوية المحل، وختم من المتصفح، ورسائل للغائب وعيد الميلاد، وتقارير الزيارات. العميل يمسح الرمز ويفتح بطاقته من المتصفح.',
      open: 'افتح محلّك',
      staff: 'دخول الموظفين',
      stepsTitle: 'من الرمز إلى البطاقة',
      messagesTitle: 'رسائل في وقتها',
      planTitle: 'الباقة',
      start: 'ابدأ المحل',
      steps: [
        ['01', 'امسح', 'العميل يمسح رمز المحل.'],
        ['02', 'انضم', 'يسجّل اسمه ورقمه من المتصفح.'],
        ['03', 'احفظ', 'تفتح بطاقته الرقمية فوراً.'],
        ['04', 'افتح', 'في الزيارة التالية يُظهر الرمز للكاشير.'],
      ],
      messages: [
        'غاب العميل 30 يوماً: تذكير بالزيارة، إذا وافق على الرسائل.',
        'أول تسجيل: رسالة ترحيب.',
        'عيد الميلاد: تهنئة تكتبها أنت. الهدية لا تُخترع تلقائياً.',
      ],
      plan: 'الأسعار المنشورة بالدولار: البداية 13 دولاراً شهرياً، برو 24 دولاراً، والأعمال 66 دولاراً. السنوي عشرة أضعاف الشهري. المحل الجديد يبدأ بتجربة برو لثلاثين يوماً بلا بطاقة. الدفع بالبطاقة غير مفعّل هنا إلى أن يُختبر مزود الدفع.',
      services: [
        ['بطاقة ولاء بهوية المحل', 'بطاقة أختام أو نقاط بألوان المحل. العميل يمسح رمز التسجيل من جواله بدون تحميل تطبيق.', 'تعمل الآن'],
        ['ختم واستبدال من المتصفح', 'الموظف يسجّل الدخول، يمسح بطاقة العميل أو يلصق الرمز، ثم يضيف الختم أو يستبدل المكافأة.', 'تعمل الآن'],
        ['صلاحيات لكل موظف', 'الكاشير يختم ويستبدل ويبحث عن العملاء. الفاتورة والإعدادات الحساسة تبقى لصاحب المحل.', 'تعمل الآن'],
        ['أرقام المحل', 'عدد العملاء، نسبة العائدين، الزيارات حسب اليوم وحسب الساعة، والمكافآت المستبدلة. الأرقام من العمليات المسجّلة.', 'تعمل الآن'],
        ['تذكير العميل الغائب', 'رسالة بعد 14 أو 30 يوماً بلا زيارة، وترحيب عند التسجيل، وتهنئة في يوم الميلاد. لا تُرسل إلا بموافقة العميل.', 'تعمل الآن'],
        ['آخر العمليات', 'سجل لكل ختم ومكافأة مع الوقت والموظف، وإمكانية عكس عملية الشراء في الدفتر.', 'تعمل الآن'],
        ['تصدير البيانات والحذف', 'تصدير العملاء إلى CSV، وملاحظات داخلية، وإخفاء بيانات العميل عند طلب الحذف.', 'تعمل الآن'],
        ['مواقع الفروع', 'حتى عدة فروع بإحداثياتها. تنبيه القرب على شاشة القفل يحتاج بطاقة محفظة موقّعة. الموقع لا يُتتبّع في الخلفية.', 'الموقع يُحفظ الآن'],
        ['محفظة آبل ومحفظة جوجل', 'البطاقة على الويب تعمل اليوم. الحفظ في المحفظة وإشعارات شاشة القفل يُفعّلان بعد شهادات آبل وحساب جوجل.', 'بانتظار الشهادات'],
      ],
    },
  },
} as const;

type Copy = (typeof copy)[Lang];

const LanguageContext = createContext<{ lang: Lang; text: Copy; toggle: () => void } | null>(null);

export function LanguageProvider({ initialLang, children }: { initialLang: Lang; children: ReactNode }) {
  const [lang, setLang] = useState<Lang>(initialLang);
  const pathname = usePathname();
  const landing = pathname === '/' || pathname === '/en';

  useEffect(() => {
    if (landing) return;
    const saved = window.localStorage.getItem('la_lang');
    if ((saved === 'ar' || saved === 'en') && saved !== lang) setLang(saved);
    // The saved choice is applied once, and only off the landing page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [landing]);

  useEffect(() => {
    if (landing) return;
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    window.localStorage.setItem('la_lang', lang);
    document.cookie = `la_lang=${lang};path=/;max-age=31536000;SameSite=Lax`;
  }, [lang, landing]);

  return (
    <LanguageContext.Provider value={{ lang, text: copy[lang], toggle: () => setLang((current) => (current === 'en' ? 'ar' : 'en')) }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const value = useContext(LanguageContext);
  if (!value) throw new Error('LanguageProvider is missing.');
  return value;
}

export function LanguageButton() {
  const { text, toggle } = useLanguage();
  const pathname = usePathname();
  if (pathname === '/' || pathname === '/en') return null;
  return (
    <button
      type="button"
      onClick={toggle}
      className="fixed end-4 top-4 z-50 rounded-full border border-line bg-card px-4 py-2 text-sm font-medium shadow-card"
    >
      {text.switchLabel}
    </button>
  );
}

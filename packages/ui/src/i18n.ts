export type Locale = 'en-US' | 'id-ID';

export const LOCALE_STORAGE_KEY = 'hone-destination-os-locale';

export const DEMO_SUITE_URLS = {
  storefront: 'https://hone-destination-os.vercel.app',
  admin: 'https://hone-destination-admin.vercel.app',
  pos: 'https://hone-destination-pos.vercel.app',
  gate: 'https://hone-destination-gate.vercel.app',
} as const;

export const UI_DICTIONARY = {
  'en-US': {
    // Shared navigation / demo switcher
    'nav.storefront': 'Storefront',
    'nav.admin': 'Admin Console',
    'nav.pos': 'POS Terminal',
    'nav.gate': 'Gate Scanner',
    'common.demoMode': 'Live Demo',
    'common.language': 'Language',
    // Storefront
    'sf.subtitle': 'Guest checkout without account signup · Instant Ed25519 QR pass.',
    'sf.visitDateLabel': 'Visit Date (Auto Weekday / Weekend Pricing)',
    'sf.weekdayBtn': 'Thu, Dec 3 (Weekday)',
    'sf.weekendBtn': 'Sat, Dec 5 (Weekend)',
    'sf.tabFeatured': 'Featured',
    'sf.tabAllIn': 'All-In (1)',
    'sf.tabTerusan': 'Zone Bundles (5)',
    'sf.tabEntrance': 'Entrance',
    'sf.tabRides': 'Single Rides (30)',
    'sf.checkoutTitle': 'Guest Checkout & Tax Summary',
    'sf.payBtn': 'Complete Demo Checkout',
    // Admin
    'admin.title': 'Destination Admin Console',
    'admin.subtitle': 'PBJT Tax Engine, 30 Rides Catalog, Quotas, Device Pairing & SPTPD CSV.',
    // POS
    'pos.title': 'Offline-First POS Terminal',
    'pos.subtitle': 'WebCrypto Ed25519 offline ticket minting, Blind Shift Closing & 58mm receipts.',
    // Gate
    'gate.title': 'Offline Gate Scanner PWA',
    'gate.subtitle': 'Cryptographic Ed25519 QR verification, multi-entitlement & anti-passback.',
  },
  'id-ID': {
    // Shared navigation / demo switcher
    'nav.storefront': 'Storefront',
    'nav.admin': 'Admin Console',
    'nav.pos': 'POS Terminal',
    'nav.gate': 'Gate Scanner',
    'common.demoMode': 'Demo Interaktif',
    'common.language': 'Bahasa',
    // Storefront
    'sf.subtitle': 'Guest Checkout tanpa wajib akun · QR Ed25519 instan ke WhatsApp & Email.',
    'sf.visitDateLabel': 'Tanggal Kunjungan (Tarif Otomatis Weekday / Weekend)',
    'sf.weekdayBtn': 'Kam, 3 Des (Weekday)',
    'sf.weekendBtn': 'Sab, 5 Des (Weekend)',
    'sf.tabFeatured': 'Paket Utama',
    'sf.tabAllIn': 'All-In (1)',
    'sf.tabTerusan': 'Paket Terusan (5)',
    'sf.tabEntrance': 'Tiket Masuk',
    'sf.tabRides': 'Wahana Satuan (30)',
    'sf.checkoutTitle': 'Checkout Pengunjung & Rincian PBJT',
    'sf.payBtn': 'Proses Checkout Demo',
    // Admin
    'admin.title': 'Admin Console Destinasi',
    'admin.subtitle': 'Engine PBJT, Katalog 30 Wahana, Kuota, Pairing Perangkat & CSV SPTPD.',
    // POS
    'pos.title': 'POS Terminal Offline-First',
    'pos.subtitle': 'Penerbitan tiket Ed25519 offline, Blind Shift Closing & struk thermal 58mm.',
    // Gate
    'gate.title': 'Gate Scanner PWA Offline',
    'gate.subtitle': 'Verifikasi QR Ed25519 kriptografis, multi-entitlement & anti-passback.',
  },
} as const;

export type DictKey = keyof (typeof UI_DICTIONARY)['en-US'];

export function readSavedLocale(): Locale {
  if (typeof window === 'undefined') return 'en-US';
  try {
    return window.localStorage.getItem(LOCALE_STORAGE_KEY) === 'id-ID' ? 'id-ID' : 'en-US';
  } catch {
    return 'en-US';
  }
}

export function saveLocale(locale: Locale): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    document.documentElement.lang = locale === 'id-ID' ? 'id' : 'en';
  } catch {
    // ignore storage errors
  }
}

export function tUi(locale: Locale, key: DictKey): string {
  return UI_DICTIONARY[locale][key] ?? UI_DICTIONARY['en-US'][key];
}

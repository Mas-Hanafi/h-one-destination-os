/**
 * H One Destination OS — Tactile Neumorphism (Soft UI) Design Tokens
 * Combines soft extruded/inset surfaces with WCAG high-contrast text
 * and outdoor sunlight overrides for the Gate Scanner PWA.
 */

export const DESIGN_TOKENS = {
  theme: 'neumorphism-soft-ui',
  surface: {
    canvas: '#E8EEF3',
    elevated: '#ECF1F6',
    insetWell: '#DFE7EE',
    highlightBorder: 'rgba(255, 255, 255, 0.72)',
  },
  shadow: {
    raised: '8px 8px 16px #C5D0DC, -8px -8px 16px #FFFFFF',
    raisedSm: '4px 4px 10px #C5D0DC, -4px -4px 10px #FFFFFF',
    inset: 'inset 5px 5px 10px #C5D0DC, inset -5px -5px 10px #FFFFFF',
    insetSm: 'inset 3px 3px 6px #C5D0DC, inset -3px -3px 6px #FFFFFF',
    primaryGlow: '6px 6px 14px rgba(13, 110, 110, 0.28), -4px -4px 10px #FFFFFF',
  },
  radius: {
    sm: '12px',
    md: '18px',
    lg: '24px',
    pill: '9999px',
  },
  brand: {
    primary: '#0D6E6E',
    primaryHover: '#0A5555',
    surfaceTint: '#DCEEEC',
  },
  neutral: {
    ink: '#0F172A',
    muted: '#475569',
    subtle: '#64748B',
  },
  semantic: {
    admittedBg: '#16A34A',
    admittedText: '#FFFFFF',
    rejectedBg: '#DC2626',
    rejectedText: '#FFFFFF',
    warningBg: '#F59E0B',
    warningText: '#0F172A',
  },
} as const;

export function formatIdr(minorUnits: number, locale: 'id-ID' | 'en-US' = 'en-US'): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(minorUnits);
}

export {
  DEMO_SUITE_URLS,
  LOCALE_STORAGE_KEY,
  UI_DICTIONARY,
  readSavedLocale,
  saveLocale,
  tUi,
  type DictKey,
  type Locale,
} from './i18n.ts';

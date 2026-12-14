/**
 * Locale-aware formatting utilities.
 *
 * Pricing note: all Stripe transactions are settled in USD. The local-currency
 * figures returned by `formatCurrencyApprox` are display-only estimates so
 * users can gauge cost in their home currency. Never use them for checkout.
 *
 * Exchange rates below are illustrative order-of-magnitude figures, refreshed
 * manually. For live rates, replace APPROX_RATES from an exchange-rate API.
 */

import type { SupportedLanguageCode } from './localeConfig.js';

// ── Approximate USD exchange rates (display only, not for settlement) ─────────
const APPROX_RATES: Record<string, number> = {
  USD: 1,
  RUB: 92,
  CNY: 7.3,
  EUR: 0.92,
  GBP: 0.79,
  JPY: 153,
  BRL: 5.1,
  UAH: 39,
  SAR: 3.75,
};

// ── Per-locale config ─────────────────────────────────────────────────────────
export interface LocaleConfig {
  /** BCP 47 locale tag used for Intl APIs */
  intlLocale: string;
  /** ISO 4217 currency code */
  currency: string;
  /** Symbol for compact display */
  symbol: string;
  /** Text direction */
  dir: 'ltr' | 'rtl';
  /** Whether to show the approximate local currency alongside USD */
  showLocalApprox: boolean;
}

const LOCALE_CONFIG: Record<SupportedLanguageCode, LocaleConfig> = {
  en: { intlLocale: 'en-US', currency: 'USD', symbol: '$', dir: 'ltr', showLocalApprox: false },
  ru: { intlLocale: 'ru-RU', currency: 'RUB', symbol: '₽', dir: 'ltr', showLocalApprox: true },
  zh: { intlLocale: 'zh-CN', currency: 'CNY', symbol: '¥', dir: 'ltr', showLocalApprox: true },
  es: { intlLocale: 'es-ES', currency: 'EUR', symbol: '€', dir: 'ltr', showLocalApprox: true },
  fr: { intlLocale: 'fr-FR', currency: 'EUR', symbol: '€', dir: 'ltr', showLocalApprox: true },
  de: { intlLocale: 'de-DE', currency: 'EUR', symbol: '€', dir: 'ltr', showLocalApprox: true },
  uk: { intlLocale: 'uk-UA', currency: 'UAH', symbol: '₴', dir: 'ltr', showLocalApprox: true },
  'pt-BR': {
    intlLocale: 'pt-BR',
    currency: 'BRL',
    symbol: 'R$',
    dir: 'ltr',
    showLocalApprox: true,
  },
  it: { intlLocale: 'it-IT', currency: 'EUR', symbol: '€', dir: 'ltr', showLocalApprox: true },
  nl: { intlLocale: 'nl-NL', currency: 'EUR', symbol: '€', dir: 'ltr', showLocalApprox: true },
  ja: { intlLocale: 'ja-JP', currency: 'JPY', symbol: '¥', dir: 'ltr', showLocalApprox: true },
  ar: { intlLocale: 'ar-SA', currency: 'SAR', symbol: '﷼', dir: 'rtl', showLocalApprox: true },
};

export function getLocaleConfig(lang: string): LocaleConfig {
  return LOCALE_CONFIG[lang as SupportedLanguageCode] ?? LOCALE_CONFIG.en;
}

// ── Currency formatting ───────────────────────────────────────────────────────

/**
 * Format a USD amount using the target locale's currency.
 * Returns an object with both the USD canonical string and the local approx.
 */
export function formatCurrencyBoth(
  usdAmount: number,
  lang: string
): { usd: string; local: string | null; showLocal: boolean } {
  const cfg = getLocaleConfig(lang);

  const usd = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: usdAmount % 1 === 0 ? 0 : 2,
  }).format(usdAmount);

  if (!cfg.showLocalApprox || cfg.currency === 'USD') {
    return { usd, local: null, showLocal: false };
  }

  const rate = APPROX_RATES[cfg.currency] ?? 1;
  const localAmount = usdAmount * rate;

  const local = new Intl.NumberFormat(cfg.intlLocale, {
    style: 'currency',
    currency: cfg.currency,
    maximumFractionDigits: cfg.currency === 'JPY' ? 0 : 0,
  }).format(localAmount);

  return { usd, local, showLocal: true };
}

/**
 * Compact: returns just the primary display string.
 * For en → "$49", for ru → "~₽4 508/мес" (when period provided).
 */
export function formatCurrencyDisplay(usdAmount: number, lang: string, period?: string): string {
  const { usd, local, showLocal } = formatCurrencyBoth(usdAmount, lang);
  if (!showLocal || !local) return period ? `${usd}/${period}` : usd;
  return period ? `~${local}/${period}` : `~${local}`;
}

// ── Date formatting ───────────────────────────────────────────────────────────

export function formatDate(
  date: Date | string | null | undefined,
  lang: string,
  style: 'short' | 'medium' | 'long' = 'medium'
): string {
  if (!date) return '—';
  const d = typeof date === 'string' ? new Date(date) : date;
  if (isNaN(d.getTime())) return '—';

  const cfg = getLocaleConfig(lang);
  const opts: Intl.DateTimeFormatOptions =
    style === 'short'
      ? { month: 'short', day: 'numeric' }
      : style === 'long'
        ? { year: 'numeric', month: 'long', day: 'numeric' }
        : { year: 'numeric', month: 'short', day: 'numeric' };

  return new Intl.DateTimeFormat(cfg.intlLocale, opts).format(d);
}

export function formatDateTime(date: Date | string | null | undefined, lang: string): string {
  if (!date) return '—';
  const d = typeof date === 'string' ? new Date(date) : date;
  if (isNaN(d.getTime())) return '—';
  const cfg = getLocaleConfig(lang);
  return new Intl.DateTimeFormat(cfg.intlLocale, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

// ── Number formatting ─────────────────────────────────────────────────────────

export function formatNumber(n: number, lang: string): string {
  const cfg = getLocaleConfig(lang);
  return new Intl.NumberFormat(cfg.intlLocale).format(n);
}

export function formatPercent(n: number, lang: string, decimals = 0): string {
  const cfg = getLocaleConfig(lang);
  return new Intl.NumberFormat(cfg.intlLocale, {
    style: 'percent',
    maximumFractionDigits: decimals,
  }).format(n / 100);
}

// ── RTL / CJK helpers ─────────────────────────────────────────────────────────

export function isRTL(lang: string): boolean {
  return getLocaleConfig(lang).dir === 'rtl';
}

/** True for CJK languages where font/line-height adjustments may be needed */
export function isCJK(lang: string): boolean {
  return lang === 'zh' || lang === 'ja';
}

/** CSS class additions for CJK readability */
export function cjkClass(lang: string): string {
  return isCJK(lang) ? 'tracking-normal leading-loose' : '';
}

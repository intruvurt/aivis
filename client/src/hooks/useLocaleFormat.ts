import { useTranslation } from 'react-i18next';
import { useMemo } from 'react';
import {
  formatCurrencyBoth,
  formatCurrencyDisplay,
  formatDate,
  formatDateTime,
  formatNumber,
  formatPercent,
  getLocaleConfig,
  isRTL,
  isCJK,
  cjkClass,
} from '../i18n/localeFormat.js';

export type {} from '../i18n/localeFormat.js';

/**
 * React hook that returns locale-aware formatting functions bound to the
 * user's currently active i18n language. All functions are stable references
 * (memoised on language change only).
 */
export function useLocaleFormat() {
  const { i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? i18n.language ?? 'en';

  return useMemo(
    () => ({
      lang,
      config: getLocaleConfig(lang),
      rtl: isRTL(lang),
      cjk: isCJK(lang),
      cjkClass: cjkClass(lang),

      /** USD amount → { usd: "$49", local: "~₽4 508", showLocal: true } */
      currencyBoth: (usd: number) => formatCurrencyBoth(usd, lang),

      /**
       * Compact display string. Returns the local-currency approx for non-USD
       * locales, or the USD string for EN.
       * @param usd   Amount in US dollars
       * @param period  Optional period suffix, e.g. "mo" or "мес"
       */
      currency: (usd: number, period?: string) => formatCurrencyDisplay(usd, lang, period),

      /** USD always — for contexts where the canonical price must be shown */
      usd: (amount: number) => `$${amount}`,

      date: (d: Date | string | null | undefined, style?: 'short' | 'medium' | 'long') =>
        formatDate(d, lang, style),

      dateTime: (d: Date | string | null | undefined) => formatDateTime(d, lang),

      number: (n: number) => formatNumber(n, lang),

      percent: (n: number, decimals?: number) => formatPercent(n, lang, decimals),
    }),
    [lang]
  );
}

export default useLocaleFormat;

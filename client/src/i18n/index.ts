import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';

import en from './en.json';
import {
  DEFAULT_LANGUAGE,
  SUPPORTED_LANGUAGES,
  getTextDirection,
  normalizeLanguageCode,
} from './localeConfig.js';

export { DEFAULT_LANGUAGE, SUPPORTED_LANGUAGES, getTextDirection, normalizeLanguageCode };
export type { SupportedLanguage, SupportedLanguageCode } from './localeConfig.js';

const languageLoaders: Record<string, () => Promise<Record<string, unknown>>> = {
  ru: () => import('./ru.json').then((m) => m.default),
  zh: () => import('./zh.json').then((m) => m.default),
  es: () => import('./es.json').then((m) => m.default),
  fr: () => import('./fr.json').then((m) => m.default),
  de: () => import('./de.json').then((m) => m.default),
  uk: () => import('./uk.json').then((m) => m.default),
  'pt-BR': () => import('./pt-BR.json').then((m) => m.default),
  it: () => import('./it.json').then((m) => m.default),
  nl: () => import('./nl.json').then((m) => m.default),
  ja: () => import('./ja.json').then((m) => m.default),
  ar: () => import('./ar.json').then((m) => m.default),
};

async function loadLanguage(lang: string): Promise<void> {
  const normalized = normalizeLanguageCode(lang);
  if (normalized === 'en' || i18n.hasResourceBundle(normalized, 'translation')) return;
  const loader = languageLoaders[normalized];
  if (!loader) return;
  const resources = await loader();
  i18n.addResourceBundle(normalized, 'translation', resources, true, true);
}

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: {
      en: { translation: en },
    },
    supportedLngs: SUPPORTED_LANGUAGES.map((language) => language.code),
    nonExplicitSupportedLngs: true,
    fallbackLng: DEFAULT_LANGUAGE,
    interpolation: { escapeValue: false },
    detection: {
      order: ['localStorage', 'navigator'],
      caches: ['localStorage'],
      lookupLocalStorage: 'aivis-lang',
      convertDetectedLanguage: (language: string) => normalizeLanguageCode(language),
    },
  });

i18n.on('initialized', () => {
  const lang = i18n.language;
  if (lang && lang !== 'en') {
    void loadLanguage(lang);
  }
});

i18n.on('languageChanged', (language) => {
  const normalized = normalizeLanguageCode(language);
  document.documentElement.lang = normalized;
  document.documentElement.dir = getTextDirection(normalized);
  void loadLanguage(language);
});

export default i18n;

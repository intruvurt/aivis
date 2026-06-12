import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';

import en from './en.json';
import ru from './ru.json';
import zh from './zh.json';
import es from './es.json';
import fr from './fr.json';
import de from './de.json';
import uk from './uk.json';
import ptBR from './pt-BR.json';
import it from './it.json';
import nl from './nl.json';
import ja from './ja.json';
import ar from './ar.json';
import {
  DEFAULT_LANGUAGE,
  SUPPORTED_LANGUAGES,
  getTextDirection,
  normalizeLanguageCode,
} from './localeConfig';

export { DEFAULT_LANGUAGE, SUPPORTED_LANGUAGES, getTextDirection, normalizeLanguageCode };
export type { SupportedLanguage, SupportedLanguageCode } from './localeConfig';

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: {
      en: { translation: en },
      ru: { translation: ru },
      zh: { translation: zh },
      es: { translation: es },
      fr: { translation: fr },
      de: { translation: de },
      uk: { translation: uk },
      'pt-BR': { translation: ptBR },
      it: { translation: it },
      nl: { translation: nl },
      ja: { translation: ja },
      ar: { translation: ar },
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

i18n.on('languageChanged', (language) => {
  const normalized = normalizeLanguageCode(language);
  document.documentElement.lang = normalized;
  document.documentElement.dir = getTextDirection(normalized);
});

export default i18n;

export type SupportedLanguageCode =
  | 'en'
  | 'ru'
  | 'zh'
  | 'es'
  | 'fr'
  | 'de'
  | 'uk'
  | 'pt-BR'
  | 'it'
  | 'nl'
  | 'ja'
  | 'ar';

export interface SupportedLanguage {
  code: SupportedLanguageCode;
  label: string;
  nativeLabel: string;
  flag: string;
  dir?: 'ltr' | 'rtl';
  aliases?: readonly string[];
}

export const SUPPORTED_LANGUAGES = [
  { code: 'en', label: 'English', nativeLabel: 'English', flag: '🇺🇸', aliases: ['en-US', 'en-GB'] },
  { code: 'ru', label: 'Russian', nativeLabel: 'Русский', flag: '🇷🇺', aliases: ['ru-RU'] },
  { code: 'zh', label: 'Chinese (Simplified)', nativeLabel: '简体中文', flag: '🇨🇳', aliases: ['zh-CN', 'zh-Hans'] },
  { code: 'es', label: 'Spanish', nativeLabel: 'Español', flag: '🇪🇸', aliases: ['es-ES', 'es-MX'] },
  { code: 'fr', label: 'French', nativeLabel: 'Français', flag: '🇫🇷', aliases: ['fr-FR', 'fr-CA'] },
  { code: 'de', label: 'German', nativeLabel: 'Deutsch', flag: '🇩🇪', aliases: ['de-DE'] },
  { code: 'uk', label: 'Ukrainian', nativeLabel: 'Українська', flag: '🇺🇦', aliases: ['ua'] },
  {
    code: 'pt-BR',
    label: 'Portuguese (Brazil)',
    nativeLabel: 'Português (BR)',
    flag: '🇧🇷',
    aliases: ['pt', 'pt-BR', 'pt-PT'],
  },
  { code: 'it', label: 'Italian', nativeLabel: 'Italiano', flag: '🇮🇹', aliases: ['it-IT'] },
  { code: 'nl', label: 'Dutch', nativeLabel: 'Nederlands', flag: '🇳🇱', aliases: ['nl-NL'] },
  { code: 'ja', label: 'Japanese', nativeLabel: '日本語', flag: '🇯🇵', aliases: ['ja-JP'] },
  {
    code: 'ar',
    label: 'Arabic',
    nativeLabel: 'العربية',
    flag: '🇸🇦',
    dir: 'rtl',
    aliases: ['ar-SA', 'ar-EG'],
  },
] as const satisfies readonly SupportedLanguage[];

export const DEFAULT_LANGUAGE: SupportedLanguageCode = 'en';

const RTL_LANGUAGES = new Set<string>(['ar']);

export function normalizeLanguageCode(input?: string | null): SupportedLanguageCode {
  const raw = String(input || DEFAULT_LANGUAGE).trim();
  if (!raw) return DEFAULT_LANGUAGE;
  const lower = raw.toLowerCase();

  for (const language of SUPPORTED_LANGUAGES) {
    if (language.code.toLowerCase() === lower) return language.code;
    if (language.aliases?.some((alias) => alias.toLowerCase() === lower)) return language.code;
  }

  const base = lower.split('-')[0];
  const byBase = SUPPORTED_LANGUAGES.find(
    (language) => language.code.toLowerCase().split('-')[0] === base
  );
  return byBase?.code || DEFAULT_LANGUAGE;
}

export function resolveSupportedLanguage(input?: string | null): SupportedLanguage {
  const code = normalizeLanguageCode(input);
  return SUPPORTED_LANGUAGES.find((language) => language.code === code) || SUPPORTED_LANGUAGES[0];
}

export function getTextDirection(input?: string | null): 'ltr' | 'rtl' {
  const language = resolveSupportedLanguage(input);
  return language.dir || (RTL_LANGUAGES.has(language.code.split('-')[0]) ? 'rtl' : 'ltr');
}

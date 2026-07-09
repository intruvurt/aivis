import React, { useState, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Globe } from 'lucide-react';
import { SUPPORTED_LANGUAGES, getTextDirection, normalizeLanguageCode } from '../i18n/index.js';

export default function LanguageSwitcher() {
  const { i18n, t } = useTranslation();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const normalizedCode = normalizeLanguageCode(i18n.resolvedLanguage || i18n.language || 'en');

  const currentLang =
    SUPPORTED_LANGUAGES.find((language) => language.code === normalizedCode) ||
    SUPPORTED_LANGUAGES[0];

  useEffect(() => {
    document.documentElement.lang = currentLang.code;
    document.documentElement.dir = getTextDirection(currentLang.code);
  }, [currentLang.code]);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  return (
    <div ref={ref} className="relative flex-shrink-0">
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/8 transition-colors text-xs"
        aria-label={t('language.change', 'Change language')}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={t('language.change', 'Change language')}
        type="button"
      >
        <Globe className="w-3.5 h-3.5" />
        <span className="text-sm" aria-hidden="true">
          {currentLang.flag}
        </span>
        <span className="hidden sm:inline uppercase tracking-wide font-medium">
          {currentLang.code}
        </span>
      </button>

      {open && (
        <div
          className="absolute top-full mt-1 z-50 w-56 rounded-xl border border-white/10 bg-[#0f1629] shadow-2xl overflow-hidden left-0 sm:right-0 sm:left-auto"
          role="listbox"
          aria-label={t('language.select', 'Select interface language')}
        >
          <div className="px-3 py-2 text-[11px] uppercase tracking-[0.12em] text-white/40 border-b border-white/8">
            {t('language.translatedCoverage', 'Main traffic pages localized')}
          </div>
          {SUPPORTED_LANGUAGES.map((lang) => {
            const selected = normalizedCode === lang.code;
            return (
              <button
                key={lang.code}
                onClick={() => {
                  void i18n.changeLanguage(lang.code);
                  document.documentElement.lang = lang.code;
                  document.documentElement.dir = getTextDirection(lang.code);
                  setOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm hover:bg-white/5 transition ${
                  selected ? 'bg-cyan-500/10 text-cyan-300' : 'text-white/70'
                }`}
                role="option"
                aria-selected={selected}
                type="button"
              >
                <span className="text-base" aria-hidden="true">
                  {lang.flag}
                </span>
                <span className="flex min-w-0 flex-1 flex-col text-left leading-tight">
                  <span>{lang.nativeLabel}</span>
                  <span className="text-[11px] text-white/40">{lang.label}</span>
                </span>
                {selected && <span className="ml-auto text-cyan-400 text-xs">&#10003;</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

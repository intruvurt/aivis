import React, { useState, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Globe } from 'lucide-react';
import { SUPPORTED_LANGUAGES } from '../i18n';

export default function LanguageSwitcher() {
  const { i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const normalizedLanguage = (i18n.resolvedLanguage || i18n.language || 'en').toLowerCase();
  const normalizedCode = normalizedLanguage.split('-')[0];

  const currentLang =
    SUPPORTED_LANGUAGES.find((l) => l.code === normalizedLanguage) ||
    SUPPORTED_LANGUAGES.find((l) => l.code === normalizedCode) ||
    SUPPORTED_LANGUAGES[0];

  useEffect(() => {
    document.documentElement.lang = currentLang.code;
  }, [currentLang.code]);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/8 transition-colors text-xs"
        aria-label="Change language"
        title="Change language"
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
        <div className="absolute right-0 top-full mt-1 z-50 w-44 rounded-xl border border-white/10 bg-[#0f1629] shadow-2xl overflow-hidden">
          {SUPPORTED_LANGUAGES.map((lang) => (
            <button
              key={lang.code}
              onClick={() => {
                i18n.changeLanguage(lang.code);
                document.documentElement.lang = lang.code;
                setOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm hover:bg-white/5 transition ${
                normalizedCode === lang.code ? 'bg-cyan-500/10 text-cyan-300' : 'text-white/70'
              }`}
            >
              <span className="text-base">{lang.flag}</span>
              <span>{lang.label}</span>
              {normalizedCode === lang.code && (
                <span className="ml-auto text-cyan-400 text-xs">&#10003;</span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

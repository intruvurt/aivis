import React from 'react';
import { useEffectiveTheme } from '../stores/settingsStore.js';

interface ThemeScopeProps {
  scope: string;
  className?: string;
  children: React.ReactNode;
}

export default function ThemeScope({ scope, className = '', children }: ThemeScopeProps) {
  const effectiveTheme = useEffectiveTheme();
  const isLightTheme = effectiveTheme === 'light';

  return (
    <div
      className={`${scope} theme-scope ${isLightTheme ? 'theme-scope--light' : 'theme-scope--dark'} ${
        isLightTheme ? `${scope}--light` : `${scope}--dark`
      } ${className}`.trim()}
    >
      {children}
    </div>
  );
}

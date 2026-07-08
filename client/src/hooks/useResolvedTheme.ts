import { useEffect, useState } from 'react';
import { useTheme } from '../stores/settingsStore.js';

type ResolvedTheme = 'light' | 'dark';

function getSystemTheme(): ResolvedTheme {
  if (typeof window === 'undefined') return 'dark';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/**
 * Returns the effective theme (`light` | `dark`) for the current user setting.
 * Handles live OS theme changes when user preference is set to `system`.
 */
export function useResolvedTheme(): ResolvedTheme {
  const theme = useTheme();
  const [resolved, setResolved] = useState<ResolvedTheme>(() =>
    theme === 'system' ? getSystemTheme() : theme
  );

  useEffect(() => {
    if (theme !== 'system') {
      setResolved(theme);
      return;
    }

    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const sync = () => setResolved(media.matches ? 'dark' : 'light');

    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, [theme]);

  return resolved;
}

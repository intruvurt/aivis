import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuthStore } from '../stores/authStore.js';

type UseAuthSessionRestoreOptions = {
  enabled?: boolean;
  autoRun?: boolean;
};

// React StrictMode and repeated hook usage can mount this hook many times.
// Keep auto-restore to one probe per cooldown window to avoid refresh request storms.
let hasTabAutoRestoreAttempted = false;
let hasTabAutoRestoreAttemptedAt = 0;
const AUTO_RESTORE_RETRY_COOLDOWN_MS = 30_000;

export function useAuthSessionRestore(options: UseAuthSessionRestoreOptions = {}) {
  const { enabled = true, autoRun = true } = options;
  const isHydrated = useAuthStore((s) => s.isHydrated);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const refreshUser = useAuthStore((s) => s.refreshUser);

  const hasAutoAttemptedRef = useRef(false);
  const [isRestoring, setIsRestoring] = useState(false);

  const restoreSession = useCallback(async () => {
    setIsRestoring(true);
    try {
      return await refreshUser({ force: true });
    } finally {
      setIsRestoring(false);
    }
  }, [refreshUser]);

  useEffect(() => {
    const now = Date.now();
    const stillInCooldown =
      hasTabAutoRestoreAttempted &&
      now - hasTabAutoRestoreAttemptedAt < AUTO_RESTORE_RETRY_COOLDOWN_MS;

    if (
      !enabled ||
      !autoRun ||
      !isHydrated ||
      isAuthenticated ||
      hasAutoAttemptedRef.current ||
      stillInCooldown
    ) {
      return;
    }

    hasAutoAttemptedRef.current = true;
    hasTabAutoRestoreAttempted = true;
    hasTabAutoRestoreAttemptedAt = now;
    void (async () => {
      const ok = await restoreSession();
      if (!ok) {
        hasAutoAttemptedRef.current = false;
      }
    })();
  }, [enabled, autoRun, isHydrated, isAuthenticated, restoreSession]);

  return {
    isHydrated,
    isAuthenticated,
    isRestoring,
    restoreSession,
  };
}

export default useAuthSessionRestore;

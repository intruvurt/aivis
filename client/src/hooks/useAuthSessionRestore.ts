import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuthStore } from '../stores/authStore';

type UseAuthSessionRestoreOptions = {
  enabled?: boolean;
  autoRun?: boolean;
};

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
    if (!enabled || !autoRun || !isHydrated || isAuthenticated || hasAutoAttemptedRef.current) {
      return;
    }

    hasAutoAttemptedRef.current = true;
    void restoreSession();
  }, [enabled, autoRun, isHydrated, isAuthenticated, restoreSession]);

  return {
    isHydrated,
    isAuthenticated,
    isRestoring,
    restoreSession,
  };
}

export default useAuthSessionRestore;

import React, { useEffect } from 'react';
import { useAuthStore } from '../stores/authStore.js';

export default function ResetAuth() {
  useEffect(() => {
    try {
      sessionStorage.removeItem('auth-storage');
      sessionStorage.removeItem('aivis_auth_v1');
      sessionStorage.removeItem('aivis_auth_v2');
      // Also clear legacy localStorage keys
      localStorage.removeItem('auth-storage');
      localStorage.removeItem('aivis_auth_v1');
      localStorage.removeItem('aivis_auth_v2');
    } catch {
      // best-effort; failure here is non-fatal
    }
    useAuthStore.getState().logout();
    window.location.href = '/auth?mode=signin';
  }, []);

  return (
    <div className="flex flex-1 items-center justify-center text-white/55 text-sm">Resetting…</div>
  );
}

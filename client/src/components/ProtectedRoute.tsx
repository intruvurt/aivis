import React, { useMemo } from "react";
import { Link, useLocation } from "react-router-dom";
import { useAuthStore } from "../stores/authStore";
import AppBootLoader from "./AppBootLoader";

function isTokenExpired(token: string): boolean {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return true;
    const payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
    if (!payload.exp) return false;
    // Allow 30s buffer to avoid race with in-flight requests
    return payload.exp * 1000 < Date.now() - 30_000;
  } catch {
    return true;
  }
}

const ProtectedRoute = ({ children }: { children: React.ReactNode }) => {
  const token = useAuthStore((s) => s.token);
  const isHydrated = useAuthStore((s) => s.isHydrated);
  const location = useLocation();

  const redirectTarget = useMemo(
    () => `${location.pathname}${location.search}${location.hash}`,
    [location.pathname, location.search, location.hash]
  );

  const signInHref = useMemo(() => {
    const params = new URLSearchParams({
      mode: "signin",
      redirect: redirectTarget,
    });
    return `/auth?${params.toString()}`;
  }, [redirectTarget]);

  // Wait for auth store to rehydrate before deciding — only blocks /app/* routes, not public pages
  if (!isHydrated) {
    return <AppBootLoader />;
  }

  if (!token || isTokenExpired(token)) {
    return (
      <main className="min-h-[70vh] bg-[#05070d] px-6 py-14 text-[#f4f7fb]">
        <div className="mx-auto max-w-2xl rounded-2xl border border-[#c8a96e]/30 bg-[#0b1020]/80 p-8 shadow-2xl backdrop-blur">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#c8a96e]">Scan Access Required</p>
          <h1 className="mt-3 text-2xl font-semibold text-white">Sign in to continue to the scan flow</h1>
          <p className="mt-3 text-sm leading-6 text-[#b6bfd4]">
            The scan lifecycle requires an authenticated workspace session so usage limits, evidence traceability, and
            scan records are tied to a verified account.
          </p>

          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              to={signInHref}
              className="inline-flex items-center rounded-lg bg-[#c8a96e] px-5 py-2.5 text-sm font-semibold text-[#1a1208] transition hover:bg-[#d8b984]"
            >
              Continue to Sign In
            </Link>
            <Link
              to="/"
              className="inline-flex items-center rounded-lg border border-[#c8a96e]/35 px-5 py-2.5 text-sm font-medium text-[#f0e4c8] transition hover:border-[#c8a96e]/70 hover:bg-[#c8a96e]/10"
            >
              Back to Home
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return <>{children}</>;
};

export default ProtectedRoute;

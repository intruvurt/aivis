import React, { useEffect, useState } from 'react';
import { useWorkspaceStore } from '../stores/workspaceStore.js';
import { useAuthStore } from '../stores/authStore.js';

/**
 * Lets the user pick which site the app is working on.
 * The choice is stored in the workspace store and survives reloads.
 * Pages should read `activeSiteId`, not the last audit's URL.
 */
export default function SiteSwitcher() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const activeWorkspaceId = useWorkspaceStore((s) => s.activeWorkspaceId);
  const sites = useWorkspaceStore((s) => s.sites);
  const activeSiteId = useWorkspaceStore((s) => s.activeSiteId);
  const setActiveSiteId = useWorkspaceStore((s) => s.setActiveSiteId);
  const fetchSites = useWorkspaceStore((s) => s.fetchSites);
  const addSite = useWorkspaceStore((s) => s.addSite);

  const [loading, setLoading] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newDomain, setNewDomain] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isAuthenticated || !activeWorkspaceId) return;
    let cancelled = false;
    setLoading(true);
    fetchSites().finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, activeWorkspaceId, fetchSites]);

  if (!isAuthenticated) return null;

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const domain = newDomain.trim();
    if (!domain) return;
    setError(null);
    setAdding(true);
    try {
      await addSite(domain);
      setNewDomain('');
    } catch {
      setError('Could not add that site. Check the domain and try again.');
    } finally {
      setAdding(false);
    }
  }

  return (
    <div className="hidden md:flex items-center gap-2" aria-live="polite">
      {loading ? (
        <span className="text-[11px] text-[color:var(--text-muted)]">Loading sites…</span>
      ) : sites.length === 0 ? (
        <span className="text-[11px] text-[color:var(--text-muted)]">No site yet</span>
      ) : (
        <label className="flex items-center gap-1.5 text-[11px] text-[color:var(--text-dim)]">
          <span className="sr-only">Active site</span>
          <select
            value={activeSiteId ?? ''}
            onChange={(e) => setActiveSiteId(e.target.value || null)}
            className="max-w-[12rem] rounded-xl border border-[color:var(--border)] bg-[rgba(17,24,20,0.78)] px-2 py-1 text-[11px] text-[color:var(--text)]"
            aria-label="Active site"
          >
            {sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label || s.domain}
              </option>
            ))}
          </select>
        </label>
      )}
      <form onSubmit={handleAdd} className="flex items-center gap-1">
        <label className="sr-only" htmlFor="site-switcher-domain">
          Add a site domain
        </label>
        <input
          id="site-switcher-domain"
          type="text"
          value={newDomain}
          onChange={(e) => setNewDomain(e.target.value)}
          placeholder="example.com"
          className="w-32 rounded-xl border border-[color:var(--border)] bg-[rgba(17,24,20,0.78)] px-2 py-1 text-[11px] text-[color:var(--text)]"
          autoComplete="off"
        />
        <button
          type="submit"
          disabled={adding || !newDomain.trim()}
          className="rounded-xl border border-[color:var(--border)] px-2 py-1 text-[11px] text-[color:var(--text-dim)] hover:text-[color:var(--text)] disabled:opacity-50"
        >
          {adding ? 'Adding…' : 'Add site'}
        </button>
      </form>
      {error && (
        <span role="alert" className="text-[11px] text-red-300">
          {error}
        </span>
      )}
    </div>
  );
}

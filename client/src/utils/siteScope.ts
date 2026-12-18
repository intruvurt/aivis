import { useWorkspaceStore } from '../stores/workspaceStore.js';

/**
 * Per-site isolation on the client.
 *
 * Pages that show "the site" must read the site picked in the top bar, not the
 * last audited URL. The server checks the id against workspace membership.
 * With no site picked (or the workspace has no sites yet) requests go out
 * without site_id and the server keeps its user-wide behaviour.
 */

/** Append site_id to an API path, keeping any existing query string. */
export function withSiteId(path: string, siteId: string | null | undefined): string {
  const id = String(siteId || '').trim();
  if (!id) return path;
  const sep = path.includes('?') ? '&' : '?';
  return `${path}${sep}site_id=${encodeURIComponent(id)}`;
}

/** Host of a URL without scheme or "www.", lowercased; '' if unparsable. */
export function siteHostOf(url: string | null | undefined): string {
  const raw = String(url || '').trim();
  if (!raw) return '';
  try {
    const parsed = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
    return parsed.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** Same rule as the server: the domain itself or any subdomain of it. */
export function urlBelongsToSite(url: string | null | undefined, domain: string | null | undefined): boolean {
  const host = siteHostOf(url);
  const d = String(domain || '').trim().toLowerCase();
  if (!host || !d) return false;
  return host === d || host.endsWith(`.${d}`);
}

/**
 * URL a page should target for a site: the last analysed URL when it belongs
 * to the site, else the site's home page. '' when no site is picked.
 */
export function siteTargetUrl(domain: string | null | undefined, latestUrl: string | null | undefined): string {
  const d = String(domain || '').trim().toLowerCase();
  if (!d) return '';
  return urlBelongsToSite(latestUrl, d) ? String(latestUrl).trim() : `https://${d}/`;
}

export interface ActiveSite {
  id: string;
  domain: string;
  label: string | null;
}

/**
 * The picked site, only once it is confirmed to be in the loaded sites list,
 * so a stale id kept from an earlier session is never sent.
 */
export function useActiveSite(): ActiveSite | null {
  const activeSiteId = useWorkspaceStore((s) => s.activeSiteId);
  const sites = useWorkspaceStore((s) => s.sites);
  const site = sites.find((s) => s.id === activeSiteId);
  return site ? { id: site.id, domain: site.domain, label: site.label ?? null } : null;
}

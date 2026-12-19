/**
 * Pure helpers for the Home (ALOE) dashboard, kept out of the page so they can
 * be unit tested.
 */

/** Lower-case host without www., or null. Matches the server's aivis_site_host(). */
export function hostOf(url: string | null | undefined): string | null {
  const raw = String(url ?? '').trim();
  if (!raw) return null;
  try {
    const parsed = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
    return parsed.hostname.toLowerCase().replace(/^www\./, '') || null;
  } catch {
    return null;
  }
}

/**
 * True when url's host is domain or one of its subdomains. With no domain
 * (no audit yet) nothing is filtered.
 */
export function urlInDomain(url: string | null | undefined, domain: string | null | undefined): boolean {
  if (!domain) return true;
  const host = hostOf(url);
  return !!host && (host === domain || host.endsWith(`.${domain}`));
}

export interface LedgerPromptInput {
  url?: string;
  query?: string;
  mentioned?: boolean;
  position?: number | string | null;
}

export interface PromptStatusRow {
  prompt: string;
  status: 'missing' | 'partial' | 'top';
  position: string;
}

/**
 * Up to `limit` prompt rows from stored citation results for one domain.
 * Uncited prompts first. Status and position come only from the stored
 * result: cited at position 1 is "top", cited elsewhere or without a
 * position is "partial", not cited is "missing".
 */
export function promptRowsForDomain(
  prompts: LedgerPromptInput[],
  domain: string | null | undefined,
  limit = 3,
): PromptStatusRow[] {
  const byPrompt = new Map<string, { prompt: string; mentioned: boolean; position: number | null }>();
  for (const entry of prompts) {
    if (!urlInDomain(entry?.url, domain)) continue;
    const prompt = String(entry?.query || '').trim();
    const key = prompt.toLowerCase();
    if (!key) continue;
    const mentioned = Boolean(entry?.mentioned);
    const pos = Number(entry?.position);
    const position = Number.isFinite(pos) && pos > 0 ? pos : null;
    const prior = byPrompt.get(key);
    // Keep the cited result when the same prompt was tested more than once.
    if (prior?.mentioned) continue;
    byPrompt.set(key, { prompt, mentioned, position });
  }
  return Array.from(byPrompt.values())
    .sort((a, b) => Number(a.mentioned) - Number(b.mentioned))
    .slice(0, limit)
    .map((row) => ({
      prompt: row.prompt,
      status: !row.mentioned ? 'missing' : row.position === 1 ? 'top' : 'partial',
      position: row.mentioned && row.position ? `#${row.position}` : '–',
    }));
}

/** "+6 vs last audit" style delta, or undefined when there is no earlier audit. */
export function scoreDeltaLabel(
  current: number,
  previous: number | null | undefined,
): { text: string; up: boolean } | undefined {
  if (previous === null || previous === undefined || !Number.isFinite(previous)) return undefined;
  const diff = Math.round(current - previous);
  if (diff === 0) return { text: 'No change vs last audit', up: true };
  return { text: `${diff > 0 ? '+' : ''}${diff} vs last audit`, up: diff > 0 };
}

/**
 * Score Fix wizard for one audit (opens on ?audit=), or the wizard on its own
 * when there is no audit yet.
 */
export function scoreFixPath(auditId: string | null | undefined, source: string): string {
  const src = encodeURIComponent(source);
  const id = String(auditId ?? '').trim();
  return id
    ? `/app/score-fix?audit=${encodeURIComponent(id)}&source=${src}`
    : `/app/score-fix?wizard=1&source=${src}`;
}

/**
 * A same-app path from an API response, or null. Only "/app/..." paths pass,
 * so a response can never send the browser to another origin.
 */
export function safeAppPath(path: unknown): string | null {
  const p = String(path ?? '').trim();
  if (!p.startsWith('/app/') || p.startsWith('//') || /[\\\s]/.test(p)) return null;
  return p;
}

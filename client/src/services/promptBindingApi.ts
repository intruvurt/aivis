// Owner-only prompt binding. Lists one of the signed-in owner's scans and binds a prompt
// to that scan's audited domain. Nothing is inferred or backfilled on the client.
import apiFetch from '../utils/api.js';

export interface ScanPrompt {
  scan_query_id: string;
  scan_id: string;
  query: string;
  brand_id: string | null;
  scan_domain: string | null;
}

export async function listScanPrompts(
  scanId: string
): Promise<{ ok: boolean; prompts: ScanPrompt[]; error: string | null }> {
  try {
    const res = await apiFetch(`/api/attribution/scans/${encodeURIComponent(scanId)}/prompts`);
    const body: any = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, prompts: [], error: body?.error || 'Could not load prompts.' };
    return { ok: true, prompts: Array.isArray(body?.prompts) ? body.prompts : [], error: null };
  } catch {
    return { ok: false, prompts: [], error: 'Could not load prompts.' };
  }
}

export async function bindPrompt(
  scanQueryId: string,
  brandId: string
): Promise<{ ok: boolean; error: string | null }> {
  try {
    const res = await apiFetch(`/api/attribution/prompts/${encodeURIComponent(scanQueryId)}/bind`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ brandId }),
    });
    const body: any = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: body?.error || 'Could not bind this prompt.' };
    return { ok: true, error: null };
  } catch {
    return { ok: false, error: 'Could not bind this prompt.' };
  }
}

export interface OwnerScan {
  scan_id: string;
  domain: string;
  created_at: string;
}

export async function listOwnerScans(): Promise<{
  ok: boolean;
  scans: OwnerScan[];
  error: string | null;
}> {
  try {
    const res = await apiFetch('/api/attribution/scans');
    const body: any = await res.json().catch(() => ({}));
    if (!res.ok)
      return { ok: false, scans: [], error: body?.error || 'Could not load your scans.' };
    return { ok: true, scans: Array.isArray(body?.scans) ? body.scans : [], error: null };
  } catch {
    return { ok: false, scans: [], error: 'Could not load your scans.' };
  }
}

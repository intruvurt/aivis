/**
 * Resolve the site a request is scoped to.
 *
 * Clients pass the picked site as `?site_id=<uuid>` (query, or `site_id` in a
 * JSON body). The id is never trusted on its own: it must belong to a
 * workspace the signed-in user is a member of. When no site_id is sent the
 * caller keeps its old, user-wide behaviour, so API keys, MCP and older
 * clients are unaffected.
 */

export interface SiteScope {
  siteId: string;
  domain: string;
  workspaceId: string;
}

export type SiteScopeResult =
  | { ok: true; site: SiteScope | null }
  | { ok: false; status: 400 | 404; code: 'INVALID_SITE_ID' | 'SITE_NOT_FOUND'; error: string };

interface Queryable {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }>;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Raw site id from the request, or '' when none was sent. */
export function readRequestedSiteId(req: { query?: any; body?: any }): string {
  const fromQuery = req?.query?.site_id;
  const fromBody = req?.body && typeof req.body === 'object' ? req.body.site_id : undefined;
  const raw = typeof fromQuery === 'string' ? fromQuery : typeof fromBody === 'string' ? fromBody : '';
  return raw.trim();
}

export async function resolveSiteScope(
  db: Queryable,
  userId: string,
  rawSiteId: string,
): Promise<SiteScopeResult> {
  const siteId = String(rawSiteId || '').trim();
  if (!siteId) return { ok: true, site: null };
  if (!UUID_RE.test(siteId)) {
    return { ok: false, status: 400, code: 'INVALID_SITE_ID', error: 'Invalid site id' };
  }
  if (!userId) {
    return { ok: false, status: 404, code: 'SITE_NOT_FOUND', error: 'Site not found' };
  }
  const { rows } = await db.query(
    `SELECT ws.id, ws.domain, ws.workspace_id
       FROM workspace_sites ws
       JOIN workspace_members wm
         ON wm.workspace_id = ws.workspace_id
        AND wm.user_id = $2
      WHERE ws.id = $1
      LIMIT 1`,
    [siteId, userId],
  );
  const row = rows[0];
  // Same answer for "does not exist" and "not yours", so ids can't be probed.
  if (!row) return { ok: false, status: 404, code: 'SITE_NOT_FOUND', error: 'Site not found' };
  return {
    ok: true,
    site: { siteId: String(row.id), domain: String(row.domain), workspaceId: String(row.workspace_id) },
  };
}

/** Resolve from an Express-like request; sends the error response itself. */
export async function siteScopeFromRequest(
  db: Queryable,
  req: { query?: any; body?: any; user?: any },
  res: { status: (code: number) => { json: (body: unknown) => unknown } },
): Promise<{ handled: true } | { handled: false; site: SiteScope | null }> {
  const userId = String(req?.user?.id || '').trim();
  const result = await resolveSiteScope(db, userId, readRequestedSiteId(req));
  if (!result.ok) {
    res.status(result.status).json({ success: false, error: result.error, code: result.code });
    return { handled: true };
  }
  return { handled: false, site: result.site };
}

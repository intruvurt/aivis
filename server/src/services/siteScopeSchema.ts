/**
 * Per-site isolation for audits.
 *
 * A workspace owns sites (workspace_sites). Each audit is tied to the site it
 * was run against through audits.site_id, so "the latest audit" and every
 * per-site view can be read for one site instead of the user's last URL.
 *
 * Assignment rule (done by a BEFORE trigger, so every writer is covered):
 *   - host = the audit URL's hostname, lowercased, without scheme or "www."
 *   - a site matches when host equals its domain or is a subdomain of it
 *   - only sites of the audit's own workspace are considered; an audit with no
 *     workspace_id may match a site of a workspace its user belongs to
 *   - the most specific (longest) domain wins, then the oldest site
 *
 * Pure data: no imports, so the statements can be run by the boot migration
 * and by the DB test without loading the app graph.
 */

export const AUDIT_SITE_SCOPE_PATCH_ID = 'inc075:audits_site_id';

/** SQL expression for the site host of an audits row aliased as `alias`. */
export function auditHostSql(alias = 'a'): string {
  return `aivis_site_host(COALESCE(NULLIF(${alias}.normalized_url, ''), ${alias}.url))`;
}

/**
 * SQL condition: the URL in `urlExpr` belongs to the site domain bound at
 * `domainParam` (e.g. "$2"), by the same host rule as the trigger. For tables
 * that have a URL but no site_id yet, such as citation_tests.
 */
export function urlInSiteDomainSql(urlExpr: string, domainParam: string): string {
  const host = `aivis_site_host(${urlExpr})`;
  return `(${host} = ${domainParam}::text OR right(${host}, length(${domainParam}::text) + 1) = '.' || ${domainParam}::text)`;
}

export const AUDIT_SITE_SCOPE_STATEMENTS: string[] = [
  `ALTER TABLE audits ADD COLUMN IF NOT EXISTS site_id UUID REFERENCES workspace_sites(id) ON DELETE SET NULL`,
  `CREATE INDEX IF NOT EXISTS idx_audits_site_created_desc ON audits(site_id, created_at DESC) WHERE site_id IS NOT NULL`,
  `CREATE OR REPLACE FUNCTION aivis_site_host(u TEXT) RETURNS TEXT AS $$
     SELECT NULLIF(
       regexp_replace(
         regexp_replace(
           regexp_replace(lower(btrim(COALESCE(u, ''))), '^[a-z][a-z0-9+.-]*://', ''),
           '^www\\.', ''),
         '[/:?#].*$', ''),
       '')
   $$ LANGUAGE sql IMMUTABLE`,
  `CREATE OR REPLACE FUNCTION assign_audit_site() RETURNS trigger AS $$
   DECLARE
     h TEXT;
     picked UUID;
   BEGIN
     h := aivis_site_host(COALESCE(NULLIF(NEW.normalized_url, ''), NEW.url));
     IF h IS NULL THEN
       NEW.site_id := NULL;
       RETURN NEW;
     END IF;
     SELECT ws.id INTO picked
       FROM workspace_sites ws
      WHERE (
              ws.workspace_id = NEW.workspace_id
              OR (
                NEW.workspace_id IS NULL
                AND EXISTS (
                  SELECT 1 FROM workspace_members wm
                   WHERE wm.workspace_id = ws.workspace_id AND wm.user_id = NEW.user_id
                )
              )
            )
        AND (h = ws.domain OR right(h, length(ws.domain) + 1) = '.' || ws.domain)
      ORDER BY length(ws.domain) DESC, ws.created_at ASC
      LIMIT 1;
     NEW.site_id := picked;
     RETURN NEW;
   END;
   $$ LANGUAGE plpgsql`,
  `DROP TRIGGER IF EXISTS trg_assign_audit_site ON audits`,
  `CREATE TRIGGER trg_assign_audit_site
     BEFORE INSERT OR UPDATE OF url, normalized_url, workspace_id ON audits
     FOR EACH ROW EXECUTE FUNCTION assign_audit_site()`,
  // Backfill: touching workspace_id re-runs the trigger for rows that can match.
  `UPDATE audits a
      SET workspace_id = a.workspace_id
    WHERE a.site_id IS NULL
      AND EXISTS (
        SELECT 1 FROM workspace_sites ws
         WHERE ${auditHostSql('a')} = ws.domain
            OR right(${auditHostSql('a')}, length(ws.domain) + 1) = '.' || ws.domain
      )`,
];

/**
 * Re-run site assignment for audits that could belong to one site. Call after
 * a site is added, so its existing audits (and audits of a more specific
 * subdomain site) move onto it. $1 = site id.
 */
export const REASSIGN_AUDITS_FOR_SITE_SQL = `
  UPDATE audits a
     SET workspace_id = a.workspace_id
    FROM workspace_sites ws
   WHERE ws.id = $1
     AND (
       a.workspace_id = ws.workspace_id
       OR (
         a.workspace_id IS NULL
         AND EXISTS (
           SELECT 1 FROM workspace_members wm
            WHERE wm.workspace_id = ws.workspace_id AND wm.user_id = a.user_id
         )
       )
     )
     AND (
       ${auditHostSql('a')} = ws.domain
       OR right(${auditHostSql('a')}, length(ws.domain) + 1) = '.' || ws.domain
     )`;

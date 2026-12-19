/**
 * Per-site attribution for the fix pattern registry (patch 077).
 *
 * fix_pattern_registry used to hold one row per pattern across every site.
 * Each row now carries a site_key:
 *   - '*'          the cross-site aggregate (what the table held before).
 *                  It is labelled cross-site: a hypothesis, not evidence for
 *                  any one domain.
 *   - a host       the outcomes observed on that one site (the same host rule
 *                  as audits.site_id, via aivis_site_host()).
 *
 * Existing rows get site_key '*', so no data is lost and the old numbers stay
 * where they were. Rollback removes the per-site rows first, then restores the
 * old uniqueness.
 *
 * Pure data, no app imports, so the DB test can run these statements directly.
 */

export const PATTERN_SITE_SCOPE_PATCH_ID = 'inc077:fix_pattern_site_scope';

/** The cross-site aggregate row key. */
export const CROSS_SITE_KEY = '*';

/** SQL expression for the site host of a fix_learning_ledger row aliased as `alias`. */
export function ledgerSiteKeySql(alias = 'l'): string {
  return `aivis_site_host(${alias}.url)`;
}

export const PATTERN_SITE_SCOPE_STATEMENTS: string[] = [
  `ALTER TABLE fix_pattern_registry ADD COLUMN IF NOT EXISTS site_key VARCHAR(253) NOT NULL DEFAULT '*'`,
  // Replace the old uniqueness (which had no site) with one that includes site_key.
  // Found by definition, because Postgres truncates generated constraint names.
  `DO $$
   DECLARE c record;
   BEGIN
     FOR c IN
       SELECT conname FROM pg_constraint
       WHERE conrelid = 'fix_pattern_registry'::regclass
         AND contype = 'u'
         AND pg_get_constraintdef(oid) NOT LIKE '%site_key%'
     LOOP
       EXECUTE format('ALTER TABLE fix_pattern_registry DROP CONSTRAINT %I', c.conname);
     END LOOP;
   END $$`,
  `DO $$
   BEGIN
     IF NOT EXISTS (
       SELECT 1 FROM pg_constraint
       WHERE conrelid = 'fix_pattern_registry'::regclass
         AND conname = 'fix_pattern_registry_site_scope_uniq'
     ) THEN
       ALTER TABLE fix_pattern_registry
         ADD CONSTRAINT fix_pattern_registry_site_scope_uniq
         UNIQUE (issue_signature, route_key, viewport_bucket, platform, tier, site_key);
     END IF;
   END $$`,
  `CREATE INDEX IF NOT EXISTS idx_fpr_site_sig ON fix_pattern_registry(site_key, issue_signature)`,
];

/**
 * Rollback, run by hand if needed. Removes per-site rows first so the old
 * uniqueness can be restored without collisions.
 */
export const PATTERN_SITE_SCOPE_ROLLBACK_STATEMENTS: string[] = [
  `DELETE FROM fix_pattern_registry WHERE site_key <> '*'`,
  `ALTER TABLE fix_pattern_registry DROP CONSTRAINT IF EXISTS fix_pattern_registry_site_scope_uniq`,
  `ALTER TABLE fix_pattern_registry ADD CONSTRAINT fix_pattern_registry_legacy_uniq
     UNIQUE (issue_signature, route_key, viewport_bucket, platform, tier)`,
  `DROP INDEX IF EXISTS idx_fpr_site_sig`,
  `ALTER TABLE fix_pattern_registry DROP COLUMN IF EXISTS site_key`,
];

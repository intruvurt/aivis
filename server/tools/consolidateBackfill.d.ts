/**
 * consolidateBackfill.ts — scoped, reachability-based multi-source backfill.
 *
 * DATABASE_URL (acela) was seeded from the source-of-truth (supabase). This tool
 * backfills ONLY the genuinely-new data from the three older snapshots
 * (zephyr, neon-ancient, neon-fancy), scoped to avoid duplicating history.
 *
 * Why "scoped": child tables (citation_ledger, scan_queries, audit_score_citation_refs,
 * graph_*) use per-scan surrogate UUIDs, so the same logical row has a different
 * UUID in each snapshot and can't be deduped by PK. Bulk-copying them would
 * duplicate history for audits that already exist in acela. Instead we copy only
 * rows REACHABLE (via FK chains) from a "new root":
 *   - new users  (email not already in acela), and
 *   - new audits  (audit id not already in acela).
 * Everything owned by an already-present audit/user is left alone.
 *
 * Identity safety: users dedupe by lower(email), not UUID. Divergent-UUID users
 * are remapped (source uuid -> canonical acela uuid) on every user-FK column, so
 * their genuinely-new audits attach to the existing canonical account. All inserts
 * are ON CONFLICT (pk) DO NOTHING — dest rows are never overwritten.
 *
 * Usage (from server/):
 *   tsx tools/consolidateBackfill.ts          # DRY RUN
 *   tsx tools/consolidateBackfill.ts --exec   # writes
 */
import 'dotenv/config';
//# sourceMappingURL=consolidateBackfill.d.ts.map
/**
 * migrateOldToNew.ts - OLD_DATABASE_URL → DATABASE_URL
 *
 * Strategy: drop FK constraints on target tables → bulk insert → re-add FKs.
 * Neon pooled connections don't allow session_replication_role or DISABLE TRIGGER.
 *
 * Usage:  npx.cmd tsx tools/migrateOldToNew.ts          (dry-run)
 *         npx.cmd tsx tools/migrateOldToNew.ts --exec    (write)
 */
import 'dotenv/config';
//# sourceMappingURL=migrateOldToNew.d.ts.map
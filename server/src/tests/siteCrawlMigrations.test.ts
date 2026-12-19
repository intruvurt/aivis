import { describe, expect, it } from 'vitest';
import {
  SITE_CRAWL_HEALTH_MIGRATIONS,
  SITE_CRAWL_MIGRATIONS,
  SITE_CRAWL_MULTISITE_MIGRATIONS,
} from '../services/siteCrawl/siteCrawlDb.js';

/**
 * ensureSiteCrawlSchema runs these blocks on the first crawl request. If a
 * statement indexes a column before the block adds it, Postgres rejects the
 * whole block on databases that lack the column, and every /api/site-crawl
 * route fails with 500.
 */
const BLOCKS = [SITE_CRAWL_MIGRATIONS, SITE_CRAWL_HEALTH_MIGRATIONS, SITE_CRAWL_MULTISITE_MIGRATIONS].join('\n');

function firstIndex(re: RegExp): number {
  const m = re.exec(BLOCKS);
  return m ? m.index : -1;
}

describe('site crawl migrations', () => {
  it('adds audits.batch_id before indexing it', () => {
    const add = firstIndex(/ALTER TABLE audits ADD COLUMN IF NOT EXISTS batch_id/);
    const idx = firstIndex(/CREATE INDEX IF NOT EXISTS idx_audits_batch_id/);
    expect(add).toBeGreaterThanOrEqual(0);
    expect(idx).toBeGreaterThan(add);
  });

  it('adds site_crawl_jobs.site_id before the index that uses it', () => {
    const add = firstIndex(/ALTER TABLE site_crawl_jobs ADD COLUMN IF NOT EXISTS site_id/);
    const idx = firstIndex(/CREATE INDEX IF NOT EXISTS idx_site_crawl_jobs_ws_site/);
    expect(add).toBeGreaterThanOrEqual(0);
    expect(idx).toBeGreaterThan(add);
  });
});

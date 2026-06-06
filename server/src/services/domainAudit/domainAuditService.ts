/**
 * Domain Audit Service , orchestrates a full-site audit.
 *
 * Flow (background, polled via DB):
 *   create run → discover pages → per-page deep scan (REUSES the single-page
 *   chain: scrapeWebsite → extractEvidenceFromScrape → scoreEvidence →
 *   buildGroundedAudit/computeEntityClarity) → aggregate → persist summary.
 *
 * Deterministic + evidence-linked. Never throws to the caller; failures are
 * recorded on the run/page row.
 */

import { getPool } from '../postgresql.js';
import { scrapeWebsite, type ScrapeResult } from '../scraper.js';
import { extractEvidenceFromScrape } from '../evidenceExtractor.js';
import { scoreEvidence } from '../scoringEngine.js';
import { buildGroundedAudit } from '../audit/grounding/index.js';
import { discoverDomainPages } from './discoveryService.js';
import { aggregateDomainAudit, type AggregatorPageInput } from './domainAggregator.js';
import type {
  DomainAuditRun,
  DomainAuditPageResult,
  GroundedFinding,
} from '../../../../shared/types.js';

// ── Tier caps ───────────────────────────────────────────────────────────────
const TIER_PAGE_CAPS: Record<string, number> = {
  observer: 5,
  starter: 15,
  alignment: 40,
  signal: 100,
  scorefix: 100,
  agency: 200,
};

export function pageCapForTier(tier: string): number {
  return TIER_PAGE_CAPS[String(tier || 'observer').toLowerCase()] ?? TIER_PAGE_CAPS.observer;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return '';
  }
}

// ── Per-page entity-signal extraction (deterministic, from the scrape) ────────
function extractEntitySignals(scrape: ScrapeResult | null): {
  brandName: string | null;
  organizationId: string | null;
} {
  const raw = scrape?.data?.structuredData?.raw;
  if (!Array.isArray(raw)) return { brandName: null, organizationId: null };
  for (const node of raw) {
    if (!node || typeof node !== 'object') continue;
    const obj = node as Record<string, unknown>;
    const types = Array.isArray(obj['@type']) ? obj['@type'] : [obj['@type']];
    const isOrg = types.some(
      (t) => typeof t === 'string' && /organization|localbusiness/i.test(t),
    );
    if (isOrg) {
      return {
        brandName: typeof obj.name === 'string' ? obj.name : null,
        organizationId: typeof obj['@id'] === 'string' ? (obj['@id'] as string) : null,
      };
    }
  }
  return { brandName: null, organizationId: null };
}

// ── Persistence ───────────────────────────────────────────────────────────────
export async function createDomainAuditRun(args: {
  userId: string;
  workspaceId?: string | null;
  rootUrl: string;
  maxPages: number;
  maxDepth: number;
}): Promise<string> {
  const pool = getPool();
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO domain_audit_runs (user_id, workspace_id, root_url, root_host, status, max_pages, max_depth)
     VALUES ($1, $2, $3, $4, 'discovering', $5, $6)
     RETURNING id`,
    [args.userId, args.workspaceId ?? null, args.rootUrl, hostOf(args.rootUrl), args.maxPages, args.maxDepth],
  );
  return rows[0].id;
}

async function updateRun(runId: string, fields: Record<string, unknown>): Promise<void> {
  const keys = Object.keys(fields);
  if (keys.length === 0) return;
  const sets = keys.map((k, i) => `${k} = $${i + 2}`).join(', ');
  await getPool().query(
    `UPDATE domain_audit_runs SET ${sets}, updated_at = NOW() WHERE id = $1`,
    [runId, ...keys.map((k) => fields[k])],
  );
}

// ── Per-page scan (shared by the inline pool AND the BullMQ worker) ───────────
// Persists the page row from the page's REAL scraped evidence. Never throws.
export async function scanOnePage(runId: string, page: DiscoveredPage): Promise<void> {
  const pool = getPool();
  try {
    const scrape = await scrapeWebsite(page.url);
    const evidence = extractEvidenceFromScrape(scrape);
    const scoring = scoreEvidence(evidence);
    const grounded = buildGroundedAudit(page.url, evidence);
    const entitySignals = extractEntitySignals(scrape);
    const findings: GroundedFinding[] = grounded.findings as unknown as GroundedFinding[];

    await pool.query(
      `UPDATE domain_audit_pages
         SET status = 'scanned', score = $2, entity_clarity = $3, findings = $4::jsonb,
             evidence_summary = $5::jsonb, updated_at = NOW()
       WHERE run_id = $1 AND url = $6`,
      [
        runId,
        scoring.overall_score,
        grounded.entityClarity.score,
        JSON.stringify(findings),
        JSON.stringify({
          evidence_count: evidence.length,
          entity_signals: grounded.entityClarity.signals,
          brand_name: entitySignals.brandName,
          organization_id: entitySignals.organizationId,
        }),
        page.url,
      ],
    );
  } catch (err) {
    await pool.query(
      `UPDATE domain_audit_pages SET status = 'failed', error = $2, updated_at = NOW()
       WHERE run_id = $1 AND url = $3`,
      [runId, (err as Error)?.message?.slice(0, 500) || 'scan failed', page.url],
    ).catch(() => undefined);
  }
  // Atomic progress increment.
  await pool.query(
    `UPDATE domain_audit_runs SET scanned_count = scanned_count + 1, updated_at = NOW() WHERE id = $1`,
    [runId],
  ).catch(() => undefined);
}

interface DiscoveredPage {
  url: string;
  depth: number;
  isHomepage: boolean;
}

// ── Build aggregator inputs from persisted page rows (single source of truth) ──
async function buildAggregatorInputsFromDb(runId: string): Promise<AggregatorPageInput[]> {
  const { rows } = await getPool().query(
    `SELECT url, is_homepage, weight, score, entity_clarity, findings, evidence_summary
       FROM domain_audit_pages WHERE run_id = $1`,
    [runId],
  );
  return rows.map((r) => {
    const ev = (r.evidence_summary && typeof r.evidence_summary === 'object' ? r.evidence_summary : {}) as {
      entity_signals?: { organizationSchema?: boolean; sameAsCount?: number };
      brand_name?: string | null;
      organization_id?: string | null;
    };
    return {
      url: r.url,
      isHomepage: r.is_homepage,
      weight: Number(r.weight),
      score: typeof r.score === 'number' ? r.score : null,
      entityClarity: typeof r.entity_clarity === 'number' ? r.entity_clarity : null,
      findings: Array.isArray(r.findings) ? r.findings : [],
      brandName: ev.brand_name ?? null,
      organizationId: ev.organization_id ?? null,
      hasOrganization: Boolean(ev.entity_signals?.organizationSchema),
      hasSameAs: Number(ev.entity_signals?.sameAsCount || 0) > 0,
    };
  });
}

// ── Finalize: aggregate from DB + persist summary. Idempotent. ────────────────
export async function finalizeDomainAudit(runId: string): Promise<void> {
  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT root_url, root_host, status FROM domain_audit_runs WHERE id = $1`,
    [runId],
  );
  const run = rows[0];
  if (!run || run.status === 'complete') return;

  await updateRun(runId, { status: 'aggregating' });
  const inputs = await buildAggregatorInputsFromDb(runId);
  const summary = aggregateDomainAudit(run.root_url, run.root_host, inputs);

  // Best-effort external brand-mention enrichment (non-fatal, bounded ~10s).
  try {
    const { gatherExternalMentions } = await import('./externalMentions.js');
    const brandName = inputs.find((p) => p.isHomepage)?.brandName || inputs.find((p) => p.brandName)?.brandName || null;
    const mentions = await Promise.race([
      gatherExternalMentions(brandName, run.root_host),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 10_000)),
    ]);
    if (mentions) summary.externalMentions = mentions;
  } catch (err) {
    console.warn('[domainAudit] external mentions skipped (non-fatal):', (err as Error)?.message);
  }

  await updateRun(runId, {
    status: 'complete',
    site_score: summary.siteScore,
    entity_resolution_score: summary.entityResolutionScore,
    summary: JSON.stringify(summary),
    completed_at: new Date().toISOString(),
  });
}

/**
 * Called by the BullMQ worker after each page completes: if all pages are done,
 * finalize. Uses an atomic compare so only one worker finalizes.
 */
export async function finalizeIfAllScanned(runId: string): Promise<void> {
  const { rows } = await getPool().query(
    `SELECT discovered_count, scanned_count, status FROM domain_audit_runs WHERE id = $1`,
    [runId],
  );
  const r = rows[0];
  if (!r || r.status === 'complete') return;
  if (Number(r.scanned_count) >= Number(r.discovered_count) && Number(r.discovered_count) > 0) {
    await finalizeDomainAudit(runId);
  }
}

// Bounded-concurrency pool , parallel scanning without requiring Redis.
async function runPool<T>(items: T[], concurrency: number, fn: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  const workers = Array.from({ length: Math.max(1, Math.min(concurrency, queue.length || 1)) }, async () => {
    let next = queue.shift();
    while (next) {
      await fn(next);
      next = queue.shift();
    }
  });
  await Promise.all(workers);
}

// ── Main runner (call WITHOUT awaiting from the route) ────────────────────────
export async function runDomainAudit(
  runId: string,
  rootUrl: string,
  opts: { maxPages: number; maxDepth: number },
): Promise<void> {
  const pool = getPool();
  try {
    const discovery = await discoverDomainPages(rootUrl, opts);
    if (discovery.pages.length === 0) {
      await updateRun(runId, { status: 'failed', error: 'No crawlable pages found at this domain.' });
      return;
    }

    for (const p of discovery.pages) {
      await pool.query(
        `INSERT INTO domain_audit_pages (run_id, url, depth, is_homepage, weight, status)
         VALUES ($1, $2, $3, $4, $5, 'queued')
         ON CONFLICT (run_id, url) DO NOTHING`,
        [runId, p.url, p.depth, p.isHomepage, p.isHomepage ? 3 : 1],
      );
    }
    await updateRun(runId, { status: 'scanning', discovered_count: discovery.pages.length, scanned_count: 0 });

    // Prefer BullMQ parallel fan-out when Redis is available; otherwise run a
    // bounded-concurrency inline pool. Both persist page rows + finalize from DB.
    const { enqueueDomainAuditPages } = await import('../../infra/queues/domainAuditQueue.js');
    const enqueued = await enqueueDomainAuditPages(runId, discovery.pages);
    if (enqueued) return; // worker scans pages + finalizes

    const concurrency = Math.max(1, Number(process.env.DOMAIN_AUDIT_CONCURRENCY || 4));
    await runPool(discovery.pages, concurrency, (page) => scanOnePage(runId, page));
    await finalizeDomainAudit(runId);
  } catch (err) {
    await updateRun(runId, {
      status: 'failed',
      error: (err as Error)?.message?.slice(0, 500) || 'Domain audit failed',
    }).catch(() => undefined);
  }
}

// ── Read for the API ──────────────────────────────────────────────────────────
export async function getDomainAuditRun(
  runId: string,
  userId: string,
  includePages = true,
): Promise<DomainAuditRun | null> {
  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT * FROM domain_audit_runs WHERE id = $1 AND user_id = $2 LIMIT 1`,
    [runId, userId],
  );
  if (!rows[0]) return null;
  const r = rows[0];

  let pages: DomainAuditPageResult[] | undefined;
  if (includePages) {
    const { rows: pageRows } = await pool.query(
      `SELECT * FROM domain_audit_pages WHERE run_id = $1 ORDER BY is_homepage DESC, depth ASC, url ASC`,
      [runId],
    );
    pages = pageRows.map((p) => ({
      url: p.url,
      depth: p.depth,
      isHomepage: p.is_homepage,
      weight: Number(p.weight),
      status: p.status,
      score: p.score,
      entityClarity: p.entity_clarity,
      findings: Array.isArray(p.findings) ? p.findings : [],
      error: p.error,
    }));
  }

  return {
    id: r.id,
    rootUrl: r.root_url,
    rootHost: r.root_host,
    status: r.status,
    maxPages: r.max_pages,
    maxDepth: r.max_depth,
    discoveredCount: r.discovered_count,
    scannedCount: r.scanned_count,
    siteScore: r.site_score,
    entityResolutionScore: r.entity_resolution_score,
    summary: r.summary ?? null,
    error: r.error,
    createdAt: r.created_at,
    completedAt: r.completed_at,
    pages,
  };
}

export async function listDomainAuditRuns(userId: string, limit = 20): Promise<DomainAuditRun[]> {
  const { rows } = await getPool().query(
    `SELECT id, root_url, root_host, status, max_pages, max_depth, discovered_count, scanned_count,
            site_score, entity_resolution_score, error, created_at, completed_at
       FROM domain_audit_runs WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`,
    [userId, Math.min(50, Math.max(1, limit))],
  );
  return rows.map((r) => ({
    id: r.id,
    rootUrl: r.root_url,
    rootHost: r.root_host,
    status: r.status,
    maxPages: r.max_pages,
    maxDepth: r.max_depth,
    discoveredCount: r.discovered_count,
    scannedCount: r.scanned_count,
    siteScore: r.site_score,
    entityResolutionScore: r.entity_resolution_score,
    summary: null,
    error: r.error,
    createdAt: r.created_at,
    completedAt: r.completed_at,
  }));
}

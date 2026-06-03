/**
 * Sonar Benchmark Routes
 *
 * Industry-segmented citation velocity library.
 * Aggregate endpoints are public (no auth required).
 * Per-domain velocity lookup is public (entity is not PII).
 */

import { Router } from 'express';
import type { Request, Response } from 'express';
import {
  buildSonarBenchmark,
  getSonarQueryPatterns,
  getDomainVelocity,
  type IndustrySegment,
} from '../services/sonarBenchmarkService.js';

const router = Router();

const VALID_INDUSTRIES: IndustrySegment[] = [
  'fintech',
  'healthcare',
  'saas_b2b',
  'ecommerce',
  'media_publishing',
  'legal',
  'education',
  'government',
  'cybersecurity',
  'ai_ml',
  'other',
];

/* ── GET /api/sonar/benchmark ─────────────────────────────────────────── */
/**
 * Full benchmark report across all industries.
 * Query params:
 *   industry  (optional) , filter to one IndustrySegment
 *   limit     (optional) , max domains (default 200, max 500)
 */
router.get('/benchmark', async (req: Request, res: Response) => {
  const industryParam = req.query.industry as string | undefined;
  const industry =
    industryParam && VALID_INDUSTRIES.includes(industryParam as IndustrySegment)
      ? (industryParam as IndustrySegment)
      : undefined;

  const limitRaw = parseInt(String(req.query.limit || '200'), 10);
  const limit = isNaN(limitRaw) || limitRaw < 1 ? 200 : Math.min(limitRaw, 500);

  try {
    const report = await buildSonarBenchmark({ industry, limit });
    res.json({ ok: true, data: report });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: 'Failed to build benchmark report.' });
  }
});

/* ── GET /api/sonar/benchmark/industries ─────────────────────────────── */
/**
 * Lightweight industry-summary endpoint (no domain list) for nav/sidebar.
 */
router.get('/benchmark/industries', async (_req: Request, res: Response) => {
  try {
    const report = await buildSonarBenchmark({ limit: 500 });
    res.json({
      ok: true,
      data: {
        generated_at: report.generated_at,
        industry_summaries: report.industry_summaries,
        total_domains: report.total_domains,
        total_probes: report.total_probes,
      },
    });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: 'Failed to load industry summaries.' });
  }
});

/* ── GET /api/sonar/benchmark/:industry ──────────────────────────────── */
/**
 * Single-industry deep report.
 */
router.get('/benchmark/:industry', async (req: Request, res: Response) => {
  const industry = req.params.industry as IndustrySegment;
  if (!VALID_INDUSTRIES.includes(industry)) {
    res.status(400).json({
      ok: false,
      error: `Unknown industry segment. Valid values: ${VALID_INDUSTRIES.join(', ')}`,
    });
    return;
  }

  try {
    const report = await buildSonarBenchmark({ industry, limit: 200 });
    res.json({ ok: true, data: report });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: 'Failed to load industry benchmark.' });
  }
});

/* ── GET /api/sonar/domain/:domain ───────────────────────────────────── */
/**
 * Single domain velocity lookup.
 */
router.get('/domain/:domain', async (req: Request, res: Response) => {
  const domain = decodeURIComponent((req.params.domain as string) || '').trim();
  if (!domain || domain.length > 512) {
    res.status(400).json({ ok: false, error: 'Invalid domain parameter.' });
    return;
  }

  try {
    const velocity = await getDomainVelocity(domain);
    if (!velocity) {
      res.status(404).json({ ok: false, error: 'Domain not found in ledger.' });
      return;
    }
    res.json({ ok: true, data: velocity });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: 'Failed to load domain velocity.' });
  }
});

/* ── GET /api/sonar/queries ──────────────────────────────────────────── */
/**
 * Top citation-generating queries (fan-out patterns).
 */
router.get('/queries', async (req: Request, res: Response) => {
  const limitRaw = parseInt(String(req.query.limit || '50'), 10);
  const limit = isNaN(limitRaw) ? 50 : Math.min(limitRaw, 200);

  try {
    const patterns = await getSonarQueryPatterns(limit);
    res.json({ ok: true, data: patterns, count: patterns.length });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: 'Failed to load query patterns.' });
  }
});

export default router;

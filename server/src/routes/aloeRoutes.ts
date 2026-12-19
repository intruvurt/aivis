/**
 * aloeRoutes.ts, Answer Layer Optimization Engine (ALOE)
 *
 * API surface for the closed-loop AI visibility engine:
 *   discover → test → detect gaps → generate → deploy → re-test → learn → repeat
 *
 * All endpoints require authRequired. Alignment+ is the minimum tier for
 * full ALOE access; observer/starter get scoped read-only views.
 *
 * Route map:
 *   GET  /api/aloe/dashboard       , hero metrics + live opportunity feed
 *   POST /api/aloe/autofix/:id     , trigger fix for one gap
 *   POST /api/aloe/autofix/run-all , trigger full pipeline ("Magic Button")
 *   GET  /api/aloe/gaps            , gap breakdown by type
 *   GET  /api/aloe/pages           , page-level extractability scores
 *   GET  /api/aloe/pages/:pageId   , page detail with extracted/ignored section data
 *   GET  /api/aloe/settings        , auto-optimization toggle state
 *   PUT  /api/aloe/settings        , update toggle state
 *   GET  /api/aloe/edge-injection  , injection config + per-page performance
 *   POST /api/aloe/edge-injection  , update injection config
 */

import { Router, type Request, type Response } from 'express';
import { getPool, tenantQuery } from '../services/postgresql.js';
import { siteScopeFromRequest, type SiteScope } from '../services/siteScope.js';
import { urlInSiteDomainSql } from '../services/siteScopeSchema.js';
import { authRequired } from '../middleware/authRequired.js';
import { workspaceRequired } from '../middleware/workspaceRequired.js';
import { resolveTenantContext } from '../middleware/tenantContext.js';
import { loadAccessibleAuditWithColumns } from '../services/auditAccess.js';
import { aloeAutofixRouter } from './aloe/autofix.js';
import { meetsMinimumTier } from '@aivis/shared-types/server';
import { classifyAuditGaps, hostOfAuditUrl } from '../services/aloeGapClassifier.js';
import { CANONICAL_WEIGHTS_BY_LABEL } from '../services/scoring/avsV3Registry.js';

const router = Router();
// authRequired → workspaceRequired → resolveTenantContext binds workspace GUC for RLS
router.use(authRequired, workspaceRequired, resolveTenantContext);

/* ─── helpers ────────────────────────────────────────────────────── */

function userTier(req: Request): string {
  return String((req as any).user?.tier || 'observer');
}

function userId(req: Request): string {
  return String((req as any).user?.id || '');
}

/**
 * Picked site for this request (?site_id=, or site_id in the body).
 * Returns undefined when an error response was already sent, null when no
 * site was asked for (user-wide, as before), or the verified site.
 */
async function requestSite(req: Request, res: Response): Promise<SiteScope | null | undefined> {
  const scope = await siteScopeFromRequest(getPool(), req, res);
  return scope.handled ? undefined : scope.site;
}

/** Extra audits condition for a site, with its parameter appended to params. */
function auditSiteSql(site: SiteScope | null, params: unknown[]): string {
  if (!site) return '';
  params.push(site.siteId);
  return ` AND site_id = $${params.length}`;
}

/** Extra citation_tests condition (by URL host; that table has no site_id). */
function citationSiteSql(site: SiteScope | null, params: unknown[], alias = 'ct'): string {
  if (!site) return '';
  params.push(site.domain);
  return ` AND ${urlInSiteDomainSql(`${alias}.url`, `$${params.length}`)}`;
}

/** Require alignment+ tier for write/heavy ops */
function requireAlignment(req: Request, res: Response): boolean {
  if (!meetsMinimumTier(userTier(req) as any, 'alignment')) {
    res.status(403).json({
      success: false,
      error: 'ALOE requires Alignment tier or above.',
      upgrade_required: true,
    });
    return false;
  }
  return true;
}

/* ─── GET /api/aloe/dashboard ────────────────────────────────────── */
/**
 * Returns:
 *   metrics     , visibility_score, citation_rate, missed_prompts, fixes_applied
 *   trend       , 30-day visibility score sparkline
 *   opportunities, live feed of uncited prompts with competitor context + fix strategies
 *   loop_status , current pipeline state (idle | discovering | testing | fixing | re-testing)
 */
router.get('/dashboard', async (req: Request, res: Response) => {
  // Read-only view of the user's own audits. Open to every signed-in tier:
  // /app/home renders this for all users, and the gate made the home page
  // fail to load for Observer and Starter (file header: observer/starter get
  // read-only views).

  const uid = userId(req);
  if (!uid) return res.status(401).json({ success: false, error: 'Unauthenticated' });

  try {
    const site = await requestSite(req, res);
    if (site === undefined) return;
    const latestParams: unknown[] = [uid];
    const latestSite = auditSiteSql(site, latestParams);

    // Latest audit of the picked site (or of the user when no site is picked)
    const auditRow = await tenantQuery(
      `SELECT id, url, visibility_score, created_at, result
         FROM audits
         WHERE user_id = $1
           AND status IN ('complete', 'completed')${latestSite}
         ORDER BY created_at DESC
         LIMIT 1`,
      latestParams,
    )
      .then((r: any) => r.rows[0] || null);

    // Every other number on Home describes the same site as the hero score.
    // With no site picked that is the latest audit's domain: citation rate,
    // missed prompts and the trend used to mix every domain the user ever
    // audited (often competitors) under one "your site" heading.
    const focusDomain: string | null = site ? site.domain : hostOfAuditUrl(auditRow?.url);
    const focus: SiteScope | null =
      site ?? (focusDomain ? { siteId: '', domain: focusDomain, workspaceId: '' } : null);

    const auditParams: unknown[] = [uid];
    let auditSite = '';
    if (site) {
      auditSite = auditSiteSql(site, auditParams);
    } else if (focusDomain) {
      auditParams.push(focusDomain);
      auditSite = ` AND ${urlInSiteDomainSql('url', `$${auditParams.length}`)}`;
    }
    const ctParams: unknown[] = [uid];
    const ctSite = citationSiteSql(focus, ctParams);

    const visScore = Number(auditRow?.visibility_score ?? 0);
    const result: any = auditRow?.result ?? {};

    // Score of the audit before the latest one, same site, for a real delta.
    let previousScore: number | null = null;
    if (auditRow?.id) {
      try {
        const prevParams = [...auditParams, auditRow.id, auditRow.created_at];
        const prevRow = await tenantQuery(
          `SELECT visibility_score
             FROM audits
             WHERE user_id = $1
               AND status IN ('complete', 'completed')
               AND visibility_score IS NOT NULL${auditSite}
               AND id <> $${prevParams.length - 1}
               AND created_at <= $${prevParams.length}
             ORDER BY created_at DESC
             LIMIT 1`,
          prevParams,
        ).then((r: any) => r.rows[0] || null);
        if (prevRow && Number.isFinite(Number(prevRow.visibility_score))) {
          previousScore = Number(prevRow.visibility_score);
        }
      } catch {
        // non-fatal: Home then shows no delta
      }
    }

    // Scoring families and evidence come from the SAME audit row as the hero
    // score. Home used to read them from /api/audits, which never returns
    // evidence, so the breakdown sat at 0 under a 91 headline.
    const families = (Array.isArray(result?.category_grades) ? result.category_grades : [])
      .map((g: any) => {
        const name = String(g?.label ?? g?.category ?? g?.name ?? '').trim();
        const score = Number(g?.score);
        if (!name || !Number.isFinite(score)) return null;
        return {
          name,
          score: Math.max(0, Math.min(100, Math.round(score))),
          weight: CANONICAL_WEIGHTS_BY_LABEL[name] ?? null,
          grade: g?.grade ? String(g.grade) : null,
        };
      })
      .filter(Boolean);
    const evidence = (Array.isArray(result?.evidence_records) ? result.evidence_records : [])
      .filter((e: any) => e && typeof e.evidence_id === 'string' && e.evidence_id)
      .slice(0, 6)
      .map((e: any) => ({
        evidence_id: String(e.evidence_id),
        label: String(e.label || e.key || e.category || '').slice(0, 160),
        status: String(e.status || ''),
      }));
    const gaps = classifyAuditGaps(result?.recommendations);

    // Compute citation rate from cite_ledger if available
    let ledgerDbError = false;
    const ledgerRow = await tenantQuery(
      `SELECT
           COUNT(*) FILTER (WHERE cr.mentioned = true)  AS cited_count,
           COUNT(*)                                      AS total_count
         FROM citation_tests ct
         JOIN citation_results cr ON cr.citation_test_id = ct.id
         WHERE ct.user_id = $1
           AND ct.created_at > NOW() - INTERVAL '30 days'${ctSite}`,
      ctParams,
    )
      .then((r: any) => r.rows[0] || { cited_count: '0', total_count: '0' })
      .catch(() => { ledgerDbError = true; return { cited_count: '0', total_count: '0' }; });

    const citedCount = Number(ledgerRow.cited_count || 0);
    const totalCount = Number(ledgerRow.total_count || 0);
    const citationRate = totalCount > 0 ? Math.round((citedCount / totalCount) * 100) : 0;

    // Missed prompts, queries where cited = false in last 30 days
    const missedPrompts = totalCount > 0 ? totalCount - citedCount : 0;

    // Auto-fixes applied (from auto_score_fix_jobs table if it exists)
    let fixesApplied = 0;
    try {
      const fixRow = await tenantQuery(
        `SELECT COUNT(*) AS n FROM auto_score_fix_jobs WHERE user_id = $1 AND status = 'merged'`,
        [uid],
      )
        .then((r: any) => r.rows[0]);
      fixesApplied = Number(fixRow?.n ?? 0);
    } catch {
      // table may not exist in all deployments
    }

    // 30-day visibility trend sparkline (daily snapshots)
    let trend: Array<{ date: string; score: number }> = [];
    try {
      const trendRows = await tenantQuery(
        `SELECT
             DATE_TRUNC('day', created_at)::date::text AS date,
             ROUND(AVG(visibility_score))::int           AS score
           FROM audits
           WHERE user_id = $1
             AND status IN ('complete', 'completed')
             AND visibility_score IS NOT NULL
             AND created_at > NOW() - INTERVAL '30 days'${auditSite}
           GROUP BY 1
           ORDER BY 1 ASC`,
        auditParams,
      )
        .then((r: any) => r.rows);
      trend = trendRows.map((row: any) => ({
        date: String(row.date),
        score: Number(row.score),
      }));
    } catch {
      // non-fatal
    }

    // Opportunity feed: uncited citation_results (mentioned = false) in last 30 days
    const opportunityRows = await tenantQuery(
      `SELECT
           ct.id,
           cr.query,
           cr.mentioned          AS cited,
           cr.position,
           cr.competitors_mentioned AS competitors,
           cr.platform           AS engine,
           ct.created_at
         FROM citation_tests ct
         JOIN citation_results cr ON cr.citation_test_id = ct.id
         WHERE ct.user_id = $1
           AND cr.mentioned = false
           AND ct.created_at > NOW() - INTERVAL '30 days'${ctSite}
         ORDER BY ct.created_at DESC
         LIMIT 20`,
      ctParams,
    )
      .then((r: any) => r.rows)
      .catch(() => []);

    const opportunities = opportunityRows.map((row: any) => {
      const competitors: string[] = Array.isArray(row.competitors)
        ? row.competitors
        : typeof row.competitors === 'string'
          ? JSON.parse(row.competitors || '[]')
          : [];
      return {
        prompt_id: String(row.id),
        prompt_text: String(row.query || ''),
        intent: (['buyer', 'research', 'comparison'] as const).includes(row.intent)
          ? (row.intent as 'buyer' | 'research' | 'comparison')
          : 'research',
        competitor_present: competitors[0] ?? null,
        fix_strategy: inferFixStrategy(result),
        gap_type: inferGapType(result),
        impact: (competitors.length >= 3 ? 'high' : competitors.length >= 1 ? 'medium' : 'low') as 'high' | 'medium' | 'low',
      };
    });

    return res.json({
      success: true,
      hero: {
        visibility_score: visScore,
        citation_rate: citationRate,
        missed_prompts: missedPrompts,
        fixes_applied: fixesApplied,
        previous_visibility_score: previousScore,
        audit_id: auditRow?.id ? String(auditRow.id) : null,
        scanned_url: auditRow?.url ?? null,
        focus_domain: focusDomain,
        site: site ? { id: site.siteId, domain: site.domain } : null,
        last_scan_at: auditRow?.created_at ? new Date(auditRow.created_at).toISOString() : null,
      },
      trend,
      opportunities,
      families,
      evidence,
      gaps: {
        total_gaps: gaps.total_gaps,
        evidence_status: gaps.evidence_status,
        by_type: gaps.by_type.map((g) => ({
          type: g.gap_type,
          label: g.label,
          count: g.count,
          severity: g.severity,
          fix_preview: g.fix_label,
          examples: g.examples,
          evidence_ids: g.evidence_ids,
        })),
      },
      loop_status: 'idle' as const,
      ...(ledgerDbError ? { data_warning: 'citation_data_unavailable' } : {}),
    });
  } catch (err: any) {
    console.error('[ALOE /dashboard]', err?.message);
    return res.status(500).json({ success: false, error: 'Dashboard data unavailable' });
  }
});

/* ─── POST /api/aloe/autofix/run-all ─────────────────────────────── */
/**
 * "Magic Button", trigger full ALOE pipeline for the user's primary URL.
 * MUST be registered before /autofix/:id to prevent route shadowing.
 * Body: { url?, mode: 'safe' | 'assisted' | 'autonomous' }
 * Returns: { pipeline_run_id, stages_queued, mode, estimated_completion_ms }
 */
router.post('/autofix/run-all', async (req: Request, res: Response) => {
  if (!requireAlignment(req, res)) return;

  const uid = userId(req);

  const mode = (['safe', 'assisted', 'autonomous'] as const).includes(req.body?.mode)
    ? (req.body.mode as 'safe' | 'assisted' | 'autonomous')
    : 'safe';

  const site = await requestSite(req, res);
  if (site === undefined) return;

  // url is optional, fall back to the most recent audit URL of the picked
  // site (or of the user when no site is picked)
  let url = String(req.body?.url || '').trim();
  if (!url) {
    try {
      const params: unknown[] = [uid];
      const siteSql = auditSiteSql(site, params);
      const row = await tenantQuery(`SELECT url FROM audits WHERE user_id = $1${siteSql} ORDER BY created_at DESC LIMIT 1`, params)
        .then((r: any) => r.rows[0] || null);
      url = row?.url ? String(row.url) : '';
    } catch {
      // non-fatal
    }
  }

  if (!url) return res.status(400).json({ success: false, error: 'No URL provided and no prior audit found' });

  const encodedUrl = encodeURIComponent(url);
  // The client has no /fixes/wizard route, so this used to land on a blank
  // page. The remediation wizard lives on Score Fix and opens with wizard=1.
  const wizardPath = `/app/score-fix?wizard=1&source=aloe-autofix&mode=${mode}&url=${encodedUrl}`;

  return res.status(200).json({
    success: true,
    status: 'wizard_required',
    code: 'ALOE_AUTOFIX_WIZARD_REQUIRED',
    url,
    mode,
    user_facing_action: 'open_remediation_wizard',
    remediation_wizard: {
      path: wizardPath,
      connect_repo_required: true,
      reason: 'Repository access is required before AiVIS can apply verified autofix patches.',
    },
    message:
      'Autofix requires repository connection. Open the remediation wizard to connect your repo and run fixes tied to audit evidence.',
  });
});

/* ─── POST /api/aloe/autofix/:issueId ─────────────────────────────── */
/**
 * Trigger a fix for a single identified gap.
 * Registered AFTER /autofix/run-all to avoid shadowing.
 * Body: {}
 * Returns: { fixJobId, status }
 */
router.use('/autofix', (req: Request, res: Response, next) => {
  if (!requireAlignment(req, res)) return;
  next();
}, aloeAutofixRouter);

/* ─── GET /api/aloe/gaps ─────────────────────────────────────────── */
/**
 * Gap breakdown by type.
 * Returns: { total_gaps, by_type[], top_insights[] }
 *
 * gap types: structure_missing | weak_claims | missing_schema | entity_confusion
 */
router.get('/gaps', async (req: Request, res: Response) => {
  if (!requireAlignment(req, res)) return;

  const uid = userId(req);


  try {
    const site = await requestSite(req, res);
    if (site === undefined) return;
    const params: unknown[] = [uid];
    const siteSql = auditSiteSql(site, params);

    // Pull recommendations from the latest complete audit of the picked site
    const auditRow = await tenantQuery(
      `SELECT result FROM audits WHERE user_id = $1 AND status IN ('complete', 'completed')${siteSql} ORDER BY created_at DESC LIMIT 1`,
      params,
    )
      .then((r: any) => r.rows[0] || null);

    const recommendations: any[] = Array.isArray(auditRow?.result?.recommendations)
      ? auditRow.result.recommendations
      : [];

    const structureIssues = recommendations.filter(
      (r) =>
        /structure|heading|h1|answer.?block|tldr|summary/i.test(r.title + r.description),
    );
    const weakClaims = recommendations.filter((r) =>
      /claim|evidence|specificity|proof|vague|weak/i.test(r.title + r.description),
    );
    const missingSchema = recommendations.filter((r) =>
      /schema|json-ld|faq|structured.?data/i.test(r.title + r.description),
    );
    const entityConfusion = recommendations.filter((r) =>
      /entity|clarity|brand|identity|disambiguation/i.test(r.title + r.description),
    );

    const byType = [
      {
        gap_type: 'structure_missing',
        label: 'Structure Issues',
        count: structureIssues.length,
        severity: 'high',
        description: 'Pages lack answer-first structure that AI models can extract',
        fix_strategy: 'inject_answer_block',
        fix_label: 'Add Answer Block + Summary Bullets',
        examples: structureIssues.slice(0, 3).map((r) => r.title),
      },
      {
        gap_type: 'weak_claims',
        label: 'Weak Claims',
        count: weakClaims.length,
        severity: 'medium',
        description: 'Claims lack numbers, comparisons, or verifiable specifics',
        fix_strategy: 'strengthen_claims',
        fix_label: 'Add Quantified Evidence + Source Citations',
        examples: weakClaims.slice(0, 3).map((r) => r.title),
      },
      {
        gap_type: 'missing_schema',
        label: 'Missing Schema',
        count: missingSchema.length,
        severity: 'high',
        description: 'FAQPage, HowTo, and Article schema absent or incomplete',
        fix_strategy: 'inject_faq_schema',
        fix_label: 'Inject FAQPage + HowTo Schema',
        examples: missingSchema.slice(0, 3).map((r) => r.title),
      },
      {
        gap_type: 'entity_confusion',
        label: 'Entity Confusion',
        count: entityConfusion.length,
        severity: 'medium',
        description: 'AI cannot disambiguate brand entity from similar concepts',
        fix_strategy: 'clarify_entity',
        fix_label: 'Add Entity Clarity Block + Knowledge Graph Signals',
        examples: entityConfusion.slice(0, 3).map((r) => r.title),
      },
    ];

    const totalGaps = byType.reduce((sum, g) => sum + g.count, 0);

    // Top actionable insights (highest severity first, most fixable)
    const topInsights = buildTopInsights(byType, recommendations);

    return res.json({
      success: true,
      total_gaps: totalGaps,
      scan_id: null,
      evidence_status: recommendations.length > 0 ? 'ledger_derived' : 'no_completed_audit_recommendations',
      breakdown: byType.map((g) => ({
        type: g.gap_type,
        count: g.count,
        severity: g.severity,
        problem: g.description,
        impact: getGapImpact(g.gap_type),
        fix_preview: g.fix_label,
        affected_pages: 0,
      })),
      top_insights: topInsights,
    });
  } catch (err: any) {
    console.error('[ALOE /gaps]', err?.message);
    return res.status(500).json({ success: false, error: 'Gap data unavailable' });
  }
});

/* ─── GET /api/aloe/pages ────────────────────────────────────────── */
/**
 * Page-level extractability scores.
 * Returns: { pages[] }, each with ai_extractability_score, sections_used, issues[]
 */
router.get('/pages', async (req: Request, res: Response) => {
  // Read-only view of the user's own audits. Open to every signed-in tier:
  // /app/home renders this for all users, and the gate made the home page
  // fail to load for Observer and Starter (file header: observer/starter get
  // read-only views).

  const uid = userId(req);


  try {
    const site = await requestSite(req, res);
    if (site === undefined) return;
    const params: unknown[] = [uid];
    const siteSql = auditSiteSql(site, params);
    const rows = await tenantQuery(
      `SELECT id, url, visibility_score, result, created_at
         FROM audits
         WHERE user_id = $1
           AND status IN ('complete', 'completed')${siteSql}
         ORDER BY created_at DESC
         LIMIT 25`,
      params,
    )
      .then((r: any) => r.rows);

    const pages = rows.map((row: any) => {
      const result: any = row.result ?? {};
      const score = Number(row.visibility_score ?? 0);
      const extractabilityScore = computeExtractabilityScore(result, score);

      const sectionsExtracted = extractSectionsUsed(result);
      const missingStructures = extractMissingStructures(result);
      return {
        page_id: String(row.id),
        url: String(row.url || ''),
        title: String(row.url || '').replace(/^https?:\/\//, '').split('/')[0],
        extractability_score: extractabilityScore,
        sections_total: sectionsExtracted.length + missingStructures.length,
        sections_extracted: sectionsExtracted.length,
        sections_ignored: missingStructures.length,
        has_schema: Boolean((result?.scores?.structured_data_quality ?? result?.scores?.schema_structured_data ?? 0) > 50),
        top_gap: missingStructures[0] ?? null,
        last_analyzed: new Date(row.created_at).toISOString(),
        fix_available: extractabilityScore < 70,
      };
    });

    return res.json({ success: true, pages });
  } catch (err: any) {
    console.error('[ALOE /pages]', err?.message);
    return res.status(500).json({ success: false, error: 'Page data unavailable' });
  }
});

/* ─── GET /api/aloe/pages/:pageId ────────────────────────────────── */
/**
 * Page detail, visual overlay data for extracted/ignored sections.
 */
router.get('/pages/:pageId', async (req: Request, res: Response) => {
  if (!requireAlignment(req, res)) return;

  const uid = userId(req);

  const pageId = String(req.params.pageId || '');

  try {
    const row = await loadAccessibleAuditWithColumns(pageId, uid, 'a.id, a.url, a.visibility_score, a.result, a.created_at');

    if (!row) return res.status(404).json({ success: false, error: 'Page not found' });

    const result: any = row.result ?? {};
    const score = Number(row.visibility_score ?? 0);

    const extractedSecs = extractSectionsUsed(result);
    const ignoredSecs = extractIgnoredSections(result);
    const missingStructs = extractMissingStructures(result);
    const extractabilityScore = computeExtractabilityScore(result, score);
    return res.json({
      success: true,
      page_id: String(row.id),
      url: String(row.url || ''),
      title: String(row.url || '').replace(/^https?:\/\//, '').split('/')[0],
      extractability_score: extractabilityScore,
      sections_total: extractedSecs.length + ignoredSecs.length,
      sections_extracted: extractedSecs.length,
      sections_ignored: ignoredSecs.length,
      has_schema: Boolean((result?.scores?.structured_data_quality ?? result?.scores?.schema_structured_data ?? 0) > 50),
      top_gap: missingStructs[0] ?? null,
      sections: [
        ...extractedSecs.map((h, i) => ({ id: `ext_${i}`, heading: h, extracted: true })),
        ...ignoredSecs.map((h, i) => ({ id: `ign_${i}`, heading: h, extracted: false, reason: 'AI crawler skips this section' })),
      ],
      schema_blocks: extractSchemaBlocks(result).map((s) => ({
        type: s.split(' (')[0],
        present: s.includes('(present)'),
        suggestion: s.includes('(missing)') ? `Add ${s.split(' (')[0]} schema` : undefined,
      })),
      fix_panel: buildFixPanel(result).map((f) => ({
        type: f.type,
        label: f.label,
        description: f.estimated_impact,
        prompt_template: `Generate ${f.type.replace(/_/g, ' ')} markup for this page to improve AI citation probability.`,
      })),
    });
  } catch (err: any) {
    console.error('[ALOE /pages/:pageId]', err?.message);
    return res.status(500).json({ success: false, error: 'Page detail unavailable' });
  }
});

/**
 * user_settings was read and written here but never created by any schema
 * step, so every PUT /api/aloe/settings 500'd and toggles never saved.
 * Created on first use (idempotent); rows go with the user on account deletion.
 */
let userSettingsTableReady: Promise<void> | null = null;
function ensureUserSettingsTable(): Promise<void> {
  if (!userSettingsTableReady) {
    userSettingsTableReady = tenantQuery(
      `CREATE TABLE IF NOT EXISTS user_settings (
         user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
         aloe_settings JSONB NOT NULL DEFAULT '{}'::jsonb,
         updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
       )`,
      [],
    )
      .then(() => undefined)
      .catch((err: unknown) => {
        userSettingsTableReady = null;
        throw err;
      });
  }
  return userSettingsTableReady;
}

/* ─── GET /api/aloe/settings ─────────────────────────────────────── */
/**
 * Returns the user's ALOE auto-optimization settings.
 */
router.get('/settings', async (req: Request, res: Response) => {
  if (!requireAlignment(req, res)) return;

  const uid = userId(req);

  try {
    // Try user_settings table; fall back to defaults
    let settings: AloeSettings = defaultAloeSettings();

    try {
      await ensureUserSettingsTable();
      const row = await tenantQuery(`SELECT aloe_settings FROM user_settings WHERE user_id = $1 LIMIT 1`, [uid])
        .then((r: any) => r.rows[0] || null);

      if (row?.aloe_settings && typeof row.aloe_settings === 'object') {
        settings = { ...defaultAloeSettings(), ...row.aloe_settings };
      }
    } catch {
      // user_settings table may not have aloe_settings column yet
    }

    return res.json({ success: true, settings });
  } catch (err: any) {
    console.error('[ALOE /settings GET]', err?.message);
    return res.status(500).json({ success: false, error: 'Settings unavailable' });
  }
});

/* ─── PUT /api/aloe/settings ─────────────────────────────────────── */
router.put('/settings', async (req: Request, res: Response) => {
  if (!requireAlignment(req, res)) return;

  const uid = userId(req);

  const incoming = req.body ?? {};
  const allowed: (keyof AloeSettings)[] = [
    'auto_generate_answerpacks',
    'auto_deploy_edge',
    'weekly_retest',
    'deployment_mode',
    'notify_citation_loss',
    'notify_competitor_overtake',
    'notify_new_opportunity',
  ];

  const patch: Partial<AloeSettings> = {};
  for (const key of allowed) {
    if (key in incoming) {
      (patch as any)[key] = incoming[key];
    }
  }

  if (Object.keys(patch).length === 0) {
    return res.status(400).json({ success: false, error: 'No valid settings provided' });
  }

  await ensureUserSettingsTable();
  await tenantQuery(
    `INSERT INTO user_settings (user_id, aloe_settings, updated_at)
     VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (user_id) DO UPDATE
       SET aloe_settings = user_settings.aloe_settings || $2::jsonb,
           updated_at    = NOW()`,
    [uid, JSON.stringify(patch)],
  );

  return res.json({ success: true, updated: patch, persisted: true });
});

/* ─── GET /api/aloe/edge-injection ──────────────────────────────── */
/**
 * Returns edge injection config + per-page performance data.
 */
router.get('/edge-injection', async (req: Request, res: Response) => {
  if (!requireAlignment(req, res)) return;

  const uid = userId(req);

  // Pull latest injection records from auto_score_fix_jobs (merged = deployed)
  let injections: any[] = [];
  try {
    injections = await tenantQuery(
      `SELECT id, target_url, fix_type, status, created_at, metadata
         FROM auto_score_fix_jobs
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT 10`,
      [uid],
    )
      .then((r: any) => r.rows);
  } catch {
    // table may not exist
  }

  const injectionsFormatted = injections.map((row: any) => {
    const meta: any = typeof row.metadata === 'object' ? row.metadata : {};
    return {
      id: String(row.id),
      url: String(row.target_url || ''),
      injected_types: Array.isArray(meta.fix_types)
        ? meta.fix_types
        : [String(row.fix_type || 'answer_block')],
      status: String(row.status || 'staged'),
      citation_uplift: meta.citation_uplift_pct ?? null,
      deployed_at: row.created_at ? new Date(row.created_at).toISOString() : null,
      bot_targeting: meta.bot_targeting ?? true,
    };
  });

  return res.json({
    success: true,
    config: {
      active: injectionsFormatted.length > 0,
      target_bots: ['GPTBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended'],
      injection_types: ['answerpack', 'schema_json_ld', 'faq_block', 'citation_anchor'],
      edge_worker_url: null,
    },
    pages: injectionsFormatted.map((i) => ({
      page_id: i.id,
      url: i.url,
      injected: i.status === 'merged' || i.status === 'injected' || i.status === 'complete',
      citation_uplift: i.citation_uplift,
      last_tested: i.deployed_at,
      answerpack_slug: null,
    })),
    aggregate: {
      total_pages: injectionsFormatted.length,
      injected_pages: injectionsFormatted.filter((i) => i.status === 'merged' || i.status === 'complete').length,
      avg_citation_uplift: computeAvgUplift(injectionsFormatted),
    },
  });
});

/* ─── POST /api/aloe/edge-injection ─────────────────────────────── */
router.post('/edge-injection', async (req: Request, res: Response) => {
  if (!requireAlignment(req, res)) return;

  // In full implementation: queue injection job via Cloudflare Worker or edge config
  const config = req.body ?? {};
  return res.json({
    success: true,
    applied: {
      url: config.url,
      injection_types: config.injection_types ?? ['answer_block'],
      mode: config.mode ?? 'edge',
      queued_at: new Date().toISOString(),
    },
  });
});

/* ─── helpers ────────────────────────────────────────────────────── */

interface AloeSettings {
  auto_generate_answerpacks: boolean;
  auto_deploy_edge: boolean;
  weekly_retest: boolean;
  deployment_mode: 'safe' | 'assisted' | 'autonomous';
  notify_citation_loss: boolean;
  notify_competitor_overtake: boolean;
  notify_new_opportunity: boolean;
}

function defaultAloeSettings(): AloeSettings {
  return {
    auto_generate_answerpacks: true,
    auto_deploy_edge: false,
    weekly_retest: true,
    deployment_mode: 'safe',
    notify_citation_loss: true,
    notify_competitor_overtake: true,
    notify_new_opportunity: true,
  };
}

function inferGapType(result: any): string {
  const recs: any[] = Array.isArray(result?.recommendations) ? result.recommendations : [];
  const schemaCount = recs.filter((r) => /schema|json-ld/i.test(r.title + r.description)).length;
  const structureCount = recs.filter((r) => /structure|heading|answer/i.test(r.title)).length;
  if (schemaCount >= structureCount) return 'missing_schema';
  if (structureCount > 0) return 'structure_missing';
  return 'weak_claims';
}

function inferFixStrategy(result: any): string {
  const gap = inferGapType(result);
  const map: Record<string, string> = {
    missing_schema: 'inject_faq_schema',
    structure_missing: 'inject_answer_block',
    weak_claims: 'strengthen_claims',
    entity_confusion: 'clarify_entity',
  };
  return map[gap] ?? 'inject_answer_block';
}

function computeOpportunityPriority(competitorCount: number): number {
  return Math.min(1.0, 0.5 + competitorCount * 0.1);
}

function computeExtractabilityScore(result: any, visScore: number): number {
  const scores = result?.scores ?? {};
  const schema = Number(scores.structured_data_quality ?? scores.schema_structured_data ?? scores.schema_readiness ?? 0);
  const readability = Number(scores.content_depth ?? scores.entity_heading_signals ?? scores.ai_readability ?? 0);
  const content = Number(scores.content_depth ?? scores.content_depth_quality ?? 0);
  if (schema || readability || content) {
    return Math.round((schema * 0.4 + readability * 0.35 + content * 0.25) / 100 * 100);
  }
  return Math.max(0, Math.min(100, Math.round(visScore * 0.85)));
}

function extractSectionsUsed(result: any): string[] {
  const recs: any[] = Array.isArray(result?.recommendations) ? result.recommendations : [];
  const sections = new Set<string>();

  if ((result?.scores?.structured_data_quality ?? result?.scores?.schema_structured_data ?? 0) > 50) sections.add('Schema markup');
  if ((result?.scores?.entity_heading_signals ?? result?.scores?.heading_structure ?? 0) > 50) sections.add('Heading structure');
  if ((result?.scores?.interpretation_stability ?? result?.scores?.meta_tags_open_graph ?? 0) > 50) sections.add('Meta description');
  if ((result?.scores?.content_depth ?? result?.scores?.content_depth_quality ?? 0) > 60) sections.add('Main body content');
  if (recs.some((r) => /faq/i.test(r.title))) sections.add('FAQ section');

  return Array.from(sections);
}

function extractMissingStructures(result: any): string[] {
  const missing: string[] = [];
  const scores = result?.scores ?? {};

  if (!(scores.structured_data_quality ?? scores.schema_structured_data) || (scores.structured_data_quality ?? scores.schema_structured_data ?? 0) < 50)
    missing.push('FAQ Schema (FAQPage)');
  if (!(scores.content_depth ?? scores.ai_readability) || (scores.content_depth ?? scores.ai_readability ?? 0) < 50) missing.push('Answer block (TL;DR)');
  if (!(scores.content_depth ?? scores.content_depth_quality) || (scores.content_depth ?? scores.content_depth_quality ?? 0) < 50)
    missing.push('Structured content depth');
  if ((scores.entity_heading_signals ?? scores.heading_structure ?? 0) < 50)
    missing.push('Question-format H2s');

  return missing;
}

function extractIgnoredSections(result: any): string[] {
  const ignored: string[] = [];
  const scores = result?.scores ?? {};

  if ((scores.structured_data_quality ?? scores.schema_structured_data ?? 0) < 30) ignored.push('Schema markup region (malformed)');
  if (!result?.evidence_manifest) ignored.push('Footer content');
  ignored.push('Navigation elements', 'Cookie consent banners');

  return ignored;
}

function extractSchemaBlocks(result: any): string[] {
  const blocks: string[] = [];
  const recs: any[] = Array.isArray(result?.recommendations) ? result.recommendations : [];

  const hasFaq = recs.some((r) => /faq/i.test(r.title + r.description));
  const hasOrg = (result?.scores?.structured_data_quality ?? result?.scores?.schema_structured_data ?? 0) > 60;
  const hasArticle = (result?.scores?.content_depth ?? result?.scores?.content_depth_quality ?? 0) > 60;

  if (!hasFaq) blocks.push('FAQPage (missing)');
  if (!hasOrg) blocks.push('Organization (missing)');
  if (!hasArticle) blocks.push('Article (missing)');
  if (hasOrg) blocks.push('Organization (present)');

  return blocks;
}

function buildFixPanel(result: any): Array<{ type: string; label: string; estimated_impact: string }> {
  const missing = extractMissingStructures(result);
  return missing.map((m) => {
    const type = m.includes('FAQ') ? 'faq_schema' : m.includes('Answer') ? 'answer_block' : m.includes('H2') ? 'question_headings' : 'structured_table';
    return {
      type,
      label: `Add: ${m}`,
      estimated_impact: type === 'faq_schema' ? '+12–18% citation probability' : '+6–10% citation probability',
    };
  });
}

function buildTopInsights(
  byType: any[],
  recommendations: any[],
): Array<{ gap_type: string; problem: string; impact: string; fix: string; affected_count: number }> {
  const highSeverity = byType.filter((g) => g.severity === 'high').slice(0, 3);

  return highSeverity.map((gap) => ({
    gap_type: gap.gap_type,
    problem: getGapProblem(gap.gap_type),
    impact: getGapImpact(gap.gap_type),
    fix: gap.fix_label,
    affected_count: gap.count,
  }));
}

function getGapProblem(gapType: string): string {
  const map: Record<string, string> = {
    structure_missing: 'Page does not provide a direct answer in the first 100 words',
    weak_claims: 'Claims lack verifiable specifics (numbers, comparisons, sources)',
    missing_schema: 'No FAQPage or HowTo schema, AI cannot extract structured Q&A',
    entity_confusion: 'Brand entity is not clearly disambiguated from similar concepts',
  };
  return map[gapType] ?? 'Unknown gap';
}

function getGapImpact(gapType: string): string {
  const map: Record<string, string> = {
    structure_missing: 'Low extraction probability, AI skips unstructured intros',
    weak_claims: 'Claims get replaced by more specific competitor content',
    missing_schema: 'AI cannot surface your FAQ answers in direct-answer cards',
    entity_confusion: 'AI may attribute your facts to a competitor or generic concept',
  };
  return map[gapType] ?? 'Unknown impact';
}

function detectAnswerBlock(result: any): boolean {
  const recs: any[] = Array.isArray(result?.recommendations) ? result.recommendations : [];
  const noAnswerBlock = recs.some((r) => /answer.?block|tldr|summary/i.test(r.title + r.description));
  return !noAnswerBlock && (result?.scores?.answer_readiness ?? result?.scores?.ai_readability ?? 0) > 60;
}

function computeAvgUplift(injections: any[]): number | null {
  const uplifts = injections
    .filter((i) => typeof i.citation_uplift === 'number')
    .map((i) => i.citation_uplift);
  if (!uplifts.length) return null;
  return Math.round(uplifts.reduce((s, v) => s + v, 0) / uplifts.length);
}

export default router;

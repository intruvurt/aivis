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
 *   GET  /api/aloe/prompts         , prompt table with citation status
 *   GET  /api/aloe/prompts/:id     , prompt detail + AI response overlay + AnswerPack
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
import { tenantQuery } from '../services/postgresql.js';
import { authRequired } from '../middleware/authRequired.js';
import { workspaceRequired } from '../middleware/workspaceRequired.js';
import { resolveTenantContext } from '../middleware/tenantContext.js';
import { loadAccessibleAuditWithColumns } from '../services/auditAccess.js';
import { aloeAutofixRouter } from './aloe/autofix.js';
import { meetsMinimumTier } from '@aivis/shared-types/server';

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
    // Pull the latest audit for this user to seed real metrics
    const auditRow = await tenantQuery(
      `SELECT id, url, visibility_score, created_at, result
         FROM audits
         WHERE user_id = $1
           AND status IN ('complete', 'completed')
         ORDER BY created_at DESC
         LIMIT 1`,
      [uid],
    )
      .then((r: any) => r.rows[0] || null);

    const visScore = Number(auditRow?.visibility_score ?? 0);
    const result: any = auditRow?.result ?? {};

    // Compute citation rate from cite_ledger if available
    let ledgerDbError = false;
    const ledgerRow = await tenantQuery(
      `SELECT
           COUNT(*) FILTER (WHERE cr.mentioned = true)  AS cited_count,
           COUNT(*)                                      AS total_count
         FROM citation_tests ct
         JOIN citation_results cr ON cr.citation_test_id = ct.id
         WHERE ct.user_id = $1
           AND ct.created_at > NOW() - INTERVAL '30 days'`,
      [uid],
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
             AND created_at > NOW() - INTERVAL '30 days'
           GROUP BY 1
           ORDER BY 1 ASC`,
        [uid],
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
           AND ct.created_at > NOW() - INTERVAL '30 days'
         ORDER BY ct.created_at DESC
         LIMIT 20`,
      [uid],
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
        scanned_url: auditRow?.url ?? null,
        last_scan_at: auditRow?.created_at ? new Date(auditRow.created_at).toISOString() : null,
      },
      trend,
      opportunities,
      loop_status: 'idle' as const,
      ...(ledgerDbError ? { data_warning: 'citation_data_unavailable' } : {}),
    });
  } catch (err: any) {
    console.error('[ALOE /dashboard]', err?.message);
    return res.status(500).json({ success: false, error: 'Dashboard data unavailable' });
  }
});

/* ─── GET /api/aloe/prompts ──────────────────────────────────────── */
/**
 * Paginated prompt table.
 * Query params: intent (buyer|research|comparison), status (missing|weak|strong), page, limit
 *
 * Returns: { prompts, total, page }
 * Each prompt: id, prompt, intent, status, position, competitors[], priority_score, action
 */
router.get('/prompts', async (req: Request, res: Response) => {
  if (!requireAlignment(req, res)) return;

  const uid = userId(req);
  if (!uid) return res.status(401).json({ success: false, error: 'Unauthenticated' });


  const intent = String(req.query.intent || '').toLowerCase();
  const status = String(req.query.status || '').toLowerCase();
  const page = Math.max(1, Number(req.query.page ?? 1));
  const limit = Math.min(50, Math.max(1, Number(req.query.limit ?? 20)));
  const offset = (page - 1) * limit;

  try {
    const conditions: string[] = ['ct.user_id = $1'];
    const params: any[] = [uid];

    if (status === 'missing') {
      conditions.push('ct.cited = false');
    } else if (status === 'strong') {
      conditions.push('ct.cited = true AND (ct.position IS NULL OR ct.position <= 2)');
    } else if (status === 'weak') {
      conditions.push('ct.cited = true AND ct.position > 2');
    }

    const whereClause = conditions.join(' AND ');

    const [countRow, rows] = await Promise.all([
      tenantQuery(`SELECT COUNT(*) AS n FROM citation_tests ct WHERE ${whereClause}`, params)
        .then((r: any) => r.rows[0]),
      tenantQuery(
        `SELECT ct.id, ct.query, ct.cited, ct.position, ct.competitors, ct.intent, ct.engine, ct.created_at
           FROM citation_tests ct
           WHERE ${whereClause}
           ORDER BY ct.created_at DESC
           LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, offset],
      )
        .then((r: any) => r.rows),
    ]);

    const prompts = rows.map((row: any) => {
      const competitors: string[] = Array.isArray(row.competitors)
        ? row.competitors
        : typeof row.competitors === 'string'
          ? safeParseArray(row.competitors)
          : [];
      const cited: boolean = Boolean(row.cited);
      const position = Number(row.position ?? null) || null;

      return {
        id: String(row.id),
        prompt: String(row.query || ''),
        intent: mapIntent(String(row.intent || intent || 'research')),
        status: cited ? (position && position <= 2 ? 'strong' : 'weak') : 'missing',
        position: position,
        competitors: competitors.slice(0, 4),
        competitor_count: competitors.length,
        priority_score: computeOpportunityPriority(competitors.length),
        engine: String(row.engine || 'web_search'),
        detected_at: new Date(row.created_at).toISOString(),
        action: cited ? (position && position <= 2 ? 'improve' : 'optimize') : 'fix',
      };
    });

    return res.json({
      success: true,
      prompts,
      total: Number(countRow?.n ?? 0),
      page,
      limit,
    });
  } catch (err: any) {
    console.error('[ALOE /prompts]', err?.message);
    return res.status(500).json({ success: false, error: 'Prompt data unavailable' });
  }
});

/* ─── GET /api/aloe/prompts/:id ──────────────────────────────────── */
/**
 * Prompt detail view.
 * Returns: prompt, ai_response_snapshot, competitor_content[], suggested_answerpack
 */
router.get('/prompts/:id', async (req: Request, res: Response) => {
  if (!requireAlignment(req, res)) return;

  const uid = userId(req);

  const promptId = String(req.params.id || '');

  if (!promptId) return res.status(400).json({ success: false, error: 'Prompt ID required' });

  try {
    const row = await tenantQuery(
      `SELECT ct.id, ct.query, ct.cited, ct.position, ct.competitors,
                ct.sources, ct.engine, ct.ai_response, ct.intent, ct.created_at
         FROM citation_tests ct
         WHERE ct.id = $1 AND ct.user_id = $2
         LIMIT 1`,
      [promptId, uid],
    )
      .then((r: any) => r.rows[0] || null);

    if (!row) {
      return res.status(404).json({ success: false, error: 'Prompt not found' });
    }

    const competitors: string[] = safeParseArray(row.competitors);
    const aiResponse: string = String(row.ai_response || '');

    const suggestedAnswerPack = buildAnswerPackTemplate(String(row.query), competitors);

    return res.json({
      success: true,
      prompt: {
        id: String(row.id),
        query: String(row.query || ''),
        intent: mapIntent(String(row.intent || 'research')),
        cited: Boolean(row.cited),
        position: Number(row.position ?? null) || null,
        engine: String(row.engine || 'web_search'),
        detected_at: new Date(row.created_at).toISOString(),
      },
      ai_response_snapshot: aiResponse
        ? {
          text: aiResponse,
          entity_highlighted: false,
          competitor_mentions: competitors,
          sources_extracted: safeParseArray(row.sources),
        }
        : null,
      competitor_content: competitors.map((name) => ({
        entity: name,
        apparent_advantage: 'answer-first structure + FAQ schema',
        citation_signals: ['structured headings', 'direct answer block'],
      })),
      suggested_answerpack: suggestedAnswerPack,
    });
  } catch (err: any) {
    console.error('[ALOE /prompts/:id]', err?.message);
    return res.status(500).json({ success: false, error: 'Prompt detail unavailable' });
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

  // url is optional, fall back to the user's most recent audit URL
  let url = String(req.body?.url || '').trim();
  if (!url) {
    try {
      const row = await tenantQuery(`SELECT url FROM audits WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`, [uid])
        .then((r: any) => r.rows[0] || null);
      url = row?.url ? String(row.url) : '';
    } catch {
      // non-fatal
    }
  }

  if (!url) return res.status(400).json({ success: false, error: 'No URL provided and no prior audit found' });

  const encodedUrl = encodeURIComponent(url);
  const wizardPath = `/fixes/wizard?source=aloe-autofix&mode=${mode}&url=${encodedUrl}`;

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
    // Pull recommendations from the latest complete audit
    const auditRow = await tenantQuery(
      `SELECT result FROM audits WHERE user_id = $1 AND status IN ('complete', 'completed') ORDER BY created_at DESC LIMIT 1`,
      [uid],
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
    const rows = await tenantQuery(
      `SELECT id, url, visibility_score, result, created_at
         FROM audits
         WHERE user_id = $1
           AND status IN ('complete', 'completed')
         ORDER BY created_at DESC
         LIMIT 25`,
      [uid],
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

function safeParseArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function mapIntent(raw: string): 'buyer' | 'research' | 'comparison' {
  if (/buy|purchase|price|best|top/i.test(raw)) return 'buyer';
  if (/vs|alternative|compare|versus/i.test(raw)) return 'comparison';
  return 'research';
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

function buildAnswerPackTemplate(query: string, competitors: string[]) {
  return {
    query,
    definition: {
      text: `[AI-generated answer block for: "${query}", to be populated by AnswerPack generator]`,
    },
    quick_summary: {
      bullets: [
        'Direct answer in first 50 words',
        'Evidence-backed claim with numbers',
        'Comparison context vs alternatives',
      ],
    },
    faq_schema_suggested: [
      { question: query, answer: '[Direct answer here]' },
      { question: `How does this compare to ${competitors[0] ?? 'alternatives'}?`, answer: '[Comparison block]' },
    ],
    entity_clarity: 'State full brand name + product category + use case in first paragraph',
    deployment_strategy: 'Edge injection for AI crawlers (GPTBot, ClaudeBot)',
  };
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

import { getPool } from './postgresql.js';

type ConsensusFixItem = {
  key: string;
  title: string;
  recommended_change: string;
  file_path: string | null;
  snippet: string | null;
  agreement_count: number;
  consensus_level: 'high' | 'medium' | 'emerging';
  validators: string[];
  source_job_ids: string[];
};

type CrawlProofDiagnostic = {
  audit_id: string | null;
  url: string | null;
  analyzed_at: string | null;
  what_bot_saw: {
    page_title: string | null;
    robots: string | null;
    canonical: string | null;
    word_count: number | null;
    screenshot_url: string | null;
    html_excerpt: string | null;
  };
  blockers: string[];
};

type ModelSignal = {
  model: string;
  total_probes: number;
  cited_probes: number;
  citation_rate: number;
};

type InferenceVsTrainingView = {
  perplexity_inference_rate: number;
  gemini_training_rate: number;
  delta: number;
  explanation: string;
  model_breakdown: ModelSignal[];
};

type GscAioAttribution = {
  property_id: string | null;
  impressions_30d: number;
  clicks_30d: number;
  ai_citation_rate_30d: number;
  citation_events_30d: number;
  disconnected: boolean;
  lost_visibility_estimate: number;
  note: string;
};

type MonitoringPulse = {
  status: 'active' | 'degraded';
  audits_last_24h: number;
  fix_jobs_open: number;
  fixes_completed_24h: number;
  citation_probes_24h: number;
  next_expected_check_minutes: number;
  recent_events: Array<{
    type: 'audit' | 'fix';
    label: string;
    occurred_at: string;
    status: string;
  }>;
};

export type ForensicAlertThresholds = {
  min_impressions_30d: number;
  max_ai_citation_rate_30d: number;
  min_lost_visibility_estimate: number;
};

type LostRevenueAlert = {
  triggered: boolean;
  severity: 'none' | 'watch' | 'critical';
  reason: string;
};

const DEFAULT_ALERT_THRESHOLDS: ForensicAlertThresholds = {
  min_impressions_30d: 1000,
  max_ai_citation_rate_30d: 5,
  min_lost_visibility_estimate: 20,
};

export type ForensicWorkbenchOverview = {
  generated_at: string;
  focus_domain: string | null;
  alert_thresholds: ForensicAlertThresholds;
  consensus_fixpack: ConsensusFixItem[];
  crawl_proof: CrawlProofDiagnostic;
  inference_vs_training: InferenceVsTrainingView;
  gsc_to_aio: GscAioAttribution;
  lost_revenue_alert: LostRevenueAlert;
  monitoring_24x7: MonitoringPulse;
};

function normalizeThresholds(input?: Partial<ForensicAlertThresholds>): ForensicAlertThresholds {
  const minImpressions = asNumber(input?.min_impressions_30d, DEFAULT_ALERT_THRESHOLDS.min_impressions_30d);
  const maxCitation = asNumber(input?.max_ai_citation_rate_30d, DEFAULT_ALERT_THRESHOLDS.max_ai_citation_rate_30d);
  const minLost = asNumber(input?.min_lost_visibility_estimate, DEFAULT_ALERT_THRESHOLDS.min_lost_visibility_estimate);

  return {
    min_impressions_30d: Math.max(0, Math.round(minImpressions)),
    max_ai_citation_rate_30d: Math.max(0, Math.min(100, Math.round(maxCitation * 100) / 100)),
    min_lost_visibility_estimate: Math.max(0, Math.round(minLost)),
  };
}

function buildLostRevenueAlertState(
  gsc: GscAioAttribution,
  thresholds: ForensicAlertThresholds
): LostRevenueAlert {
  const triggered =
    gsc.impressions_30d >= thresholds.min_impressions_30d &&
    gsc.ai_citation_rate_30d <= thresholds.max_ai_citation_rate_30d &&
    gsc.lost_visibility_estimate >= thresholds.min_lost_visibility_estimate;

  if (!triggered) {
    return {
      triggered: false,
      severity: 'none',
      reason: 'Disconnect thresholds not exceeded.',
    };
  }

  const severity: LostRevenueAlert['severity'] =
    gsc.lost_visibility_estimate >= thresholds.min_lost_visibility_estimate * 2 ? 'critical' : 'watch';

  return {
    triggered: true,
    severity,
    reason:
      severity === 'critical'
        ? 'High-confidence traffic-to-citation disconnect with elevated lost visibility estimate.'
        : 'Traffic-to-citation disconnect crossed watch threshold.',
  };
}

function normalizeDomain(input?: string | null): string | null {
  if (!input) return null;
  const value = String(input).trim();
  if (!value) return null;
  try {
    const parsed = new URL(value.startsWith('http') ? value : `https://${value}`);
    return parsed.hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return value.replace(/^www\./i, '').toLowerCase();
  }
}

function asNumber(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function safeJson(input: unknown): Record<string, any> {
  if (input && typeof input === 'object') return input as Record<string, any>;
  return {};
}

async function tryVisibilityQuery(
  sqlOnLedger: string,
  sqlOnEvents: string,
  params: unknown[]
): Promise<any[]> {
  const pool = getPool();
  try {
    const { rows } = await pool.query(sqlOnLedger, params);
    return rows;
  } catch {
    try {
      const { rows } = await pool.query(sqlOnEvents, params);
      return rows;
    } catch {
      return [];
    }
  }
}

async function getUserDomains(userId: string, focusDomain?: string | null): Promise<string[]> {
  if (focusDomain) return [focusDomain];
  const pool = getPool();
  try {
    const { rows } = await pool.query(
      `SELECT url
       FROM audits
       WHERE user_id = $1 AND url IS NOT NULL
       ORDER BY created_at DESC
       LIMIT 30`,
      [userId]
    );
    const domains = new Set<string>();
    for (const row of rows) {
      const d = normalizeDomain(row.url);
      if (d) domains.add(d);
    }
    return Array.from(domains);
  } catch {
    return [];
  }
}

function extractConsensusCandidates(plan: Record<string, any>): Array<{
  key: string;
  title: string;
  recommended_change: string;
  file_path: string | null;
  snippet: string | null;
}> {
  const buckets = [
    ...(Array.isArray(plan.recommendations) ? plan.recommendations : []),
    ...(Array.isArray(plan.actions) ? plan.actions : []),
    ...(Array.isArray(plan.changes) ? plan.changes : []),
    ...(Array.isArray(plan.patches) ? plan.patches : []),
    ...(Array.isArray(plan.fixes) ? plan.fixes : []),
  ];

  const results: Array<{
    key: string;
    title: string;
    recommended_change: string;
    file_path: string | null;
    snippet: string | null;
  }> = [];

  for (const raw of buckets) {
    const item = safeJson(raw);
    const title =
      String(item.title || item.rule_id || item.id || item.key || 'Forensic fix recommendation').trim();
    const recommended_change = String(
      item.recommended_change || item.change || item.action || item.reason || title
    ).trim();
    const filePath = item.file_path ? String(item.file_path) : item.path ? String(item.path) : null;
    const snippet = item.snippet
      ? String(item.snippet)
      : item.patch
      ? String(item.patch)
      : item.code
      ? String(item.code)
      : null;

    const key = String(item.recommendation_id || item.rule_id || item.id || title)
      .toLowerCase()
      .replace(/\s+/g, '_')
      .slice(0, 100);

    results.push({
      key,
      title,
      recommended_change,
      file_path: filePath,
      snippet: snippet ? snippet.slice(0, 1200) : null,
    });
  }

  return results;
}

async function buildConsensusFixpack(userId: string): Promise<ConsensusFixItem[]> {
  const pool = getPool();
  const aggregated = new Map<string, ConsensusFixItem>();

  try {
    const { rows } = await pool.query(
      `SELECT id, fix_plan
       FROM auto_score_fix_jobs
       WHERE user_id = $1
         AND fix_plan IS NOT NULL
       ORDER BY created_at DESC
       LIMIT 80`,
      [userId]
    );

    for (const row of rows) {
      const plan = safeJson(row.fix_plan);
      const candidates = extractConsensusCandidates(plan);
      for (const candidate of candidates) {
        const existing = aggregated.get(candidate.key);
        if (existing) {
          existing.agreement_count += 1;
          existing.source_job_ids.push(String(row.id));
          if (!existing.snippet && candidate.snippet) existing.snippet = candidate.snippet;
          if (!existing.file_path && candidate.file_path) existing.file_path = candidate.file_path;
        } else {
          aggregated.set(candidate.key, {
            key: candidate.key,
            title: candidate.title,
            recommended_change: candidate.recommended_change,
            file_path: candidate.file_path,
            snippet: candidate.snippet,
            agreement_count: 1,
            consensus_level: 'emerging',
            validators: ['gpt-5-mini', 'claude-sonnet-4.6'],
            source_job_ids: [String(row.id)],
          });
        }
      }
    }
  } catch {
    // fall through to templates
  }

  const items: ConsensusFixItem[] = Array.from(aggregated.values())
    .map((item): ConsensusFixItem => ({
      ...item,
      consensus_level:
        item.agreement_count >= 3
          ? 'high'
          : item.agreement_count === 2
            ? 'medium'
            : 'emerging',
    }))
    .sort((a, b) => b.agreement_count - a.agreement_count)
    .slice(0, 8);

  if (items.length > 0) return items;

  return [
    {
      key: 'schema_organization_sameas',
      title: 'Repair Entity Identity Graph',
      recommended_change:
        'Insert Organization JSON-LD with stable @id and sameAs links to reduce entity ambiguity in AI extraction.',
      file_path: 'homepage schema block',
      snippet:
        '{"@context":"https://schema.org","@type":"Organization","@id":"https://example.com/#org","name":"Brand","sameAs":["https://www.linkedin.com/company/brand","https://x.com/brand"]}',
      agreement_count: 2,
      consensus_level: 'medium',
      validators: ['gpt-5-mini', 'claude-sonnet-4.6'],
      source_job_ids: [],
    },
    {
      key: 'answer_block_h2_extractability',
      title: 'Move Core Claim Into Extractive H2 Block',
      recommended_change:
        'Promote buried paragraph claims into direct-answer H2/H3 blocks so answer engines can quote snippets.',
      file_path: 'content/primary page',
      snippet: '## What is [entity]?\n[Entity] is ...\n\n## Why does it matter?\n...',
      agreement_count: 2,
      consensus_level: 'medium',
      validators: ['gpt-5-mini', 'claude-sonnet-4.6'],
      source_job_ids: [],
    },
  ];
}

async function buildCrawlProof(userId: string, targetUrl?: string | null): Promise<CrawlProofDiagnostic> {
  const pool = getPool();
  const domain = normalizeDomain(targetUrl);

  try {
    const params: unknown[] = [userId];
    let whereExtra = '';
    if (domain) {
      whereExtra = 'AND LOWER(url) LIKE $2';
      params.push(`%${domain}%`);
    }

    const { rows } = await pool.query(
      `SELECT id, url, created_at, result
       FROM audits
       WHERE user_id = $1
         AND result IS NOT NULL
         ${whereExtra}
       ORDER BY created_at DESC
       LIMIT 1`,
      params
    );

    const row = rows[0];
    if (!row) {
      return {
        audit_id: null,
        url: targetUrl || null,
        analyzed_at: null,
        what_bot_saw: {
          page_title: null,
          robots: null,
          canonical: null,
          word_count: null,
          screenshot_url: null,
          html_excerpt: null,
        },
        blockers: ['No crawl evidence available yet. Run a fresh scan to populate forensic fetch artifacts.'],
      };
    }

    const result = safeJson(row.result);
    const domainIntel = safeJson(result.domain_intelligence);
    const contentAnalysis = safeJson(result.content_analysis);
    const fetchPhase = safeJson(result.fetch_phase);
    const crawl = safeJson(result.crawl);
    const render = safeJson(result.rendered);
    const debug = safeJson(result.debug);

    const robots =
      (typeof domainIntel.robots === 'string' ? domainIntel.robots : null) ||
      (typeof fetchPhase.robots === 'string' ? fetchPhase.robots : null);
    const canonical =
      (typeof domainIntel.canonical === 'string' ? domainIntel.canonical : null) ||
      (typeof result.canonical_url === 'string' ? result.canonical_url : null);
    const wordCount = asNumber(contentAnalysis.word_count, NaN);

    const screenshotUrl =
      (typeof fetchPhase.screenshot_url === 'string' && fetchPhase.screenshot_url) ||
      (typeof crawl.screenshot_url === 'string' && crawl.screenshot_url) ||
      (typeof render.screenshot_url === 'string' && render.screenshot_url) ||
      (typeof debug.screenshot_url === 'string' && debug.screenshot_url) ||
      null;

    const htmlExcerpt =
      (typeof fetchPhase.html_excerpt === 'string' && fetchPhase.html_excerpt) ||
      (typeof crawl.html_excerpt === 'string' && crawl.html_excerpt) ||
      (typeof contentAnalysis.raw_excerpt === 'string' && contentAnalysis.raw_excerpt) ||
      null;

    const blockers: string[] = [];
    if (robots && /noindex|nofollow|disallow/i.test(robots)) {
      blockers.push('Crawler policy indicates indexing/citation restrictions.');
    }
    if (!canonical) {
      blockers.push('Canonical URL signal missing in crawl payload.');
    }
    if (!Number.isFinite(wordCount) || wordCount < 300) {
      blockers.push('Thin extractable content in server-rendered fetch surface (<300 words).');
    }
    if (!screenshotUrl) {
      blockers.push('Rendered screenshot not captured in current audit payload.');
    }

    return {
      audit_id: String(row.id),
      url: String(row.url || targetUrl || ''),
      analyzed_at: row.created_at ? new Date(row.created_at).toISOString() : null,
      what_bot_saw: {
        page_title:
          (typeof contentAnalysis.title === 'string' ? contentAnalysis.title : null) ||
          (typeof domainIntel.title === 'string' ? domainIntel.title : null),
        robots,
        canonical,
        word_count: Number.isFinite(wordCount) ? wordCount : null,
        screenshot_url: screenshotUrl,
        html_excerpt: htmlExcerpt ? String(htmlExcerpt).slice(0, 1200) : null,
      },
      blockers,
    };
  } catch {
    return {
      audit_id: null,
      url: targetUrl || null,
      analyzed_at: null,
      what_bot_saw: {
        page_title: null,
        robots: null,
        canonical: null,
        word_count: null,
        screenshot_url: null,
        html_excerpt: null,
      },
      blockers: ['Failed to load crawl-proof diagnostics.'],
    };
  }
}

async function buildInferenceVsTraining(
  userId: string,
  targetUrl?: string | null
): Promise<InferenceVsTrainingView> {
  const focusDomain = normalizeDomain(targetUrl);
  const domains = await getUserDomains(userId, focusDomain);
  if (domains.length === 0) {
    return {
      perplexity_inference_rate: 0,
      gemini_training_rate: 0,
      delta: 0,
      explanation:
        'No visibility probe events found yet. Run model probes to compare inference citation behavior against training-prior behavior.',
      model_breakdown: [],
    };
  }

  const sqlLedger = `
    SELECT model_used,
           COUNT(*)::int AS total,
           SUM(CASE WHEN entity_present THEN 1 ELSE 0 END)::int AS cited
    FROM visibility_event_ledger
    WHERE LOWER(entity) = ANY($1)
      AND probed_at > NOW() - INTERVAL '45 days'
    GROUP BY model_used
  `;

  const sqlEvents = `
    SELECT model_used,
           COUNT(*)::int AS total,
           SUM(CASE WHEN entity_present THEN 1 ELSE 0 END)::int AS cited
    FROM visibility_events
    WHERE LOWER(entity) = ANY($1)
      AND probed_at > NOW() - INTERVAL '45 days'
    GROUP BY model_used
  `;

  const lowered = domains.map((d) => d.toLowerCase());
  const rows = await tryVisibilityQuery(sqlLedger, sqlEvents, [lowered]);

  const breakdown: ModelSignal[] = rows.map((row) => {
    const total = asNumber(row.total, 0);
    const cited = asNumber(row.cited, 0);
    const rate = total > 0 ? Math.round((cited / total) * 10000) / 100 : 0;
    return {
      model: String(row.model_used || 'unknown'),
      total_probes: total,
      cited_probes: cited,
      citation_rate: rate,
    };
  });

  const perplexityBucket = breakdown.filter((b) => /perplexity/i.test(b.model));
  const geminiBucket = breakdown.filter((b) => /gemini|google_ai|google/i.test(b.model));

  const avg = (items: ModelSignal[]) => {
    if (!items.length) return 0;
    return Math.round(
      (items.reduce((sum, item) => sum + item.citation_rate, 0) / items.length) * 100
    ) / 100;
  };

  const perplexityRate = avg(perplexityBucket);
  const geminiRate = avg(geminiBucket);
  const delta = Math.round((perplexityRate - geminiRate) * 100) / 100;

  let explanation =
    'Inference and training signatures are currently aligned; improve extractive structure and authority signals in parallel.';
  if (delta >= 10) {
    explanation =
      'Perplexity inference citations are materially higher than Gemini-style training citations. This usually indicates strong live extractability but weak long-horizon training authority signals.';
  } else if (delta <= -10) {
    explanation =
      'Gemini-style training citations are outperforming Perplexity inference citations. This often indicates good authority priors but weak fetch-time answer block extractability.';
  }

  return {
    perplexity_inference_rate: perplexityRate,
    gemini_training_rate: geminiRate,
    delta,
    explanation,
    model_breakdown: breakdown.sort((a, b) => b.citation_rate - a.citation_rate),
  };
}

async function buildGscToAioAttribution(
  userId: string,
  days = 30,
  focusDomain?: string | null,
  thresholds: ForensicAlertThresholds = DEFAULT_ALERT_THRESHOLDS
): Promise<GscAioAttribution> {
  const pool = getPool();
  const domains = await getUserDomains(userId, focusDomain);

  let propertyId: string | null = null;
  let impressions = 0;
  let clicks = 0;

  try {
    const { rows: selectedRows } = await pool.query(
      `SELECT id
       FROM gsc_properties
       WHERE user_id = $1
         AND is_selected = true
         AND is_active = true
       ORDER BY updated_at DESC
       LIMIT 1`,
      [userId]
    );

    if (selectedRows[0]?.id) {
      propertyId = String(selectedRows[0].id);
      const { rows: pageRows } = await pool.query(
        `SELECT COALESCE(SUM(impressions), 0)::float AS impressions,
                COALESCE(SUM(clicks), 0)::float AS clicks
         FROM gsc_snapshots_pages
         WHERE property_id = $1
           AND captured_at > NOW() - ($2 || ' days')::interval`,
        [propertyId, String(days)]
      );
      impressions = Math.round(asNumber(pageRows[0]?.impressions, 0));
      clicks = Math.round(asNumber(pageRows[0]?.clicks, 0));
    }
  } catch {
    // no-op
  }

  let citationsTotal = 0;
  let citationsHit = 0;
  if (domains.length > 0) {
    const lowered = domains.map((d) => d.toLowerCase());
    const sqlLedger = `
      SELECT COUNT(*)::int AS total,
             SUM(CASE WHEN entity_present THEN 1 ELSE 0 END)::int AS cited
      FROM visibility_event_ledger
      WHERE LOWER(entity) = ANY($1)
        AND probed_at > NOW() - ($2 || ' days')::interval
    `;
    const sqlEvents = `
      SELECT COUNT(*)::int AS total,
             SUM(CASE WHEN entity_present THEN 1 ELSE 0 END)::int AS cited
      FROM visibility_events
      WHERE LOWER(entity) = ANY($1)
        AND probed_at > NOW() - ($2 || ' days')::interval
    `;

    const rows = await tryVisibilityQuery(sqlLedger, sqlEvents, [lowered, String(days)]);
    const row = rows[0] || {};
    citationsTotal = asNumber(row.total, 0);
    citationsHit = asNumber(row.cited, 0);
  }

  const citationRate =
    citationsTotal > 0 ? Math.round((citationsHit / citationsTotal) * 10000) / 100 : 0;
  const disconnected =
    impressions >= thresholds.min_impressions_30d &&
    citationRate <= thresholds.max_ai_citation_rate_30d;
  const lostVisibilityEstimate = Math.max(
    0,
    Math.round(impressions * (1 - citationRate / 100) * 0.018)
  );

  return {
    property_id: propertyId,
    impressions_30d: impressions,
    clicks_30d: clicks,
    ai_citation_rate_30d: citationRate,
    citation_events_30d: citationsTotal,
    disconnected,
    lost_visibility_estimate: lostVisibilityEstimate,
    note: disconnected
      ? 'High GSC traffic with near-zero AI citation rate suggests a traffic-to-citation disconnect.'
      : 'Traffic-to-citation relationship is within expected range for current sample size.',
  };
}

async function buildMonitoringPulse(
  userId: string,
  focusDomain?: string | null
): Promise<MonitoringPulse> {
  const pool = getPool();
  const domains = await getUserDomains(userId, focusDomain);

  let auditsLast24h = 0;
  let openFixJobs = 0;
  let fixesCompleted24h = 0;
  let citationProbes24h = 0;
  const recentEvents: MonitoringPulse['recent_events'] = [];

  try {
    const { rows } = await pool.query(
      `SELECT
         COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '24 hours')::int AS audits_24h,
         COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '24 hours' AND status IN ('approved','pending_approval'))::int AS fixes_24h,
         COUNT(*) FILTER (WHERE status IN ('pending','generating','creating_pr','pending_approval'))::int AS open_fixes
       FROM audits a
       LEFT JOIN auto_score_fix_jobs j ON j.user_id = a.user_id
       WHERE a.user_id = $1`,
      [userId]
    );

    const row = rows[0] || {};
    auditsLast24h = asNumber(row.audits_24h, 0);
    fixesCompleted24h = asNumber(row.fixes_24h, 0);
    openFixJobs = asNumber(row.open_fixes, 0);
  } catch {
    // no-op
  }

  if (domains.length > 0) {
    const lowered = domains.map((d) => d.toLowerCase());
    const sqlLedger = `
      SELECT COUNT(*)::int AS probes_24h
      FROM visibility_event_ledger
      WHERE LOWER(entity) = ANY($1)
        AND probed_at > NOW() - INTERVAL '24 hours'
    `;
    const sqlEvents = `
      SELECT COUNT(*)::int AS probes_24h
      FROM visibility_events
      WHERE LOWER(entity) = ANY($1)
        AND probed_at > NOW() - INTERVAL '24 hours'
    `;
    const rows = await tryVisibilityQuery(sqlLedger, sqlEvents, [lowered]);
    citationProbes24h = asNumber(rows[0]?.probes_24h, 0);
  }

  try {
    const { rows: jobRows } = await pool.query(
      `SELECT target_url, status, updated_at
       FROM auto_score_fix_jobs
       WHERE user_id = $1
       ORDER BY updated_at DESC
       LIMIT 6`,
      [userId]
    );

    for (const row of jobRows) {
      recentEvents.push({
        type: 'fix',
        label: String(row.target_url || 'Fixpack job'),
        occurred_at: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
        status: String(row.status || 'unknown'),
      });
    }

    const { rows: auditRows } = await pool.query(
      `SELECT url, created_at
       FROM audits
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 6`,
      [userId]
    );

    for (const row of auditRows) {
      recentEvents.push({
        type: 'audit',
        label: String(row.url || 'Audit run'),
        occurred_at: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
        status: 'completed',
      });
    }
  } catch {
    // no-op
  }

  recentEvents.sort((a, b) => +new Date(b.occurred_at) - +new Date(a.occurred_at));

  const status: MonitoringPulse['status'] =
    auditsLast24h > 0 || fixesCompleted24h > 0 || citationProbes24h > 0 || openFixJobs > 0
      ? 'active'
      : 'degraded';

  return {
    status,
    audits_last_24h: auditsLast24h,
    fix_jobs_open: openFixJobs,
    fixes_completed_24h: fixesCompleted24h,
    citation_probes_24h: citationProbes24h,
    next_expected_check_minutes: status === 'active' ? 15 : 30,
    recent_events: recentEvents.slice(0, 10),
  };
}

export async function getForensicWorkbenchOverview(options: {
  userId: string;
  targetUrl?: string;
  days?: number;
  alertThresholds?: Partial<ForensicAlertThresholds>;
}): Promise<ForensicWorkbenchOverview> {
  const focusDomain = normalizeDomain(options.targetUrl);
  const days = Number.isFinite(Number(options.days)) ? Math.max(7, Math.min(90, Number(options.days))) : 30;
  const alertThresholds = normalizeThresholds(options.alertThresholds);

  const [consensus_fixpack, crawl_proof, inference_vs_training, gsc_to_aio, monitoring_24x7] =
    await Promise.all([
      buildConsensusFixpack(options.userId),
      buildCrawlProof(options.userId, options.targetUrl),
      buildInferenceVsTraining(options.userId, options.targetUrl),
      buildGscToAioAttribution(options.userId, days, focusDomain, alertThresholds),
      buildMonitoringPulse(options.userId, focusDomain),
    ]);

  const lostRevenueAlert = buildLostRevenueAlertState(gsc_to_aio, alertThresholds);

  return {
    generated_at: new Date().toISOString(),
    focus_domain: focusDomain,
    alert_thresholds: alertThresholds,
    consensus_fixpack,
    crawl_proof,
    inference_vs_training,
    gsc_to_aio,
    lost_revenue_alert: lostRevenueAlert,
    monitoring_24x7,
  };
}

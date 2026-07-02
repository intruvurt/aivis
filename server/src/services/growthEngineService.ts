import { randomUUID } from 'crypto';
import { getPool } from './postgresql.js';
import { enqueueAuditJob } from '../infra/queues/auditQueue.js';
import { appendCreditLedgerEvent } from './creditLedger.js';

export type GrowthWorkflowEventType =
  | 'page_land'
  | 'audit_start'
  | 'audit_complete'
  | 'finding_viewed'
  | 'upgrade_prompt_seen'
  | 'upgrade_clicked'
  | 'upgrade_converted'
  | 'scorefix_viewed'
  | 'scorefix_purchased'
  | 'tier_changed'
  | 'portfolio_project_created'
  | 'portfolio_task_created'
  | 'portfolio_daily_run'
  | 'pipeline_fix_executed'
  | 'pipeline_status_viewed'
  | 'tam_scan_started'
  | 'tam_scan_completed'
  | 'outreach_generated'
  | 'signup_completed'
  | 'login_completed'
  | 'first_audit';

export type TamOpportunity = {
  source: string;
  url: string;
  title: string;
  snippet: string;
  detectedAt: string;
  sentiment: 'positive' | 'negative' | 'neutral';
  intentScore: number;
  reasons: string[];
  recommendedTier: 'starter' | 'alignment' | 'signal';
  ctaUrl: string;
};

let workflowTableReady = false;

async function ensureGrowthWorkflowTable(): Promise<void> {
  if (workflowTableReady) return;
  await getPool().query(`
    CREATE TABLE IF NOT EXISTS growth_workflow_events (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL,
      workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
      session_id TEXT,
      scan_id TEXT,
      event_type TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'unknown',
      tier TEXT,
      value NUMERIC NOT NULL DEFAULT 0,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE growth_workflow_events
      ADD COLUMN IF NOT EXISTS workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE;
    CREATE INDEX IF NOT EXISTS idx_growth_workflow_events_user_time
      ON growth_workflow_events(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_growth_workflow_events_workspace_time
      ON growth_workflow_events(workspace_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_growth_workflow_events_user_event
      ON growth_workflow_events(user_id, event_type, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_growth_workflow_events_user_source
      ON growth_workflow_events(user_id, source, created_at DESC);
  `);
  workflowTableReady = true;
}

// ── Niche categories for TAM feed ────────────────────────────────────────────

export interface TamNicheCategory {
  id: string;
  label: string;
  group: string;
  keywords: string[];
}

export const TAM_NICHE_CATEGORIES: TamNicheCategory[] = [
  // SaaS & Technology
  { id: 'saas-b2b',       label: 'SaaS / B2B Software',        group: 'Tech',      keywords: ['SaaS', 'B2B software', 'startup', 'product-led', 'churn', 'MRR', 'ARR'] },
  { id: 'dev-tools',      label: 'Dev Tools & APIs',            group: 'Tech',      keywords: ['developer tool', 'API', 'SDK', 'open source', 'CLI', 'library'] },
  { id: 'ai-ml',          label: 'AI & Machine Learning',       group: 'Tech',      keywords: ['LLM', 'AI tool', 'generative AI', 'machine learning', 'ChatGPT', 'Claude', 'Gemini', 'Perplexity'] },
  { id: 'cybersecurity',  label: 'Cybersecurity',               group: 'Tech',      keywords: ['infosec', 'security', 'breach', 'pentesting', 'vulnerability', 'SIEM', 'SOC'] },
  { id: 'cloud-infra',    label: 'Cloud Infrastructure',        group: 'Tech',      keywords: ['AWS', 'cloud', 'DevOps', 'Kubernetes', 'serverless', 'Docker', 'IaC'] },
  { id: 'nocode',         label: 'No-Code / Low-Code',          group: 'Tech',      keywords: ['no-code', 'Webflow', 'Bubble', 'automation', 'Zapier', 'Make'] },
  { id: 'martech',        label: 'Marketing Technology',        group: 'Tech',      keywords: ['marketing automation', 'CRM', 'email platform', 'HubSpot', 'Salesforce', 'attribution'] },

  // E-commerce & Retail
  { id: 'ecommerce-dtc',  label: 'E-commerce & DTC',            group: 'Commerce',  keywords: ['Shopify', 'DTC', 'dropshipping', 'ecommerce', 'AOV', 'LTV', 'conversion rate'] },
  { id: 'fashion',        label: 'Fashion & Apparel',           group: 'Commerce',  keywords: ['clothing brand', 'streetwear', 'fashion startup', 'wholesale', 'SKU'] },
  { id: 'beauty',         label: 'Beauty & Skincare',           group: 'Commerce',  keywords: ['skincare', 'cosmetics', 'beauty brand', 'formulation', 'INCI', 'clean beauty'] },
  { id: 'supplements',    label: 'Supplements & Wellness',      group: 'Commerce',  keywords: ['supplement', 'nootropics', 'protein', 'wellness brand', 'FDA', 'third-party testing'] },
  { id: 'pet',            label: 'Pet Products & Services',     group: 'Commerce',  keywords: ['pet care', 'dog food', 'pet subscription', 'veterinary', 'pet brand'] },

  // Services & Professional
  { id: 'digital-agency', label: 'Digital Marketing Agencies',  group: 'Services',  keywords: ['marketing agency', 'SEO agency', 'paid ads', 'ROAS', 'client retention', 'white label'] },
  { id: 'freelancing',    label: 'Freelancing & Consulting',    group: 'Services',  keywords: ['freelance', 'consulting', 'Upwork', 'Fiverr', 'contracts', 'retainer', 'rates'] },
  { id: 'real-estate',    label: 'Real Estate',                 group: 'Services',  keywords: ['proptech', 'real estate agent', 'property management', 'REI', 'MLS', 'mortgage'] },
  { id: 'recruiting',     label: 'Recruiting & HR Tech',        group: 'Services',  keywords: ['talent acquisition', 'ATS', 'HR software', 'hiring', 'onboarding', 'headhunting'] },
  { id: 'legal',          label: 'Legal Services',              group: 'Services',  keywords: ['law firm', 'legal tech', 'attorney', 'contract', 'litigation', 'legal marketing'] },
  { id: 'accounting',     label: 'Accounting & Finance',        group: 'Services',  keywords: ['CPA', 'bookkeeping', 'fintech', 'tax software', 'accounts payable', 'audit'] },

  // Health & Wellness
  { id: 'mental-health',  label: 'Mental Health & Therapy',     group: 'Health',    keywords: ['therapy app', 'mental wellness', 'coaching', 'burnout', 'anxiety', 'therapist marketing'] },
  { id: 'fitness',        label: 'Fitness & Personal Training', group: 'Health',    keywords: ['personal trainer', 'gym', 'fitness app', 'workout', 'strength training', 'HIIT'] },
  { id: 'nutrition',      label: 'Nutrition & Dietetics',       group: 'Health',    keywords: ['dietitian', 'nutrition', 'meal plan', 'macros', 'food sensitivity', 'gut health'] },
  { id: 'telehealth',     label: 'Telehealth & MedTech',        group: 'Health',    keywords: ['telemedicine', 'digital health', 'HIPAA', 'RPM', 'EHR', 'health startup'] },

  // Content & Media
  { id: 'creator-economy', label: 'Creator Economy',            group: 'Media',     keywords: ['YouTuber', 'content creator', 'monetization', 'Patreon', 'sponsorship', 'brand deal'] },
  { id: 'newsletters',    label: 'Newsletters & Publishing',    group: 'Media',     keywords: ['Substack', 'newsletter', 'open rate', 'paid subscriber', 'editorial', 'publishing'] },
  { id: 'podcasting',     label: 'Podcasting',                  group: 'Media',     keywords: ['podcast', 'podcast growth', 'downloads', 'Spotify', 'Apple Podcasts', 'monetize'] },
  { id: 'online-courses', label: 'Online Education & Courses',  group: 'Media',     keywords: ['online course', 'cohort', 'e-learning', 'Teachable', 'course creator', 'student LTV'] },
  { id: 'gaming',         label: 'Gaming & Esports',            group: 'Media',     keywords: ['indie game', 'game studio', 'esports', 'Steam', 'Unity', 'Unreal', 'game marketing'] },

  // Finance
  { id: 'personal-finance', label: 'Personal Finance',          group: 'Finance',   keywords: ['budgeting', 'FIRE', 'financial independence', 'debt', 'savings rate', 'HYSA'] },
  { id: 'fintech',        label: 'Fintech & Neobanks',          group: 'Finance',   keywords: ['neobank', 'payment', 'embedded finance', 'BaaS', 'card issuing', 'KYC'] },
  { id: 'investing',      label: 'Investing & Wealth Mgmt',     group: 'Finance',   keywords: ['portfolio', 'robo-advisor', 'ETF', 'stock picker', 'wealth management', 'fiduciary'] },
  { id: 'crypto-web3',    label: 'Crypto & Web3',               group: 'Finance',   keywords: ['DeFi', 'NFT', 'blockchain', 'smart contract', 'token', 'crypto marketing'] },

  // Local & Offline
  { id: 'restaurants',    label: 'Restaurants & Food Service',  group: 'Local',     keywords: ['restaurant marketing', 'food delivery', 'ghost kitchen', 'Yelp', 'OpenTable', 'menu'] },
  { id: 'home-services',  label: 'Home Services',               group: 'Local',     keywords: ['HVAC', 'plumber', 'contractor', 'roofing', 'service area business', 'local leads'] },
  { id: 'automotive',     label: 'Automotive',                  group: 'Local',     keywords: ['car dealership', 'auto repair', 'EV', 'fleet', 'parts', 'service drive'] },
  { id: 'events',         label: 'Events & Hospitality',        group: 'Local',     keywords: ['event planning', 'venue', 'wedding', 'catering', 'ticketing', 'hospitality'] },

  // B2B
  { id: 'manufacturing',  label: 'Manufacturing & Supply Chain', group: 'B2B',      keywords: ['supply chain', 'ERP', 'manufacturing SaaS', 'industrial', 'OEM', 'procurement'] },
  { id: 'logistics',      label: 'Logistics & Shipping',        group: 'B2B',       keywords: ['3PL', 'freight', 'last-mile', 'WMS', 'shipping rates', 'fulfillment'] },
  { id: 'cleantech',      label: 'Climate & CleanTech',         group: 'B2B',       keywords: ['solar', 'carbon credits', 'clean energy', 'ESG', 'net zero', 'EV charging'] },
  { id: 'construction',   label: 'Construction & PropTech',     group: 'B2B',       keywords: ['construction management', 'proptech', 'building software', 'BIM', 'permitting'] },
];

export const TAM_NICHE_GROUPS = [...new Set(TAM_NICHE_CATEGORIES.map(c => c.group))];

function buildAnalyzeLink(domain: string): string {
  const clean = normalizeDomain(domain);
  if (!clean) return '/analyze';
  return `/analyze?url=${encodeURIComponent(clean)}`;
}

function inferTierFromIntent(score: number): 'starter' | 'alignment' | 'signal' {
  if (score >= 0.85) return 'signal';
  if (score >= 0.65) return 'alignment';
  return 'starter';
}

function scoreTamIntent(params: {
  source: string;
  title: string;
  snippet: string;
  domain: string;
  sentiment: 'positive' | 'negative' | 'neutral';
  nicheKeywords?: string[];
}): { intentScore: number; reasons: string[] } {
  const text = `${params.title} ${params.snippet}`.toLowerCase();
  const reasons: string[] = [];
  let score = 0;

  const sourceWeight: Record<string, number> = {
    reddit: 0.25,
    hackernews: 0.2,
    twitter: 0.12,
    bluesky: 0.12,
    quora: 0.15,
    github: 0.18,
    producthunt: 0.14,
  };
  score += sourceWeight[params.source] ?? 0.08;
  reasons.push(`source:${params.source}`);

  // Use user-supplied niche keywords when provided; fall back to AiVIS-specific patterns
  const highIntentPatterns = params.nicheKeywords?.length
    ? params.nicheKeywords.map(k => k.toLowerCase())
    : [
        'chatgpt', 'perplexity', 'not cited', 'not mentioned',
        'invisible', 'ai search', 'geo', 'citation', 'competitor',
      ];
  const matched = highIntentPatterns.filter((k) => text.includes(k));
  if (matched.length > 0) {
    score += Math.min(0.45, matched.length * 0.08);
    reasons.push(`intent:${matched.slice(0, 4).join('|')}`);
  }

  if (text.includes(params.domain.toLowerCase())) {
    score += 0.1;
    reasons.push('domain-mentioned');
  }

  if (params.sentiment === 'negative') {
    score += 0.15;
    reasons.push('pain-signal');
  }

  if (/agency|client|clients|consultant|consulting/.test(text)) {
    score += 0.1;
    reasons.push('agency-icp');
  }

  return {
    intentScore: Math.max(0, Math.min(1, Number(score.toFixed(2)))),
    reasons,
  };
}

export async function getTamOpportunitiesForUser(args: {
  userId: string;
  brand: string;
  domain: string;
  lookbackDays?: number;
  limit?: number;
  nicheKeywords?: string[];
}): Promise<TamOpportunity[]> {
  const safeLimit = Math.max(1, Math.min(Number(args.limit || 20), 50));
  const safeDays = Math.max(1, Math.min(Number(args.lookbackDays || 21), 90));
  const result = await getPool().query<{
    source: string;
    url: string;
    title: string;
    snippet: string;
    sentiment: 'positive' | 'negative' | 'neutral';
    detected_at: Date;
  }>(
    `SELECT source, url, title, snippet, sentiment, detected_at
     FROM brand_mentions
     WHERE user_id = $1
       AND (LOWER(brand) = LOWER($2) OR LOWER(domain) = LOWER($3))
       AND detected_at >= NOW() - INTERVAL '1 day' * $4
     ORDER BY detected_at DESC
     LIMIT $5`,
    [args.userId, args.brand, normalizeDomain(args.domain), safeDays, safeLimit * 4],
  );

  const opportunities = result.rows
    .map((row) => {
      const scored = scoreTamIntent({
        source: row.source,
        title: row.title,
        snippet: row.snippet,
        domain: normalizeDomain(args.domain),
        sentiment: row.sentiment || 'neutral',
        nicheKeywords: args.nicheKeywords,
      });
      return {
        source: row.source,
        url: row.url,
        title: row.title,
        snippet: row.snippet,
        detectedAt: new Date(row.detected_at).toISOString(),
        sentiment: row.sentiment || 'neutral',
        intentScore: scored.intentScore,
        reasons: scored.reasons,
        recommendedTier: inferTierFromIntent(scored.intentScore),
        ctaUrl: buildAnalyzeLink(args.domain),
      } satisfies TamOpportunity;
    })
    .filter((row) => row.intentScore >= 0.45)
    .sort((a, b) => b.intentScore - a.intentScore)
    .slice(0, safeLimit);

  return opportunities;
}

export function buildTamOutreachDraft(args: {
  brand: string;
  domain: string;
  opportunity: TamOpportunity;
}): {
  subject: string;
  message: string;
  ctaUrl: string;
  recommendedTier: 'starter' | 'alignment' | 'signal';
} {
  const host = normalizeDomain(args.domain);
  const headline = args.opportunity.title?.trim() || 'your recent AI visibility post';
  const source = args.opportunity.source;
  const tierHint =
    args.opportunity.recommendedTier === 'starter'
      ? 'Starter is usually enough to fix first-pass implementation gaps.'
      : args.opportunity.recommendedTier === 'alignment'
      ? 'Alignment is typically where teams fix recurring citation gaps.'
      : 'Signal is usually the right fit for high-urgency visibility displacement.';

  return {
    subject: `Ai visibility gap on ${host}: quick evidence-backed audit`,
    message: [
      `Saw your ${source} post about AI visibility (${headline}).`,
      `We ran this pattern repeatedly: when ChatGPT/Perplexity skip a domain, the gap is usually schema + entity clarity + citation anchors, not backlinks alone.`,
      `Here is a direct audit link for ${host}: ${args.opportunity.ctaUrl}`,
      `If your score lands below 40, we can prioritize the top fixes by projected citation lift. ${tierHint}`,
    ].join('\n\n'),
    ctaUrl: args.opportunity.ctaUrl,
    recommendedTier: args.opportunity.recommendedTier,
  };
}

export async function recordGrowthWorkflowEvent(args: {
  userId: string;
  workspaceId?: string;
  eventType: GrowthWorkflowEventType;
  source?: string;
  tier?: string;
  value?: number;
  scanId?: string;
  sessionId?: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  await ensureGrowthWorkflowTable();
  await getPool().query(
    `INSERT INTO growth_workflow_events
      (user_id, workspace_id, session_id, scan_id, event_type, source, tier, value, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      args.userId,
      args.workspaceId || null,
      args.sessionId || null,
      args.scanId || null,
      args.eventType,
      args.source || 'unknown',
      args.tier || null,
      Number.isFinite(Number(args.value)) ? Number(args.value) : 0,
      JSON.stringify(args.metadata || {}),
    ],
  );
}

export async function getGrowthRevenueSummary(userId: string, days = 30, workspaceId?: string): Promise<{
  windowDays: number;
  totals: {
    auditStarts: number;
    auditCompletions: number;
    upgrades: number;
    scorefixPurchases: number;
  };
  bySource: Array<{
    source: string;
    auditStarts: number;
    upgrades: number;
    scorefixPurchases: number;
    upgradeRate: number;
  }>;
}> {
  await ensureGrowthWorkflowTable();
  const safeDays = Math.max(1, Math.min(Number(days || 30), 120));

  const totalsRes = await getPool().query<{
    audit_starts: string;
    audit_completions: string;
    upgrades: string;
    scorefix_purchases: string;
  }>(
    `SELECT
       COUNT(*) FILTER (WHERE event_type = 'audit_start')::text AS audit_starts,
       COUNT(*) FILTER (WHERE event_type = 'audit_complete')::text AS audit_completions,
       COUNT(*) FILTER (WHERE event_type IN ('upgrade_converted','tier_changed'))::text AS upgrades,
       COUNT(*) FILTER (WHERE event_type = 'scorefix_purchased')::text AS scorefix_purchases
     FROM growth_workflow_events
     WHERE user_id = $1
       AND workspace_id IS NOT DISTINCT FROM $3
       AND created_at >= NOW() - INTERVAL '1 day' * $2`,
    [userId, safeDays, workspaceId || null],
  );

  const bySourceRes = await getPool().query<{
    source: string;
    audit_starts: string;
    upgrades: string;
    scorefix_purchases: string;
  }>(
    `SELECT
       source,
       COUNT(*) FILTER (WHERE event_type = 'audit_start')::text AS audit_starts,
       COUNT(*) FILTER (WHERE event_type IN ('upgrade_converted','tier_changed'))::text AS upgrades,
       COUNT(*) FILTER (WHERE event_type = 'scorefix_purchased')::text AS scorefix_purchases
     FROM growth_workflow_events
     WHERE user_id = $1
       AND workspace_id IS NOT DISTINCT FROM $3
       AND created_at >= NOW() - INTERVAL '1 day' * $2
     GROUP BY source
     ORDER BY upgrades DESC, audit_starts DESC`,
    [userId, safeDays, workspaceId || null],
  );

  const totalsRow = totalsRes.rows[0] || {
    audit_starts: '0',
    audit_completions: '0',
    upgrades: '0',
    scorefix_purchases: '0',
  };

  return {
    windowDays: safeDays,
    totals: {
      auditStarts: Number(totalsRow.audit_starts || 0),
      auditCompletions: Number(totalsRow.audit_completions || 0),
      upgrades: Number(totalsRow.upgrades || 0),
      scorefixPurchases: Number(totalsRow.scorefix_purchases || 0),
    },
    bySource: bySourceRes.rows.map((row) => {
      const auditStarts = Number(row.audit_starts || 0);
      const upgrades = Number(row.upgrades || 0);
      return {
        source: row.source || 'unknown',
        auditStarts,
        upgrades,
        scorefixPurchases: Number(row.scorefix_purchases || 0),
        upgradeRate: auditStarts > 0 ? Number((upgrades / auditStarts).toFixed(3)) : 0,
      };
    }),
  };
}

export type LeadTarget = {
  domain: string;
  source: 'saas_directory' | 'local_business' | 'startup_list' | 'manual';
};

function normalizeDomain(input: string): string {
  const text = String(input || '').trim().toLowerCase();
  if (!text) return '';
  const withProtocol = /^https?:\/\//.test(text) ? text : `https://${text}`;
  try {
    return new URL(withProtocol).hostname.toLowerCase();
  } catch {
    return '';
  }
}

export async function runAutoLeadEngine(userId: string, targets: LeadTarget[]): Promise<{ queued: number; leads: number }> {
  let queued = 0;
  let leads = 0;

  for (const target of targets) {
    const domain = normalizeDomain(target.domain);
    if (!domain) continue;

    await getPool().query(
      `INSERT INTO growth_leads (id, owner_user_id, domain, source, status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, 'queued', NOW(), NOW())
       ON CONFLICT (owner_user_id, domain)
       DO UPDATE SET source = EXCLUDED.source, updated_at = NOW()`,
      [randomUUID(), userId, domain, target.source]
    );
    leads += 1;

    await enqueueAuditJob({ url: domain, userId, priority: 'normal' });
    queued += 1;
  }

  return { queued, leads };
}

export async function buildOutreachPreview(domain: string, reportUrl: string): Promise<string> {
  const host = normalizeDomain(domain);
  return `We ran your site (${host}) through an AI visibility check.\n\nAI can read your site, but it is not choosing it consistently in answers.\n\nHere is your report:\n${reportUrl}\n\nIf you want, we can also send the top 3 fixes we’d apply first.`;
}

export async function getDailyGrowthDigest(userId: string, limit = 10): Promise<{
  biggestDrops: any[];
  biggestWins: any[];
}> {
  const safeLimit = Math.max(1, Math.min(50, Number(limit) || 10));

  // TENANT-SCOPED: filter by user_id so this never leaks cross-tenant audit data
  const drops = await getPool().query(
    `WITH ranked AS (
       SELECT
         user_id,
         url,
         visibility_score::float AS score,
         created_at,
         ROW_NUMBER() OVER (PARTITION BY user_id, url ORDER BY created_at DESC) AS rn
       FROM audits
       WHERE user_id = $2
         AND status = 'completed'
         AND created_at >= NOW() - INTERVAL '7 days'
     )
     SELECT l.url,
            (p.score - l.score) AS delta,
            l.score AS current_score,
            p.score AS previous_score
     FROM ranked l
     JOIN ranked p ON p.user_id = l.user_id AND p.url = l.url AND p.rn = 2
     WHERE l.rn = 1
     ORDER BY delta DESC
     LIMIT $1`,
    [safeLimit, userId]
  );

  // TENANT-SCOPED: filter by user_id so this never leaks cross-tenant audit data
  const wins = await getPool().query(
    `WITH ranked AS (
       SELECT
         user_id,
         url,
         visibility_score::float AS score,
         created_at,
         ROW_NUMBER() OVER (PARTITION BY user_id, url ORDER BY created_at DESC) AS rn
       FROM audits
       WHERE user_id = $2
         AND status = 'completed'
         AND created_at >= NOW() - INTERVAL '7 days'
     )
     SELECT l.url,
            (l.score - p.score) AS delta,
            l.score AS current_score,
            p.score AS previous_score
     FROM ranked l
     JOIN ranked p ON p.user_id = l.user_id AND p.url = l.url AND p.rn = 2
     WHERE l.rn = 1
     ORDER BY delta DESC
     LIMIT $1`,
    [safeLimit, userId]
  );

  return {
    biggestDrops: drops.rows,
    biggestWins: wins.rows,
  };
}

export async function redeemReferralBonus(args: {
  userId: string;
  referralCode: string;
  convertedUserId: string;
}): Promise<{ granted: boolean; creditsAdded: number }> {
  const code = String(args.referralCode || '').trim().toLowerCase();
  if (!code) return { granted: false, creditsAdded: 0 };

  const existing = await getPool().query(
    `SELECT id FROM growth_referrals
      WHERE owner_user_id = $1 AND referral_code = $2 AND converted_user_id = $3
      LIMIT 1`,
    [args.userId, code, args.convertedUserId]
  );
  if (existing.rows.length) return { granted: false, creditsAdded: 0 };

  await getPool().query(
    `INSERT INTO growth_referrals (
      id, owner_user_id, referral_code, converted_user_id, bonus_credits, created_at
    ) VALUES ($1, $2, $3, $4, 5, NOW())`,
    [randomUUID(), args.userId, code, args.convertedUserId]
  );

  await getPool().query(
    `INSERT INTO scan_pack_credits (user_id, credits_remaining, updated_at)
     VALUES ($1, 5, NOW())
     ON CONFLICT (user_id)
     DO UPDATE SET credits_remaining = scan_pack_credits.credits_remaining + 5, updated_at = NOW()`,
    [args.userId]
  );

  await appendCreditLedgerEvent({
    userId: args.userId,
    type: 'adjustment',
    delta: 5,
    source: 'system',
    requestId: `growth-referral:${args.userId}:${code}:${args.convertedUserId}`,
    metadata: {
      referralCode: code,
      convertedUserId: args.convertedUserId,
      reason: 'growth_referral_bonus',
    },
  });

  return { granted: true, creditsAdded: 5 };
}

export function buildViralReportSnippet(args: {
  domain: string;
  score: number;
  competitorScore: number;
}): string {
  return `This site vs competitors\n\nYou: ${Math.round(args.score)}\nCompetitor: ${Math.round(args.competitorScore)}\n\nSee if your site is being ignored too.`;
}

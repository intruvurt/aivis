// server/src/services/bixInsightService.ts
// Bix — AI Visibility Intelligence Agent
// - deterministic BRAG IDs
// - boundaries in excess
// - idempotent persistence (insight_key)
// - confidence scoring using mention KPIs
// - bounded notification delivery and lifecycle events

import { createHash } from 'crypto';
import { getPool } from './postgresql.js';
import { buildLlmTrackerSurface } from './llmTrackerBuilder.js';
import { createUserNotification } from './notificationService.js';
import { emitBackboneEvent } from './eventBackbone.js';
import { computeMentionKPIs } from './mentionTracker.js';

import type {
  CitationEngine,
  LlmTrackerRow,
  LlmTrackerSurface,
} from '@aivis/shared-types';

const ENGINE_LABELS: Record<CitationEngine, string> = {
  chatgpt: 'ChatGPT',
  perplexity: 'Perplexity',
  claude: 'Claude',
  google_ai: 'Google AI',
};

const ALERT_LIMITS = { gained: 5, lost: 5 } as const;

export interface BixInsightSummary {
  detected: number;
  delivered: number;
  failed: number;
  gains: number;
  losses: number;
}

export interface BixInsight {
  id: string; // BRAG prefixed id + engine + movement
  insightKey: string; // deterministic dedupe key
  type: 'citation_gain' | 'citation_loss';
  severity: 'low' | 'medium' | 'high';
  evidenceId: string;
  engine: CitationEngine;
  url: string;
  prompt: string;
  metadata: Record<string, unknown>;
  confidence?: number; // 0..1
  actions?: Array<{ title: string; priority: 'high' | 'medium' | 'low'; evidence_ids: string[] }>;
}

function truncate(v: string, n = 80) {
  return v.length > n ? `${v.slice(0, n - 1)}…` : v;
}

export function createBragEvidenceId(
  url: string,
  prompt: string,
  engine: CitationEngine,
  movement: string,
): string {
  const payload = ['BRAG:v2', url.trim().toLowerCase(), prompt.trim().toLowerCase(), engine, movement].join('|');
  return `BRAG-${createHash('sha256').update(payload).digest('hex').slice(0, 12).toUpperCase()}`;
}

function calculateSeverity(row: LlmTrackerRow) {
  if (row.visibility >= 80) return 'high';
  if (row.visibility >= 40) return 'medium';
  return 'low';
}

function calculateReach(row: LlmTrackerRow) {
  if (row.visibility >= 70 || (row.rank !== null && row.rank <= 3)) return 'High';
  if (row.visibility >= 35) return 'Medium';
  return 'Low';
}

function insightDeterministicKey(userId: string, url: string, evidenceId: string, movement: string) {
  const payload = [userId || 'anon', url, evidenceId, movement].join('|');
  return `bix:${createHash('sha256').update(payload).digest('hex').slice(0, 20)}`;
}

function buildInsight(url: string, row: LlmTrackerRow, userId: string): BixInsight {
  const movement = row.movement;
  const evidenceId = createBragEvidenceId(url, row.prompt, row.engine, movement);
  const insightKey = insightDeterministicKey(userId, url, evidenceId, movement);

  return {
    id: `${evidenceId}:${row.engine}:${movement}`,
    insightKey,
    type: movement === 'lost' ? 'citation_loss' : 'citation_gain',
    severity: calculateSeverity(row),
    evidenceId,
    engine: row.engine,
    url,
    prompt: row.prompt,
    metadata: { rank: row.rank, reach: calculateReach(row), topBrands: row.topBrands },
  };
}

async function findInsightByKey(pool: ReturnType<typeof getPool>, insightKey: string) {
  const { rows } = await pool.query(`SELECT id, insight_key, created_at, updated_at, payload FROM bix_insights WHERE insight_key = $1 LIMIT 1`, [insightKey]);
  return rows[0] ?? null;
}

async function upsertInsight(pool: ReturnType<typeof getPool>, insight: BixInsight) {
  const payload = {
    id: insight.id,
    type: insight.type,
    severity: insight.severity,
    evidenceId: insight.evidenceId,
    engine: insight.engine,
    url: insight.url,
    prompt: insight.prompt,
    metadata: insight.metadata,
    confidence: insight.confidence ?? null,
    actions: insight.actions ?? [],
  };

  const { rows } = await pool.query(
    `INSERT INTO bix_insights (insight_key, user_id, url, type, evidence_id, engine, severity, confidence, payload, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, NOW(), NOW())
     ON CONFLICT (insight_key) DO UPDATE SET
       confidence = EXCLUDED.confidence,
       severity = EXCLUDED.severity,
       payload = EXCLUDED.payload,
       updated_at = NOW()
     RETURNING id, created_at, updated_at`,
    [insight.insightKey, /* user_id */ null, insight.url, insight.type, insight.evidenceId, insight.engine, insight.severity, insight.confidence ?? null, JSON.stringify(payload)],
  );

  return rows[0];
}

/**
 * Compute a simple confidence score from multiple components.
 * Uses mention KPIs (brand health), evidence severity, and visibility.
 */
function computeConfidence(insight: BixInsight, mentionKpi?: { brand_health_score?: number }, meanVisibility = 0) {
  const evidenceQuality = insight.severity === 'high' ? 1 : insight.severity === 'medium' ? 0.6 : 0.3;
  const sourceAuthority = (mentionKpi?.brand_health_score ?? 50) / 100; // 0..1
  const visibility = Math.min(Math.max(meanVisibility / 100, 0), 1);

  // Weighted composition: evidence 35%, authority 30%, visibility 20%, freshness 15%
  const freshness = 1.0; // placeholder; we can refine with last-seen in future
  const score = evidenceQuality * 0.35 + sourceAuthority * 0.30 + visibility * 0.20 + freshness * 0.15;
  return Math.min(1, Math.max(0, Math.round(score * 100) / 100));
}

function generateRecoveryActions(insight: BixInsight) {
  const evidence = [insight.evidenceId];
  if (insight.type === 'citation_loss') {
    return [
      { title: 'Review the prompt / FAQ content that previously matched this query', priority: 'high' as const, evidence_ids: evidence },
      { title: 'Add explicit schema or FAQ snippet matching intent', priority: 'medium' as const, evidence_ids: evidence },
    ];
  }
  return [
    { title: 'Amplify the cited content (share, canonicalize, improve clarity)', priority: 'medium' as const, evidence_ids: evidence },
  ];
}

async function deliverInsight(userId: string | null, insight: BixInsight) {
  if (!userId) return false;
  try {
    await createUserNotification({
      userId,
      eventType: insight.type === 'citation_loss' ? 'citation_loss' : 'audit_completed',
      title: insight.type === 'citation_loss' ? `⚠️ Citation lost in ${ENGINE_LABELS[insight.engine]}` : `🚀 ${ENGINE_LABELS[insight.engine]} cited your website`,
      message: insight.type === 'citation_loss'
        ? `${ENGINE_LABELS[insight.engine]} stopped citing you for "${truncate(insight.prompt, 120)}". Evidence ${insight.evidenceId}.`
        : `${ENGINE_LABELS[insight.engine]} now cites you for "${truncate(insight.prompt, 120)}". Evidence ${insight.evidenceId}.`,
      metadata: { source: 'bix', insightId: insight.id, evidenceId: insight.evidenceId, ...insight.metadata },
    });
    return true;
  } catch (err) {
    return false;
  }
}

/**
 * Main entry: build insights from LLM tracker surface, persist and deliver with idempotency.
 */
export async function generateBixInsights(userId: string | null, url: string): Promise<BixInsightSummary> {
  const summary: BixInsightSummary = { detected: 0, delivered: 0, failed: 0, gains: 0, losses: 0 };
  const pool = getPool();

  try {
    const surface: LlmTrackerSurface = await buildLlmTrackerSurface(userId ?? 'anon', url);
    if (!surface.hasData) return summary;

    const rows = surface.rows;
    const insights = rows.filter((r) => r.movement === 'gained' || r.movement === 'lost').map((r) => buildInsight(url, r, userId ?? 'anon'));

    summary.detected = insights.length;
    summary.losses = insights.filter((x) => x.type === 'citation_loss').length;
    summary.gains = insights.filter((x) => x.type === 'citation_gain').length;

    // limit overall delivery volume
    const ordered = insights
      .sort((a, b) => (a.type !== b.type ? (a.type === 'citation_loss' ? -1 : 1) : b.severity.localeCompare(a.severity)))
      .slice(0, ALERT_LIMITS.gained + ALERT_LIMITS.lost);

    // get mention KPIs to help confidence scoring (best-effort)
    let mentionKpi: any = undefined;
    try {
      const host = (() => {
        try {
          return new URL(url).host.replace(/^www\./, '');
        } catch (_) {
          return url;
        }
      })();
      mentionKpi = await computeMentionKPIs(userId ?? 'anon', host).catch(() => undefined);
    } catch { }

    for (const insight of ordered) {
      // attach confidence and actions
      insight.confidence = computeConfidence(insight, mentionKpi, surface.meanVisibility);
      insight.actions = generateRecoveryActions(insight);

      // idempotent persistence
      const existing = await findInsightByKey(pool, insight.insightKey).catch(() => null);
      const recentlyUpserted = existing && existing.updated_at && new Date(existing.updated_at) > new Date(Date.now() - 1000 * 60 * 60 * 24);

      const upserted = await upsertInsight(pool, insight).catch((e) => {
        // persistence failure should not block the pipeline
        console.warn('[Bix] upsert failed', e instanceof Error ? e.message : e);
        return null;
      });

      if (!existing && upserted) {
        emitBackboneEvent('bix.insight.created', { source: 'bix', userId: userId ?? undefined, domain: url, insightKey: insight.insightKey });
      } else if (existing && upserted) {
        emitBackboneEvent('bix.insight.updated', { source: 'bix', userId: userId ?? undefined, domain: url, insightKey: insight.insightKey });
      }

      // delivery: only send if not recently delivered (simple rate limit)
      if (!recentlyUpserted) {
        const ok = await deliverInsight(userId, insight);
        if (ok) {
          summary.delivered++;
          emitBackboneEvent('bix.insight.actioned', { source: 'bix', userId: userId ?? undefined, domain: url, insightKey: insight.insightKey });
        } else {
          summary.failed++;
        }
      }
    }

    if (summary.detected) {
      emitBackboneEvent('bix.insights.generated', { source: 'bix', userId: userId ?? undefined, domain: url, detected: summary.detected, delivered: summary.delivered });
    }
  } catch (err) {
    emitBackboneEvent('bix.insights.error', { source: 'bix', userId: userId ?? undefined, domain: url, error: err instanceof Error ? err.message : String(err) });
  }

  return summary;
}
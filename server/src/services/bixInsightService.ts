/**
 * bixInsightService.ts
 *
 * Bix — the always-on AI Visibility Analyst. Turns Live LLM Tracker movement
 * (gained / lost citations between the last two citation tests) into customer-
 * facing notifications: "🚀 ChatGPT cited you for X" / "⚠️ Citation loss in Claude".
 *
 * Every alert carries a deterministic BRAG evidence ID so the user can trace the
 * claim back to the measurement that produced it. Runs fire-and-forget after a
 * citation test completes; never throws into the caller.
 */

import { createHash } from 'crypto';
import { buildLlmTrackerSurface } from './llmTrackerBuilder.js';
import { createUserNotification } from './notificationService.js';
import { emitBackboneEvent } from './eventBackbone.js';
import type { CitationEngine, LlmTrackerRow, LlmTrackerSurface } from '../../../shared/types.js';

const ENGINE_LABEL: Record<CitationEngine, string> = {
  chatgpt: 'ChatGPT',
  perplexity: 'Perplexity',
  claude: 'Claude',
  google_ai: 'Google AI',
};

// Cap alerts per run so Bix never floods the feed.
const MAX_GAIN_ALERTS = 5;
const MAX_LOSS_ALERTS = 5;

/** Deterministic BRAG evidence ID for a (url, prompt, engine, movement) fact. */
export function bragEvidenceId(url: string, prompt: string, engine: string, movement: string): string {
  const hash = createHash('sha1').update(`${url}|${prompt}|${engine}|${movement}`).digest('hex');
  return `BRAG-${hash.slice(0, 6).toUpperCase()}`;
}

function reach(row: LlmTrackerRow): 'High' | 'Medium' | 'Low' {
  if (row.visibility >= 70 || (row.rank != null && row.rank <= 3)) return 'High';
  if (row.visibility >= 35) return 'Medium';
  return 'Low';
}

export interface BixInsightSummary {
  gains: number;
  losses: number;
  created: number;
}

/**
 * Build the tracker surface for a user+url and emit Bix notifications for any
 * citation gained/lost vs the previous test. Returns a small summary; swallows
 * all errors so it is safe to call fire-and-forget from a worker/controller.
 */
export async function generateBixInsights(userId: string, url: string): Promise<BixInsightSummary> {
  const summary: BixInsightSummary = { gains: 0, losses: 0, created: 0 };
  try {
    const surface: LlmTrackerSurface = await buildLlmTrackerSurface(userId, url);
    if (!surface.hasData) return summary;

    const gained = surface.rows.filter((r) => r.movement === 'gained');
    const lost = surface.rows.filter((r) => r.movement === 'lost');
    summary.gains = gained.length;
    summary.losses = lost.length;

    // Risk alerts first (losses), then good news (gains). Highest reach first.
    const losses = [...lost].sort((a, b) => b.visibility - a.visibility).slice(0, MAX_LOSS_ALERTS);
    const gains = [...gained].sort((a, b) => b.visibility - a.visibility).slice(0, MAX_GAIN_ALERTS);

    for (const row of losses) {
      const evidenceId = bragEvidenceId(url, row.prompt, row.engine, 'lost');
      const topRival = row.topBrands[0];
      await createUserNotification({
        userId,
        eventType: 'citation_loss',
        title: `⚠️ Citation lost in ${ENGINE_LABEL[row.engine]}`,
        message:
          `${ENGINE_LABEL[row.engine]} stopped citing you for "${truncate(row.prompt, 80)}".` +
          (topRival ? ` ${topRival} now holds that answer slot.` : '') +
          ` Evidence ${evidenceId}.`,
        metadata: {
          source: 'bix',
          kind: 'visibility_risk',
          url,
          prompt: row.prompt,
          engine: row.engine,
          evidenceId,
          topBrands: row.topBrands,
          suggestedActions: [
            'Update the comparison/answer page for this query',
            'Add or refresh FAQ schema',
            'Expand evidence examples and entity disambiguation',
          ],
        },
      });
      summary.created += 1;
    }

    for (const row of gains) {
      const evidenceId = bragEvidenceId(url, row.prompt, row.engine, 'gained');
      await createUserNotification({
        userId,
        eventType: 'audit_completed', // maps to scan_results category
        title: `🚀 ${ENGINE_LABEL[row.engine]} cited your website`,
        message:
          `${ENGINE_LABEL[row.engine]} now cites you for "${truncate(row.prompt, 80)}".` +
          ` Estimated reach: ${reach(row)}. Evidence ${evidenceId}.`,
        metadata: {
          source: 'bix',
          kind: 'citation_win',
          url,
          prompt: row.prompt,
          engine: row.engine,
          evidenceId,
          rank: row.rank,
          reach: reach(row),
        },
      });
      summary.created += 1;
    }

    if (summary.created > 0) {
      emitBackboneEvent('bix.scan.enqueued', {
        source: 'citation',
        userId,
        domain: url,
        gains: summary.gains,
        losses: summary.losses,
        alerts: summary.created,
      });
    }

    return summary;
  } catch (err) {
    emitBackboneEvent('bix.error', {
      source: 'citation',
      userId,
      domain: url,
      error: (err as Error)?.message || 'bix insight failure',
    });
    return summary;
  }
}

function truncate(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

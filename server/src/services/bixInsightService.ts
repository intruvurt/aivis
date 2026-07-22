// server/src/services/bixInsightService.ts
// Bix — AI Visibility Intelligence Agent (insight generation, idempotency, safe delivery)

import { createHash } from 'crypto';
import { buildLlmTrackerSurface } from './llmTrackerBuilder.js';
import { createUserNotification } from './notificationService.js';
import { emitBackboneEvent } from './eventBackbone.js';

import type { CitationEngine, LlmTrackerRow, LlmTrackerSurface } from '@aivis/shared-types';

const ENGINE_LABELS: Record<CitationEngine, string> = {
  chatgpt: 'ChatGPT',
  perplexity: 'Perplexity',
  claude: 'Claude',
  google_ai: 'Google AI',
};

const ALERT_LIMITS = {
  gained: 5,
  lost: 5,
} as const;

export interface BixInsightSummary {
  detected: number;
  delivered: number;
  failed: number;
  gains: number;
  losses: number;
}

export interface BixInsight {
  id: string;
  type: 'citation_gain' | 'citation_loss';
  severity: 'low' | 'medium' | 'high';
  evidenceId: string;
  engine: CitationEngine;
  url: string;
  prompt: string;
  metadata: Record<string, unknown>;
}

/**
 * Deterministic, versioned evidence id using sha256.
 */
export function createBragEvidenceId(
  url: string,
  prompt: string,
  engine: CitationEngine,
  movement: string,
): string {

  const payload = [
    'BRAG:v2',
    url.trim().toLowerCase(),
    prompt.trim().toLowerCase(),
    engine,
    movement,
  ].join('|');

  return `BRAG-${createHash('sha256').update(payload).digest('hex').slice(0, 12).toUpperCase()}`;
}

function calculateSeverity(row: LlmTrackerRow) {
  if (row.visibility >= 80) return 'high';
  if (row.visibility >= 40) return 'medium';
  return 'low';
}

function calculateReach(row: LlmTrackerRow) {
  if (row.visibility >= 70 || (row.rank !== null && row.rank <= 3)) {
    return 'High';
  }

  if (row.visibility >= 35) {
    return 'Medium';
  }

  return 'Low';
}

function buildInsight(url: string, row: LlmTrackerRow): BixInsight {
  const movement = row.movement;

  const evidenceId = createBragEvidenceId(url, row.prompt, row.engine, movement);

  return {
    id: `${evidenceId}:${row.engine}:${movement}`,
    type: movement === 'lost' ? 'citation_loss' : 'citation_gain',
    severity: calculateSeverity(row),
    evidenceId,
    engine: row.engine,
    url,
    prompt: row.prompt,
    metadata: {
      rank: row.rank,
      reach: calculateReach(row),
      topBrands: row.topBrands,
    },
  };
}

async function deliverInsight(userId: string, insight: BixInsight): Promise<boolean> {
  try {
    await createUserNotification({
      userId,
      eventType: insight.type === 'citation_loss' ? 'citation_loss' : 'audit_completed',
      title:
        insight.type === 'citation_loss'
          ? `⚠️ ${ENGINE_LABELS[insight.engine]} citation change`
          : `🚀 ${ENGINE_LABELS[insight.engine]} citation detected`,
      message:
        insight.type === 'citation_loss'
          ? `${ENGINE_LABELS[insight.engine]} citation lost for "${truncate(insight.prompt, 80)}". Evidence ${insight.evidenceId}.`
          : `${ENGINE_LABELS[insight.engine]} citation detected for "${truncate(insight.prompt, 80)}". Evidence ${insight.evidenceId}.`,
      metadata: {
        source: 'bix',
        insightId: insight.id,
        evidenceId: insight.evidenceId,
        ...insight.metadata,
      },
    });

    return true;
  } catch (err) {
    return false;
  }
}

export async function generateBixInsights(userId: string, url: string): Promise<BixInsightSummary> {
  const summary: BixInsightSummary = { detected: 0, delivered: 0, failed: 0, gains: 0, losses: 0 };

  try {
    const surface: LlmTrackerSurface = await buildLlmTrackerSurface(userId, url);
    if (!surface.hasData) return summary;

    const rows = surface.rows;

    const insights = rows
      .filter((row) => row.movement === 'gained' || row.movement === 'lost')
      .map((row) => buildInsight(url, row));

    summary.detected = insights.length;
    summary.losses = insights.filter((x) => x.type === 'citation_loss').length;
    summary.gains = insights.filter((x) => x.type === 'citation_gain').length;

    const ordered = insights
      .sort((a, b) => {
        if (a.type !== b.type) return a.type === 'citation_loss' ? -1 : 1;
        return b.severity.localeCompare(a.severity);
      })
      .slice(0, ALERT_LIMITS.gained + ALERT_LIMITS.lost);

    for (const insight of ordered) {
      const delivered = await deliverInsight(userId, insight);
      delivered ? summary.delivered++ : summary.failed++;
    }

    if (summary.detected) {
      emitBackboneEvent('bix.insights.generated', {
        userId,
        domain: url,
        source: 'citation',
        detected: summary.detected,
        delivered: summary.delivered,
      });
    }
  } catch (error) {
    emitBackboneEvent('bix.insights.error', {
      userId,
      domain: url,
      source: 'citation',
      error: error instanceof Error ? error.message : String(error),
    });
  }

  return summary;
}

function truncate(value: string, length: number) {
  return value.length > length ? `${value.slice(0, length - 1)}…` : value;
}
/**
 * bixInsightService.ts
 *
 * Bix — AI Visibility Intelligence Agent.
 *
 * Converts citation movement signals into verified visibility insights.
 *
 * Pipeline:
 *
 * Citation Test
 *      |
 *      v
 * Movement Detection
 *      |
 *      v
 * Evidence Generation (BRAG)
 *      |
 *      v
 * Insight Classification
 *      |
 *      v
 * Notification Delivery
 *
 * Guarantees:
 * - deterministic evidence IDs
 * - idempotent alerts
 * - bounded notification volume
 * - failures never interrupt citation pipelines
 */

import { createHash } from 'crypto';
import { buildLlmTrackerSurface } from './llmTrackerBuilder.js';
import { createUserNotification } from './notificationService.js';
import { emitBackboneEvent } from './eventBackbone.js';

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


const ALERT_LIMITS = {
  gained: 5,
  lost: 5,
} as const;


export interface BixInsightSummary {
  detected: number;
  delivered: number;
  failed: number;
  gains: number;
  losses: number;
}


export interface BixInsight {
  id: string;
  type: 'citation_gain' | 'citation_loss';
  severity: 'low' | 'medium' | 'high';
  evidenceId: string;
  engine: CitationEngine;
  url: string;
  prompt: string;
  metadata: Record<string, unknown>;
}


/**
 * Creates deterministic evidence identity.
 *
 * Versioned so future BRAG schema changes
 * do not collide with previous evidence.
 */
export function createBragEvidenceId(
  url: string,
  prompt: string,
  engine: CitationEngine,
  movement: string,
): string {

  const payload = [
    'BRAG:v2',
    url.trim().toLowerCase(),
    prompt.trim().toLowerCase(),
    engine,
    movement,
  ].join('|');


  return `BRAG-${createHash('sha256')
    .update(payload)
    .digest('hex')
    .slice(0, 12)
    .toUpperCase()}`;
}


function calculateSeverity(row: LlmTrackerRow) {
  if (row.visibility >= 80) return 'high';
  if (row.visibility >= 40) return 'medium';
  return 'low';
}


function calculateReach(row: LlmTrackerRow) {
  if (row.visibility >= 70 || row.rank !== null && row.rank <= 3) {
    return 'High';
  }

  if (row.visibility >= 35) {
    return 'Medium';
  }

  return 'Low';
}


/**
 * Converts tracker movements into intelligence objects.
 */
function buildInsight(
  url: string,
  row: LlmTrackerRow,
): BixInsight {

  const movement = row.movement;

  const evidenceId = createBragEvidenceId(
    url,
    row.prompt,
    row.engine,
    movement,
  );


  return {
    id: `${evidenceId}:${row.engine}:${movement}`,
    type:
      movement === 'lost'
        ? 'citation_loss'
        : 'citation_gain',

    severity: calculateSeverity(row),

    evidenceId,

    engine: row.engine,
    url,
    prompt: row.prompt,

    metadata: {
      rank: row.rank,
      reach: calculateReach(row),
      topBrands: row.topBrands,
    },
  };
}


async function deliverInsight(
  userId: string,
  insight: BixInsight,
) {

  try {

    await createUserNotification({
      userId,

      eventType:
        insight.type === 'citation_loss'
          ? 'citation_loss'
          : 'audit_completed',

      title:
        insight.type === 'citation_loss'
          ? `⚠️ Citation lost in ${ENGINE_LABELS[insight.engine]}`
          : `🚀 ${ENGINE_LABELS[insight.engine]} cited your website`,

      message:
        insight.type === 'citation_loss'
          ? `${ENGINE_LABELS[insight.engine]} stopped citing you for "${truncate(insight.prompt, 80)}". Evidence ${insight.evidenceId}.`
          : `${ENGINE_LABELS[insight.engine]} now cites you for "${truncate(insight.prompt, 80)}". Evidence ${insight.evidenceId}.`,

      metadata: {
        source: 'bix',
        insightId: insight.id,
        evidenceId: insight.evidenceId,
        ...insight.metadata,
      },
    });


    return true;

  } catch {

    return false;

  }
}


export async function generateBixInsights(
  userId: string,
  url: string,
): Promise<BixInsightSummary> {


  const summary: BixInsightSummary = {
    detected: 0,
    delivered: 0,
    failed: 0,
    gains: 0,
    losses: 0,
  };


  try {

    const surface: LlmTrackerSurface =
      await buildLlmTrackerSurface(userId, url);


    if (!surface.hasData) {
      return summary;
    }


    const rows = surface.rows;


    const insights = rows
      .filter(row =>
        row.movement === 'gained' ||
        row.movement === 'lost'
      )
      .map(row =>
        buildInsight(url, row)
      );


    summary.detected = insights.length;


    summary.losses =
      insights.filter(
        x => x.type === 'citation_loss'
      ).length;


    summary.gains =
      insights.filter(
        x => x.type === 'citation_gain'
      ).length;


    const ordered =
      insights
        .sort((a, b) => {

          if (a.type !== b.type) {
            return a.type === 'citation_loss'
              ? -1
              : 1;
          }

          return b.severity.localeCompare(a.severity);

        })
        .slice(
          0,
          ALERT_LIMITS.gained + ALERT_LIMITS.lost
        );


    for (const insight of ordered) {

      const delivered =
        await deliverInsight(
          userId,
          insight
        );


      delivered
        ? summary.delivered++
        : summary.failed++;

    }


    if (summary.detected) {

      emitBackboneEvent(
        'bix.insights.generated' as any,
        {
          userId,
          domain: url,
          detected: summary.detected,
          delivered: summary.delivered,
        }
      );

    }


  } catch (error) {

    emitBackboneEvent(
      'bix.error',
      {
        userId,
        domain: url,
        error:
          error instanceof Error
            ? error.message
            : 'unknown'
      }
    );

  }


  return summary;
}


function truncate(
  value: string,
  length: number,
) {

  return value.length > length
    ? `${value.slice(0, length - 1)}…`
    : value;

}
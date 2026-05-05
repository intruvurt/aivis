import { Router, type Request, type Response } from 'express';
import { authRequired } from '../middleware/authRequired.js';
import { getPool } from '../services/postgresql.js';

const router = Router();

router.use(authRequired);

type IntentType = 'definition' | 'how-to' | 'comparison' | 'problem';
type CitationType = 'direct' | 'partial' | 'none';
type PositionType = 'top' | 'mid' | 'bottom' | 'none';

const INTENT_TYPES = new Set<IntentType>(['definition', 'how-to', 'comparison', 'problem']);
const CITATION_TYPES = new Set<CitationType>(['direct', 'partial', 'none']);
const POSITION_TYPES = new Set<PositionType>(['top', 'mid', 'bottom', 'none']);

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function computePhrasingMatchScore(expectedPhrase: string, snippet: string): number {
  const expected = normalizeText(expectedPhrase);
  const observed = normalizeText(snippet);

  if (!expected || !observed) return 0;
  if (expected === observed) return 5;
  if (observed.includes(expected) || expected.includes(observed)) return 4;

  const expectedTokens = expected.split(' ').filter(Boolean);
  const observedTokens = observed.split(' ').filter(Boolean);
  const expectedSet = new Set(expectedTokens);
  const observedSet = new Set(observedTokens);

  let intersection = 0;
  for (const token of expectedSet) {
    if (observedSet.has(token)) intersection += 1;
  }

  const overlap = intersection / Math.max(expectedSet.size, 1);
  if (overlap >= 0.75) return 4;
  if (overlap >= 0.5) return 3;
  if (overlap >= 0.3) return 2;
  if (overlap >= 0.15) return 1;
  return 0;
}

function deriveActionTrigger(score: number): string {
  if (score <= 2) {
    return 'Simplify sentence, remove extra words, and make it more definitional.';
  }
  if (score === 3) {
    return 'Repeat the exact wording across Reddit, LinkedIn, and Medium.';
  }
  return 'Lock phrase as-is and propagate it consistently across all channels.';
}

function toBoolean(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') return ['1', 'true', 'yes', 'y'].includes(value.toLowerCase());
  if (typeof value === 'number') return value === 1;
  return false;
}

function sanitizeSources(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((item) => String(item || '').trim())
      .filter(Boolean)
      .slice(0, 20);
  }
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 20);
  }
  return [];
}

function sanitizeDateOnly(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  return trimmed;
}

function sanitizeIntentType(value: unknown): IntentType | null {
  const normalized = String(value || '').trim().toLowerCase() as IntentType;
  if (!INTENT_TYPES.has(normalized)) return null;
  return normalized;
}

function sanitizeCitationType(value: unknown): CitationType | null {
  const normalized = String(value || '').trim().toLowerCase() as CitationType;
  if (!CITATION_TYPES.has(normalized)) return null;
  return normalized;
}

function sanitizePositionType(value: unknown): PositionType | null {
  const normalized = String(value || '').trim().toLowerCase() as PositionType;
  if (!POSITION_TYPES.has(normalized)) return null;
  return normalized;
}

function requiredString(value: unknown, field: string): string {
  const parsed = String(value || '').trim();
  if (!parsed) {
    throw new Error(`${field} is required`);
  }
  return parsed;
}

function escapeCsv(value: unknown): string {
  const text = String(value ?? '');
  return `"${text.replace(/"/g, '""')}"`;
}

function buildMatrixFilters(req: Request, userId: string): {
  clauses: string[];
  values: unknown[];
} {
  const platform = String(req.query.platform || '').trim();
  const intentType = String(req.query.intentType || '').trim().toLowerCase();
  const from = String(req.query.from || '').trim();
  const to = String(req.query.to || '').trim();
  const targetPageUrl = String(req.query.targetPageUrl || '').trim();

  const values: unknown[] = [userId];
  const clauses = ['user_id = $1'];

  if (platform) {
    values.push(platform);
    clauses.push(`platform = $${values.length}`);
  }

  if (intentType && INTENT_TYPES.has(intentType as IntentType)) {
    values.push(intentType);
    clauses.push(`intent_type = $${values.length}`);
  }

  if (targetPageUrl) {
    values.push(targetPageUrl);
    clauses.push(`target_page_url = $${values.length}`);
  }

  if (from) {
    values.push(from);
    clauses.push(`tested_at >= $${values.length}::timestamptz`);
  }

  if (to) {
    values.push(to);
    clauses.push(`tested_at <= $${values.length}::timestamptz`);
  }

  return { clauses, values };
}

router.post('/matrix/log', async (req: Request, res: Response) => {
  const userId = (req as any).user?.id as string | undefined;
  if (!userId) {
    return res.status(401).json({ error: 'Unauthorized', code: 'UNAUTHORIZED' });
  }

  try {
    const platform = requiredString(req.body.platform, 'platform');
    const prompt = requiredString(req.body.prompt, 'prompt');
    const targetPageUrl = requiredString(req.body.targetPageUrl, 'targetPageUrl');
    const expectedPhrase = requiredString(req.body.expectedPhrase, 'expectedPhrase');

    const intentType = sanitizeIntentType(req.body.intentType);
    if (!intentType) {
      return res.status(400).json({
        error: 'intentType must be one of: definition, how-to, comparison, problem',
        code: 'INVALID_INTENT_TYPE',
      });
    }

    const citationType = sanitizeCitationType(req.body.citationType);
    if (!citationType) {
      return res.status(400).json({
        error: 'citationType must be one of: direct, partial, none',
        code: 'INVALID_CITATION_TYPE',
      });
    }

    const positionInAnswer = sanitizePositionType(req.body.positionInAnswer);
    if (!positionInAnswer) {
      return res.status(400).json({
        error: 'positionInAnswer must be one of: top, mid, bottom, none',
        code: 'INVALID_POSITION',
      });
    }

    const exactOutputSnippet = String(req.body.exactOutputSnippet || '').trim();
    const brandMentioned = toBoolean(req.body.brandMentioned);
    const conceptUsed = toBoolean(req.body.conceptUsed);
    const competingSources = sanitizeSources(req.body.competingSources);
    const notes = String(req.body.notes || '').trim() || null;
    const actionTaken = String(req.body.actionTaken || '').trim() || null;
    const nextTestDate = sanitizeDateOnly(req.body.nextTestDate);

    let score = Number(req.body.phrasingMatchScore);
    if (!Number.isFinite(score)) {
      score = computePhrasingMatchScore(expectedPhrase, exactOutputSnippet);
    }
    score = Math.max(0, Math.min(5, Math.round(score)));

    const testedAtRaw = String(req.body.date || '').trim();
    const testedAt = testedAtRaw ? new Date(testedAtRaw) : new Date();
    if (Number.isNaN(testedAt.getTime())) {
      return res.status(400).json({
        error: 'date must be a valid date or ISO timestamp',
        code: 'INVALID_DATE',
      });
    }

    const pool = getPool();
    const insert = await pool.query(
      `INSERT INTO prompt_citation_monitor_runs (
        user_id,
        tested_at,
        platform,
        prompt,
        intent_type,
        target_page_url,
        expected_phrase,
        brand_mentioned,
        concept_used,
        exact_output_snippet,
        phrasing_match_score,
        citation_type,
        position_in_answer,
        competing_sources_mentioned,
        notes,
        action_taken,
        next_test_date
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17
      )
      RETURNING *`,
      [
        userId,
        testedAt.toISOString(),
        platform,
        prompt,
        intentType,
        targetPageUrl,
        expectedPhrase,
        brandMentioned,
        conceptUsed,
        exactOutputSnippet || null,
        score,
        citationType,
        positionInAnswer,
        competingSources,
        notes,
        actionTaken,
        nextTestDate,
      ],
    );

    await pool.query(
      `INSERT INTO prompt_phrase_stability (
        user_id,
        phrase,
        first_seen_at,
        last_seen_at,
        platforms_seen_on,
        frequency_count,
        variation_count,
        stability_score,
        best_match_score
      ) VALUES (
        $1,
        $2,
        NOW(),
        NOW(),
        ARRAY[$3]::TEXT[],
        1,
        $4,
        $5,
        $6
      )
      ON CONFLICT (user_id, phrase)
      DO UPDATE SET
        last_seen_at = NOW(),
        frequency_count = prompt_phrase_stability.frequency_count + 1,
        variation_count = prompt_phrase_stability.variation_count + EXCLUDED.variation_count,
        best_match_score = GREATEST(prompt_phrase_stability.best_match_score, EXCLUDED.best_match_score),
        stability_score = (
          (
            COALESCE(prompt_phrase_stability.stability_score, 0) * prompt_phrase_stability.frequency_count
          ) + EXCLUDED.stability_score
        ) / (prompt_phrase_stability.frequency_count + 1),
        platforms_seen_on = (
          SELECT ARRAY(
            SELECT DISTINCT p
            FROM unnest(COALESCE(prompt_phrase_stability.platforms_seen_on, ARRAY[]::TEXT[]) || EXCLUDED.platforms_seen_on) AS p
            WHERE p IS NOT NULL AND btrim(p) <> ''
          )
        )`,
      [
        userId,
        expectedPhrase,
        platform,
        score < 5 ? 1 : 0,
        score / 5,
        score,
      ],
    );

    return res.status(201).json({
      success: true,
      row: insert.rows[0],
      derived: {
        phrasingMatchScore: score,
        actionTrigger: deriveActionTrigger(score),
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to log matrix row';
    return res.status(400).json({ error: message, code: 'MATRIX_LOG_FAILED' });
  }
});

router.get('/matrix', async (req: Request, res: Response) => {
  const userId = (req as any).user?.id as string | undefined;
  if (!userId) {
    return res.status(401).json({ error: 'Unauthorized', code: 'UNAUTHORIZED' });
  }

  try {
    const limitParam = Number(req.query.limit);
    const limit = Number.isFinite(limitParam)
      ? Math.max(1, Math.min(500, Math.floor(limitParam)))
      : 100;

    const { clauses, values } = buildMatrixFilters(req, userId);

    values.push(limit);

    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT
        id,
        tested_at,
        platform,
        prompt,
        intent_type,
        target_page_url,
        expected_phrase,
        brand_mentioned,
        concept_used,
        exact_output_snippet,
        phrasing_match_score,
        citation_type,
        position_in_answer,
        competing_sources_mentioned,
        notes,
        action_taken,
        next_test_date,
        created_at,
        updated_at
      FROM prompt_citation_monitor_runs
      WHERE ${clauses.join(' AND ')}
      ORDER BY tested_at DESC
      LIMIT $${values.length}`,
      values,
    );

    return res.json({
      success: true,
      count: rows.length,
      rows,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to load matrix rows';
    return res.status(500).json({ error: message, code: 'MATRIX_LIST_FAILED' });
  }
});

router.get('/matrix/trends', async (req: Request, res: Response) => {
  const userId = (req as any).user?.id as string | undefined;
  if (!userId) {
    return res.status(401).json({ error: 'Unauthorized', code: 'UNAUTHORIZED' });
  }

  const daysParam = Number(req.query.days);
  const days = Number.isFinite(daysParam) ? Math.max(7, Math.min(180, Math.floor(daysParam))) : 30;
  const targetPageUrl = String(req.query.targetPageUrl || '').trim();

  try {
    const pool = getPool();

    const targetClause = targetPageUrl ? 'AND target_page_url = $3' : '';
    const timelineParams: unknown[] = targetPageUrl ? [userId, days, targetPageUrl] : [userId, days];
    const phraseParams: unknown[] = targetPageUrl ? [userId, days, targetPageUrl] : [userId, days];
    const retestParams: unknown[] = targetPageUrl ? [userId, targetPageUrl] : [userId];
    const retestTargetClause = targetPageUrl ? 'AND target_page_url = $2' : '';

    const [timeline, topPhrases, dueRetests] = await Promise.all([
      pool.query(
        `SELECT
          date_trunc('day', tested_at)::date AS day,
          ROUND(AVG(phrasing_match_score)::numeric, 2) AS avg_match_score,
          COUNT(*)::int AS run_count,
          SUM(CASE WHEN brand_mentioned THEN 1 ELSE 0 END)::int AS brand_mentions,
          SUM(CASE WHEN concept_used THEN 1 ELSE 0 END)::int AS concept_mentions
        FROM prompt_citation_monitor_runs
        WHERE user_id = $1
          AND tested_at >= NOW() - ($2::int || ' days')::interval
          ${targetClause}
        GROUP BY 1
        ORDER BY 1 ASC`,
        timelineParams,
      ),
      pool.query(
        `SELECT
          expected_phrase,
          COUNT(*)::int AS frequency,
          ROUND(AVG(phrasing_match_score)::numeric, 2) AS avg_match_score,
          MAX(tested_at) AS last_seen_at
        FROM prompt_citation_monitor_runs
        WHERE user_id = $1
          AND tested_at >= NOW() - ($2::int || ' days')::interval
          ${targetClause}
        GROUP BY expected_phrase
        ORDER BY avg_match_score DESC, frequency DESC
        LIMIT 25`,
        phraseParams,
      ),
      pool.query(
        `SELECT
          id,
          tested_at,
          platform,
          prompt,
          expected_phrase,
          phrasing_match_score,
          next_test_date,
          action_taken
        FROM prompt_citation_monitor_runs
        WHERE user_id = $1
          ${retestTargetClause}
          AND next_test_date IS NOT NULL
          AND next_test_date <= CURRENT_DATE
        ORDER BY next_test_date ASC, tested_at DESC
        LIMIT 50`,
        retestParams,
      ),
    ]);

    return res.json({
      success: true,
      windowDays: days,
      movementTimeline: timeline.rows,
      phraseAdoption: topPhrases.rows,
      retestQueue: dueRetests.rows,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to compute trends';
    return res.status(500).json({ error: message, code: 'MATRIX_TRENDS_FAILED' });
  }
});

router.get('/matrix/export.csv', async (req: Request, res: Response) => {
  const userId = (req as any).user?.id as string | undefined;
  if (!userId) {
    return res.status(401).json({ error: 'Unauthorized', code: 'UNAUTHORIZED' });
  }

  try {
    const limitParam = Number(req.query.limit);
    const limit = Number.isFinite(limitParam)
      ? Math.max(1, Math.min(10_000, Math.floor(limitParam)))
      : 2_000;

    const { clauses, values } = buildMatrixFilters(req, userId);
    values.push(limit);

    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT
        tested_at,
        platform,
        prompt,
        intent_type,
        target_page_url,
        expected_phrase,
        brand_mentioned,
        concept_used,
        exact_output_snippet,
        phrasing_match_score,
        citation_type,
        position_in_answer,
        competing_sources_mentioned,
        notes,
        action_taken,
        next_test_date
      FROM prompt_citation_monitor_runs
      WHERE ${clauses.join(' AND ')}
      ORDER BY tested_at DESC
      LIMIT $${values.length}`,
      values,
    );

    const header = [
      'date',
      'platform',
      'prompt',
      'intent_type',
      'target_page_url',
      'expected_phrase',
      'brand_mentioned',
      'concept_used',
      'exact_output_snippet',
      'phrasing_match_score',
      'citation_type',
      'position_in_answer',
      'competing_sources_mentioned',
      'notes',
      'action_taken',
      'next_test_date',
    ]
      .map(escapeCsv)
      .join(',');

    const lines = rows.map((row) =>
      [
        row.tested_at,
        row.platform,
        row.prompt,
        row.intent_type,
        row.target_page_url,
        row.expected_phrase,
        row.brand_mentioned,
        row.concept_used,
        row.exact_output_snippet,
        row.phrasing_match_score,
        row.citation_type,
        row.position_in_answer,
        Array.isArray(row.competing_sources_mentioned)
          ? row.competing_sources_mentioned.join(' | ')
          : '',
        row.notes,
        row.action_taken,
        row.next_test_date,
      ]
        .map(escapeCsv)
        .join(','),
    );

    const csv = [header, ...lines].join('\n');
    const datePart = new Date().toISOString().slice(0, 10);

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="prompt-citation-matrix-${datePart}.csv"`,
    );

    return res.status(200).send(csv);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to export matrix CSV';
    return res.status(500).json({ error: message, code: 'MATRIX_EXPORT_FAILED' });
  }
});

router.get('/phrases', async (req: Request, res: Response) => {
  const userId = (req as any).user?.id as string | undefined;
  if (!userId) {
    return res.status(401).json({ error: 'Unauthorized', code: 'UNAUTHORIZED' });
  }

  const limitParam = Number(req.query.limit);
  const limit = Number.isFinite(limitParam)
    ? Math.max(1, Math.min(200, Math.floor(limitParam)))
    : 100;

  try {
    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT
        phrase,
        first_seen_at,
        last_seen_at,
        platforms_seen_on,
        frequency_count,
        variation_count,
        ROUND(stability_score::numeric, 4) AS stability_score,
        best_match_score
      FROM prompt_phrase_stability
      WHERE user_id = $1
      ORDER BY stability_score DESC, frequency_count DESC, last_seen_at DESC
      LIMIT $2`,
      [userId, limit],
    );

    return res.json({ success: true, count: rows.length, rows });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to load phrase table';
    return res.status(500).json({ error: message, code: 'PHRASE_TABLE_FAILED' });
  }
});

export default router;

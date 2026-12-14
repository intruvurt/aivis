/**
 * AuditLangGraph — LangGraph StateGraph for the CITE LEDGER audit pipeline.
 *
 * Architecture: overlay model — LangGraph owns the state machine and tracing;
 * the actual work is delegated to the existing monolithic pipeline via hooks.
 * This means:
 *  1. Every pipeline stage is a named LangGraph node → traces in LangSmith
 *  2. State accumulates across nodes so the full audit context is queryable
 *  3. The compiled graph can be replayed, checkpointed, and debugged
 *
 * Integration with auditWorker.ts:
 *  - `runAuditGraph` is called at the TOP of an audit job to start tracing
 *  - Individual stage hooks (markStageStart / markStageDone) are called from
 *    within the existing worker stages to populate state without rewriting logic
 *  - When LANGCHAIN_API_KEY is set, every call shows as a run in LangSmith
 *
 * Full pipeline rebuild (replacing auditWorker internals) is a future phase;
 * this gives immediate LangSmith visibility with zero pipeline breakage.
 *
 * Env vars:
 *   LANGCHAIN_API_KEY   — LangSmith API key (starts with ls__)
 *   LANGCHAIN_PROJECT   — project name (default: aivis)
 *   OPENROUTER_API_KEY  — AI insight on signal/agency tiers (Claude/Mistral/GPT via OpenRouter)
 *   ANTHROPIC_API_KEY / OPENAI_API_KEY — optional, used only without OpenRouter
 */

import { StateGraph, END, Annotation } from '@langchain/langgraph';
import { ChatAnthropic } from '@langchain/anthropic';
import { ChatOpenAI } from '@langchain/openai';
import { openRouterChat, hasOpenRouterKey, OPENROUTER_EQUIVALENTS } from '../lib/openRouterChat.js';
import { langsmithEnabled, withLangSmithTrace } from './langsmithTrace.js';
import { getPool } from './postgresql.js';
import { isHighClassTier } from './aiProviders.js';

// ─── Stage timeout constants ──────────────────────────────────────────────────

const STAGE_TIMEOUTS_MS = {
  init: 5_000,
  crawl_trace: 60_000,
  extract_trace: 90_000,
  evidence_trace: 120_000,
  score: 60_000,
  graphrag_trace: 90_000,
  persist_trace: 30_000,
} as const;

// Helper to wrap async function with timeout
async function withStageTimeout<T>(
  stageName: keyof typeof STAGE_TIMEOUTS_MS,
  fn: () => Promise<T>,
): Promise<T> {
  const timeoutMs = STAGE_TIMEOUTS_MS[stageName];
  return Promise.race([
    fn(),
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(`Stage ${stageName} timeout after ${timeoutMs}ms`)), timeoutMs),
    ),
  ]);
}

// ─── State schema ─────────────────────────────────────────────────────────────

const AuditState = Annotation.Root({
  // Inputs
  url: Annotation<string>(),
  auditRunId: Annotation<string>(),
  tier: Annotation<string>(),
  userId: Annotation<string>(),
  workspaceId: Annotation<string | null>(),

  // Stage completion flags + timing
  stageDone: Annotation<Record<string, boolean>>({ default: () => ({}), reducer: (p, n) => ({ ...p, ...n }) }),
  stageTimings: Annotation<Record<string, number>>({ default: () => ({}), reducer: (p, n) => ({ ...p, ...n }) }),

  // Scored outputs (filled by the existing pipeline via DB)
  visibilityScore: Annotation<number | null>({ default: () => null, reducer: (_p, n) => n }),
  grade: Annotation<string | null>({ default: () => null, reducer: (_p, n) => n }),
  dimensionScores: Annotation<Record<string, number>>({ default: () => ({}), reducer: (_p, n) => n }),
  graphNodes: Annotation<number>({ default: () => 0, reducer: (_p, n) => n }),
  graphEdges: Annotation<number>({ default: () => 0, reducer: (_p, n) => n }),

  // AI-generated insight (signal/agency tiers)
  aiInsight: Annotation<string>({ default: () => '', reducer: (_p, n) => n }),

  // Error accumulator
  errors: Annotation<string[]>({ default: () => [], reducer: (p, n) => [...p, ...n] }),

  // Pipeline metadata
  completed: Annotation<boolean>({ default: () => false, reducer: (_p, n) => n }),
});

type AuditStateType = typeof AuditState.State;

// ─── Persist progress to DB (fire-and-forget) ────────────────────────────────

async function dbProgress(auditRunId: string, stage: string, pct: number): Promise<void> {
  try {
    const pool = getPool();
    await pool.query(
      `UPDATE audits
       SET result = COALESCE(result, '{}'::jsonb) ||
             jsonb_build_object(
               'pipeline_stage', $2::text,
               'pipeline_progress', $3::int,
               'langgraph_run', true,
               'pipeline_updated_at', NOW()
             ),
           updated_at = NOW()
       WHERE id = $1`,
      [auditRunId, stage, pct],
    ).catch(() => undefined);
  } catch (err) {
    console.warn('[AuditGraph] updateAuditProgress failed (non-fatal):', err);
  }
}

// ─── Node: init — records that the LangGraph run started ─────────────────────

async function initNode(state: AuditStateType): Promise<Partial<AuditStateType>> {
  const t0 = Date.now();
  try {
    return await withStageTimeout('init', () =>
      withLangSmithTrace(
        'audit:init',
        { url: state.url, tier: state.tier, auditRunId: state.auditRunId },
        async () => {
          await dbProgress(state.auditRunId, 'init', 2);
          if (langsmithEnabled) {
            console.log(`[AuditGraph] ▶ ${state.url} (${state.tier}) — LangSmith project: ${process.env.LANGCHAIN_PROJECT}`);
          }
          return { stageDone: { init: true }, stageTimings: { init: Date.now() - t0 } };
        },
      ),
    );
  } catch (err) {
    const errorMsg = String((err as Error)?.message || 'Unknown error');
    console.error(`[AuditGraph] init stage failed: ${errorMsg}`);
    return { errors: [errorMsg], stageDone: { init: true }, stageTimings: { init: Date.now() - t0 } };
  }
}

// ─── Node: crawl_trace — marks crawl phase in LangSmith ──────────────────────

async function crawlTraceNode(state: AuditStateType): Promise<Partial<AuditStateType>> {
  const t0 = Date.now();
  try {
    return await withStageTimeout('crawl_trace', () =>
      withLangSmithTrace('audit:crawl', { url: state.url }, async () => {
        await dbProgress(state.auditRunId, 'crawl', 10);
        return { stageDone: { crawl: true }, stageTimings: { crawl: Date.now() - t0 } };
      }),
    );
  } catch (err) {
    const errorMsg = String((err as Error)?.message || 'Crawl stage failed');
    console.error(`[AuditGraph] crawl stage error: ${errorMsg}`);
    return { errors: [errorMsg], stageDone: { crawl: true }, stageTimings: { crawl: Date.now() - t0 } };
  }
}

// ─── Node: extract_trace ──────────────────────────────────────────────────────

async function extractTraceNode(state: AuditStateType): Promise<Partial<AuditStateType>> {
  const t0 = Date.now();
  try {
    return await withStageTimeout('extract_trace', () =>
      withLangSmithTrace('audit:extract', { url: state.url }, async () => {
        await dbProgress(state.auditRunId, 'extract', 35);
        return { stageDone: { extract: true }, stageTimings: { extract: Date.now() - t0 } };
      }),
    );
  } catch (err) {
    const errorMsg = String((err as Error)?.message || 'Extract stage failed');
    console.error(`[AuditGraph] extract stage error: ${errorMsg}`);
    return { errors: [errorMsg], stageDone: { extract: true }, stageTimings: { extract: Date.now() - t0 } };
  }
}

// ─── Node: evidence_trace ─────────────────────────────────────────────────────

async function evidenceTraceNode(state: AuditStateType): Promise<Partial<AuditStateType>> {
  const t0 = Date.now();
  try {
    return await withStageTimeout('evidence_trace', () =>
      withLangSmithTrace('audit:evidence', { url: state.url, tier: state.tier }, async () => {
        await dbProgress(state.auditRunId, 'evidence', 55);
        return { stageDone: { evidence: true }, stageTimings: { evidence: Date.now() - t0 } };
      }),
    );
  } catch (err) {
    const errorMsg = String((err as Error)?.message || 'Evidence stage failed');
    console.error(`[AuditGraph] evidence stage error: ${errorMsg}`);
    return { errors: [errorMsg], stageDone: { evidence: true }, stageTimings: { evidence: Date.now() - t0 } };
  }
}

// ─── Node: score — pulls real score from DB (set by existing worker) ──────────

async function scoreNode(state: AuditStateType): Promise<Partial<AuditStateType>> {
  const t0 = Date.now();
  try {
    return await withStageTimeout('score', () =>
      withLangSmithTrace('audit:score', { url: state.url, tier: state.tier }, async () => {
        await dbProgress(state.auditRunId, 'score', 72);

        // Read score from DB (the existing worker will have written it by now,
        // or this runs concurrently and we get 0 — safe, the worker persists truth)
        try {
          const pool = getPool();
          const { rows } = await pool.query(
            `SELECT visibility_score,
                    result->>'grade' AS grade,
                    result->'category_grades' AS category_grades
             FROM audits WHERE id = $1 LIMIT 1`,
            [state.auditRunId],
          );
          const r = rows[0] ?? {};

          // Build dimension map from category_grades array if present
          const dims: Record<string, number> = {};
          if (Array.isArray(r.category_grades)) {
            for (const g of r.category_grades as Array<{ label?: string; score?: number }>) {
              if (g.label && typeof g.score === 'number') dims[g.label] = g.score;
            }
          }

          // AI insight for high-class tiers
          let aiInsight = '';
          if (isHighClassTier(state.tier) && r.visibility_score) {
            aiInsight = await generateAIInsight(
              state.url,
              Number(r.visibility_score),
              String(r.grade ?? 'F'),
              dims,
            );
          }

          return {
            visibilityScore: r.visibility_score ? Number(r.visibility_score) : null,
            grade: r.grade ? String(r.grade) : null,
            dimensionScores: dims,
            aiInsight,
            stageDone: { score: true },
            stageTimings: { score: Date.now() - t0 },
          };
        } catch {
          return { stageDone: { score: true }, stageTimings: { score: Date.now() - t0 } };
        }
      }),
    );
  } catch (err) {
    const errorMsg = String((err as Error)?.message || 'Score stage failed');
    console.error(`[AuditGraph] score stage error: ${errorMsg}`);
    return { errors: [errorMsg], stageDone: { score: true }, stageTimings: { score: Date.now() - t0 } };
  }
}

// ─── Node: graphrag_trace ─────────────────────────────────────────────────────

async function graphRagTraceNode(state: AuditStateType): Promise<Partial<AuditStateType>> {
  if (!isHighClassTier(state.tier)) return {};
  const t0 = Date.now();
  try {
    return await withStageTimeout('graphrag_trace', () =>
      withLangSmithTrace('audit:graphrag', { url: state.url, tier: state.tier }, async () => {
        await dbProgress(state.auditRunId, 'graphrag', 88);

        // Read graph stats from DB after the worker's graphrag pass
        try {
          const pool = getPool();
          const { rows } = await pool.query(
            `SELECT COUNT(*)::int AS nodes FROM graph_nodes WHERE audit_run_id = $1`,
            [state.auditRunId],
          ).catch(() => ({ rows: [{ nodes: 0 }] }));
          const { rows: eRows } = await pool.query(
            `SELECT COUNT(*)::int AS edges FROM graph_edges WHERE audit_run_id = $1`,
            [state.auditRunId],
          ).catch(() => ({ rows: [{ edges: 0 }] }));

          return {
            graphNodes: Number(rows[0]?.nodes ?? 0),
            graphEdges: Number(eRows[0]?.edges ?? 0),
            stageDone: { graphrag: true },
            stageTimings: { graphrag: Date.now() - t0 },
          };
        } catch {
          return { stageDone: { graphrag: true }, stageTimings: { graphrag: Date.now() - t0 } };
        }
      }),
    );
  } catch (err) {
    const errorMsg = String((err as Error)?.message || 'GraphRAG stage failed');
    console.error(`[AuditGraph] graphrag stage error: ${errorMsg}`);
    return { errors: [errorMsg], stageDone: { graphrag: true }, stageTimings: { graphrag: Date.now() - t0 } };
  }
}

// ─── Node: persist_trace ──────────────────────────────────────────────────────

async function persistTraceNode(state: AuditStateType): Promise<Partial<AuditStateType>> {
  const t0 = Date.now();
  try {
    return await withStageTimeout(
      'persist_trace',
      () =>
        withLangSmithTrace(
          'audit:persist',
          {
            url: state.url,
            score: state.visibilityScore,
            grade: state.grade,
            graphNodes: state.graphNodes,
            graphEdges: state.graphEdges,
            aiInsight: Boolean(state.aiInsight),
          },
          async () => {
            await dbProgress(state.auditRunId, 'persist', 97);
            // Write LangGraph metadata back to the audit row
            try {
              const pool = getPool();
              await pool.query(
                `UPDATE audits
                 SET result = COALESCE(result, '{}'::jsonb) ||
                       jsonb_build_object(
                         'ai_insight', $2::text,
                         'graph_nodes', $3::int,
                         'graph_edges', $4::int,
                         'stage_timings', $5::jsonb,
                         'langgraph_run', true,
                         'pipeline_stage', 'completed',
                         'pipeline_progress', 100
                       ),
                     updated_at = NOW()
                 WHERE id = $1`,
                [
                  state.auditRunId,
                  state.aiInsight || null,
                  state.graphNodes,
                  state.graphEdges,
                  JSON.stringify(state.stageTimings),
                ],
              ).catch(() => undefined);
            } catch {
              /* non-fatal */
            }
            return { completed: true, stageDone: { persist: true }, stageTimings: { persist: Date.now() - t0 } };
          },
        ),
    );
  } catch (err) {
    const errorMsg = String((err as Error)?.message || 'Persist stage failed');
    console.error(`[AuditGraph] persist stage error: ${errorMsg}`);
    return {
      errors: [...state.errors, errorMsg],
      completed: true,
      stageDone: { persist: true },
      stageTimings: { persist: Date.now() - t0 },
    };
  }
}

// ─── AI insight helper ────────────────────────────────────────────────────────

async function generateAIInsight(
  url: string,
  score: number,
  grade: string,
  dims: Record<string, number>,
): Promise<string> {
  try {
    const weakest = Object.entries(dims).sort((a, b) => a[1] - b[1])[0]?.[0] ?? 'unknown';
    const prompt = `CITE LEDGER audit for ${url}: score ${score}/100, grade ${grade}. Weakest dimension: ${weakest}. One sentence (≤20 words), primary citation risk, no filler.`;

    // Fallback chain, all through OpenRouter: Claude Sonnet → Mistral Small → GPT-4o-mini.
    // A first-party Anthropic/OpenAI key is used only if OpenRouter is not configured.
    if (hasOpenRouterKey()) {
      for (const model of [OPENROUTER_EQUIVALENTS.anthropic, 'mistralai/mistral-small-3.2-24b-instruct', OPENROUTER_EQUIVALENTS.openai]) {
        try {
          const r = await openRouterChat({ model, prompt, maxTokens: 80, timeoutMs: 15_000, title: 'AiVIS Audit Insight' });
          return r.content.trim().slice(0, 200);
        } catch { /* try next model */ }
      }
      return '';
    }

    type AnyLLM = { invoke(msgs: { role: string; content: string }[]): Promise<{ content: unknown }> };
    if (process.env.ANTHROPIC_API_KEY) {
      try {
        const sonnet: AnyLLM = new ChatAnthropic({ apiKey: process.env.ANTHROPIC_API_KEY, model: 'claude-sonnet-4-5', maxTokens: 80 });
        const resp = await sonnet.invoke([{ role: 'user', content: prompt }]);
        return (typeof resp.content === 'string' ? resp.content : '').trim().slice(0, 200);
      } catch { /* fall through */ }
    }
    if (process.env.OPENAI_API_KEY) {
      const gpt: AnyLLM = new ChatOpenAI({ apiKey: process.env.OPENAI_API_KEY, model: 'gpt-4o-mini', maxTokens: 80 });
      const resp = await gpt.invoke([{ role: 'user', content: prompt }]);
      return (typeof resp.content === 'string' ? resp.content : '').trim().slice(0, 200);
    }
    return '';
  } catch (err) {
    console.warn('[AuditGraph] generateAiInsight all models failed:', err);
    return '';
  }
}

// ─── Build graph ──────────────────────────────────────────────────────────────

function buildAuditGraph() {
  return new StateGraph(AuditState)
    .addNode('init', initNode)
    .addNode('crawl_trace', crawlTraceNode)
    .addNode('extract_trace', extractTraceNode)
    .addNode('evidence_trace', evidenceTraceNode)
    .addNode('score', scoreNode)
    .addNode('graphrag_trace', graphRagTraceNode)
    .addNode('persist_trace', persistTraceNode)
    .addEdge('__start__', 'init')
    .addEdge('init', 'crawl_trace')
    .addEdge('crawl_trace', 'extract_trace')
    .addEdge('extract_trace', 'evidence_trace')
    .addEdge('evidence_trace', 'score')
    .addEdge('score', 'graphrag_trace')
    .addEdge('graphrag_trace', 'persist_trace')
    .addEdge('persist_trace', END)
    .compile();
}

let _graph: ReturnType<typeof buildAuditGraph> | null = null;
export function getAuditGraph() {
  if (!_graph) _graph = buildAuditGraph();
  return _graph;
}

// ─── Public API ───────────────────────────────────────────────────────────────

export interface AuditGraphInput {
  url: string;
  auditRunId: string;
  tier: string;
  userId: string;
  workspaceId?: string | null;
}

export interface AuditGraphOutput {
  visibilityScore: number | null;
  grade: string | null;
  dimensionScores: Record<string, number>;
  aiInsight: string;
  graphNodes: number;
  graphEdges: number;
  stageTimings: Record<string, number>;
  errors: string[];
  completed: boolean;
}

/**
 * Launch the LangGraph audit pipeline overlay.
 *
 * Call this at the START of an audit job (alongside the existing worker logic).
 * The graph runs asynchronously — it does NOT block the worker's own pipeline;
 * it instruments and enriches the audit row in DB with LangSmith trace data,
 * AI insight, and graph stats once the worker stages have completed.
 *
 * When LANGCHAIN_API_KEY is set every node appears as a separate run in the
 * LangSmith project dashboard with timing, inputs/outputs, and error details.
 */
export async function runAuditGraph(input: AuditGraphInput): Promise<AuditGraphOutput> {
  if (langsmithEnabled) {
    console.log(`[AuditGraph] LangSmith enabled → project "${process.env.LANGCHAIN_PROJECT}"`);
  }

  const graph = getAuditGraph();
  const finalState = await graph.invoke({
    url: input.url,
    auditRunId: input.auditRunId,
    tier: input.tier,
    userId: input.userId,
    workspaceId: input.workspaceId ?? null,
  });

  return {
    visibilityScore: finalState.visibilityScore,
    grade: finalState.grade,
    dimensionScores: finalState.dimensionScores,
    aiInsight: finalState.aiInsight,
    graphNodes: finalState.graphNodes,
    graphEdges: finalState.graphEdges,
    stageTimings: finalState.stageTimings,
    errors: finalState.errors,
    completed: finalState.completed,
  };
}

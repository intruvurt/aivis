/**
 * AuditLangGraph — LangGraph StateGraph for the CITE LEDGER audit pipeline.
 *
 * Replaces the ad-hoc step sequencing in auditWorker.ts with a proper state
 * machine. Every node is individually traced in LangSmith, state transitions
 * are checkpointed, and the full run graph is visible in the LangSmith UI.
 *
 * Pipeline stages (nodes):
 *   crawl → extract → evidence → score → graphrag → persist
 *
 * Integration:
 *   - Import `runAuditGraph` from this file
 *   - Pass it the audit job context (url, tier, auditRunId, etc.)
 *   - It returns the final scored state and writes to the same DB tables
 *     that auditWorker currently writes to (no schema changes needed)
 *
 * Env vars required for full functionality:
 *   LANGCHAIN_API_KEY    — LangSmith tracing
 *   OPENAI_API_KEY       — ChatGPT citations
 *   CLAUDE_API_KEY       — Anthropic citations
 *   GEMINI_API_KEY       — Gemini citations
 *
 * Without LANGCHAIN_API_KEY the graph runs normally, just without tracing.
 */

import { StateGraph, END, Annotation } from '@langchain/langgraph';
import { ChatAnthropic } from '@langchain/anthropic';
import { ChatOpenAI } from '@langchain/openai';
import { langsmithEnabled, withLangSmithTrace } from './langsmithTrace.js';
import { getPool } from './postgresql.js';
import { isHighClassTier } from './aiProviders.js';

// ─── State schema ─────────────────────────────────────────────────────────────

const AuditState = Annotation.Root({
  // Input
  url: Annotation<string>(),
  auditRunId: Annotation<string>(),
  tier: Annotation<string>(),
  workspaceId: Annotation<string | null>(),
  userId: Annotation<string>(),

  // Crawl output
  crawledHtml: Annotation<string>({ default: () => '', reducer: (_p, n) => n }),
  crawledTitle: Annotation<string>({ default: () => '', reducer: (_p, n) => n }),
  crawledEntities: Annotation<string[]>({ default: () => [], reducer: (_p, n) => n }),

  // Extract output
  extractedSchema: Annotation<Record<string, unknown> | null>({ default: () => null, reducer: (_p, n) => n }),
  extractedMeta: Annotation<Record<string, unknown> | null>({ default: () => null, reducer: (_p, n) => n }),
  extractedHeadings: Annotation<string[]>({ default: () => [], reducer: (_p, n) => n }),
  extractedWordCount: Annotation<number>({ default: () => 0, reducer: (_p, n) => n }),

  // Evidence output
  evidenceItems: Annotation<Array<{ id: string; label: string; status: string; value: unknown }>>({
    default: () => [],
    reducer: (_p, n) => n,
  }),

  // Score output
  visibilityScore: Annotation<number>({ default: () => 0, reducer: (_p, n) => n }),
  dimensionScores: Annotation<Record<string, number>>({ default: () => ({}), reducer: (_p, n) => n }),
  grade: Annotation<string>({ default: () => 'F', reducer: (_p, n) => n }),
  aiInsight: Annotation<string>({ default: () => '', reducer: (_p, n) => n }),

  // GraphRAG output
  graphNodes: Annotation<number>({ default: () => 0, reducer: (_p, n) => n }),
  graphEdges: Annotation<number>({ default: () => 0, reducer: (_p, n) => n }),

  // Pipeline metadata
  errors: Annotation<string[]>({ default: () => [], reducer: (prev, n) => [...prev, ...n] }),
  stageTimings: Annotation<Record<string, number>>({ default: () => ({}), reducer: (p, n) => ({ ...p, ...n }) }),
  completed: Annotation<boolean>({ default: () => false, reducer: (_p, n) => n }),
});

type AuditStateType = typeof AuditState.State;

// ─── Helper: persist stage progress to DB ────────────────────────────────────

async function persistProgress(
  auditRunId: string,
  stage: string,
  progressPct: number,
  meta?: Record<string, unknown>,
): Promise<void> {
  try {
    const pool = getPool();
    await pool.query(
      `UPDATE audits SET
         result = COALESCE(result, '{}'::jsonb) ||
           jsonb_build_object(
             'pipeline_stage', $2::text,
             'pipeline_progress', $3::int,
             'pipeline_meta', $4::jsonb,
             'pipeline_updated_at', NOW()
           ),
         updated_at = NOW()
       WHERE id = $1`,
      [auditRunId, stage, progressPct, JSON.stringify(meta ?? {})],
    ).catch(() => undefined); // non-fatal
  } catch {
    // persistence errors never break the pipeline
  }
}

// ─── Node: crawl ─────────────────────────────────────────────────────────────

async function crawlNode(state: AuditStateType): Promise<Partial<AuditStateType>> {
  const t0 = Date.now();
  return withLangSmithTrace('audit:crawl', { url: state.url, tier: state.tier }, async () => {
    await persistProgress(state.auditRunId, 'crawl', 10);

    try {
      // Delegate to the existing crawler infrastructure
      const { crawlUrl } = await import('./crawler.js').catch(() => ({ crawlUrl: null }));
      if (!crawlUrl) {
        // Crawler module not available — return minimal state
        return { stageTimings: { crawl: Date.now() - t0 } };
      }
      const crawl = await (crawlUrl as (url: string) => Promise<{
        html?: string; title?: string; entities?: string[];
      }>)(state.url);

      await persistProgress(state.auditRunId, 'crawl:done', 20);
      return {
        crawledHtml: crawl.html ?? '',
        crawledTitle: crawl.title ?? '',
        crawledEntities: crawl.entities ?? [],
        stageTimings: { crawl: Date.now() - t0 },
      };
    } catch (err: any) {
      return {
        errors: [`crawl: ${err?.message ?? String(err)}`],
        stageTimings: { crawl: Date.now() - t0 },
      };
    }
  });
}

// ─── Node: extract ────────────────────────────────────────────────────────────

async function extractNode(state: AuditStateType): Promise<Partial<AuditStateType>> {
  const t0 = Date.now();
  return withLangSmithTrace('audit:extract', { url: state.url }, async () => {
    await persistProgress(state.auditRunId, 'extract', 30);

    try {
      const { extractSignals } = await import('./extractionService.js').catch(() => ({ extractSignals: null }));
      if (!extractSignals) return { stageTimings: { extract: Date.now() - t0 } };

      const signals = await (extractSignals as (html: string, url: string) => Promise<{
        schema?: unknown; meta?: unknown; headings?: string[]; wordCount?: number;
      }>)(state.crawledHtml, state.url);

      await persistProgress(state.auditRunId, 'extract:done', 40);
      return {
        extractedSchema: (signals.schema ?? null) as Record<string, unknown> | null,
        extractedMeta: (signals.meta ?? null) as Record<string, unknown> | null,
        extractedHeadings: signals.headings ?? [],
        extractedWordCount: signals.wordCount ?? 0,
        stageTimings: { extract: Date.now() - t0 },
      };
    } catch (err: any) {
      return {
        errors: [`extract: ${err?.message ?? String(err)}`],
        stageTimings: { extract: Date.now() - t0 },
      };
    }
  });
}

// ─── Node: evidence ───────────────────────────────────────────────────────────

async function evidenceNode(state: AuditStateType): Promise<Partial<AuditStateType>> {
  const t0 = Date.now();
  return withLangSmithTrace('audit:evidence', { url: state.url, tier: state.tier }, async () => {
    await persistProgress(state.auditRunId, 'evidence', 50);

    try {
      const { buildEvidenceLedger } = await import('./evidenceService.js').catch(() => ({ buildEvidenceLedger: null }));
      if (!buildEvidenceLedger) return { stageTimings: { evidence: Date.now() - t0 } };

      const evidence = await (buildEvidenceLedger as (
        url: string,
        schema: unknown,
        meta: unknown,
        headings: string[],
        auditRunId: string,
      ) => Promise<Array<{ id: string; label: string; status: string; value: unknown }>>)(
        state.url,
        state.extractedSchema,
        state.extractedMeta,
        state.extractedHeadings,
        state.auditRunId,
      );

      await persistProgress(state.auditRunId, 'evidence:done', 65, { evidenceCount: evidence.length });
      return {
        evidenceItems: evidence,
        stageTimings: { evidence: Date.now() - t0 },
      };
    } catch (err: any) {
      return {
        errors: [`evidence: ${err?.message ?? String(err)}`],
        stageTimings: { evidence: Date.now() - t0 },
      };
    }
  });
}

// ─── Node: score ──────────────────────────────────────────────────────────────

async function scoreNode(state: AuditStateType): Promise<Partial<AuditStateType>> {
  const t0 = Date.now();
  return withLangSmithTrace(
    'audit:score',
    { url: state.url, tier: state.tier, evidenceCount: state.evidenceItems.length },
    async () => {
      await persistProgress(state.auditRunId, 'score', 70);

      try {
        const { scoreEvidence } = await import('./scoringEngine.js').catch(() => ({ scoreEvidence: null }));
        if (!scoreEvidence) return { stageTimings: { score: Date.now() - t0 } };

        const scored = await (scoreEvidence as (
          evidence: Array<{ id: string; label: string; status: string; value: unknown }>,
          url: string,
          tier: string,
        ) => Promise<{ score: number; dimensions: Record<string, number>; grade: string }>)(
          state.evidenceItems,
          state.url,
          state.tier,
        );

        // For signal/agency — use LangChain AI model to generate a one-sentence insight
        let aiInsight = '';
        if (isHighClassTier(state.tier)) {
          aiInsight = await withLangSmithTrace('audit:ai-insight', { score: scored.score, url: state.url }, async () => {
            try {
              const model = process.env.CLAUDE_API_KEY
                ? new ChatAnthropic({ apiKey: process.env.CLAUDE_API_KEY, model: 'claude-haiku-4-5-20251014', maxTokens: 120 })
                : new ChatOpenAI({ apiKey: process.env.OPENAI_API_KEY, model: 'gpt-4o-mini', maxTokens: 120 });

              const resp = await model.invoke([
                {
                  role: 'user',
                  content: `CITE LEDGER score for ${state.url}: ${scored.score}/100 (Grade ${scored.grade}). Weakest dimension: ${
                    Object.entries(scored.dimensions).sort((a, b) => a[1] - b[1])[0]?.[0] ?? 'unknown'
                  }. Write ONE sentence (≤25 words) describing the primary citation risk, no padding.`,
                },
              ], 'llm');
              return (resp.content as string).trim().slice(0, 200);
            } catch {
              return '';
            }
          }, 'llm');
        }

        await persistProgress(state.auditRunId, 'score:done', 80, { score: scored.score, grade: scored.grade });
        return {
          visibilityScore: scored.score,
          dimensionScores: scored.dimensions,
          grade: scored.grade,
          aiInsight,
          stageTimings: { score: Date.now() - t0 },
        };
      } catch (err: any) {
        return {
          errors: [`score: ${err?.message ?? String(err)}`],
          stageTimings: { score: Date.now() - t0 },
        };
      }
    },
  );
}

// ─── Node: graphrag (high-class tiers only) ───────────────────────────────────

async function graphRagNode(state: AuditStateType): Promise<Partial<AuditStateType>> {
  if (!isHighClassTier(state.tier)) return {};
  const t0 = Date.now();
  return withLangSmithTrace(
    'audit:graphrag',
    { url: state.url, tier: state.tier, auditRunId: state.auditRunId },
    async () => {
      await persistProgress(state.auditRunId, 'graphrag', 88);
      try {
        const { indexAuditGraph, detectAndPersistCommunities } = await import('./graphRagIndexer.js').catch(() => ({
          indexAuditGraph: null,
          detectAndPersistCommunities: null,
        }));
        if (!indexAuditGraph) return { stageTimings: { graphrag: Date.now() - t0 } };

        const graphResult = await (indexAuditGraph as (opts: {
          auditRunId: string; scanId?: string; url: string; tier: string; contentSnippet: string;
        }) => Promise<{ nodes: number; edges: number; rejected: number; citeRows: number; source: string }>)({
          auditRunId: state.auditRunId,
          url: state.url,
          tier: state.tier,
          contentSnippet: state.crawledHtml.slice(0, 8000),
        });

        if (detectAndPersistCommunities) {
          await (detectAndPersistCommunities as (runId: string) => Promise<unknown>)(state.auditRunId).catch(() => undefined);
        }

        await persistProgress(state.auditRunId, 'graphrag:done', 95, {
          nodes: graphResult.nodes,
          edges: graphResult.edges,
        });
        return {
          graphNodes: graphResult.nodes,
          graphEdges: graphResult.edges,
          stageTimings: { graphrag: Date.now() - t0 },
        };
      } catch (err: any) {
        return {
          errors: [`graphrag: ${err?.message ?? String(err)}`],
          stageTimings: { graphrag: Date.now() - t0 },
        };
      }
    },
  );
}

// ─── Node: persist ────────────────────────────────────────────────────────────

async function persistNode(state: AuditStateType): Promise<Partial<AuditStateType>> {
  const t0 = Date.now();
  return withLangSmithTrace(
    'audit:persist',
    {
      url: state.url,
      score: state.visibilityScore,
      grade: state.grade,
      graphNodes: state.graphNodes,
      aiInsight: Boolean(state.aiInsight),
    },
    async () => {
      await persistProgress(state.auditRunId, 'persist', 98);
      try {
        const pool = getPool();
        await pool.query(
          `UPDATE audits SET
             result = COALESCE(result, '{}'::jsonb) ||
               jsonb_build_object(
                 'visibility_score', $2::int,
                 'grade', $3::text,
                 'dimension_scores', $4::jsonb,
                 'ai_insight', $5::text,
                 'graph_nodes', $6::int,
                 'graph_edges', $7::int,
                 'stage_timings', $8::jsonb,
                 'pipeline_stage', 'completed',
                 'pipeline_progress', 100,
                 'langgraph_run', true
               ),
             visibility_score = $2,
             status = 'completed',
             updated_at = NOW()
           WHERE id = $1`,
          [
            state.auditRunId,
            state.visibilityScore,
            state.grade,
            JSON.stringify(state.dimensionScores),
            state.aiInsight,
            state.graphNodes,
            state.graphEdges,
            JSON.stringify(state.stageTimings),
          ],
        );
        return { completed: true, stageTimings: { persist: Date.now() - t0 } };
      } catch (err: any) {
        return {
          errors: [`persist: ${err?.message ?? String(err)}`],
          stageTimings: { persist: Date.now() - t0 },
        };
      }
    },
  );
}

// ─── Build graph ──────────────────────────────────────────────────────────────

function buildAuditGraph() {
  const graph = new StateGraph(AuditState)
    .addNode('crawl',    crawlNode)
    .addNode('extract',  extractNode)
    .addNode('evidence', evidenceNode)
    .addNode('score',    scoreNode)
    .addNode('graphrag', graphRagNode)
    .addNode('persist',  persistNode)
    .addEdge('__start__', 'crawl')
    .addEdge('crawl',    'extract')
    .addEdge('extract',  'evidence')
    .addEdge('evidence', 'score')
    .addEdge('score',    'graphrag')
    .addEdge('graphrag', 'persist')
    .addEdge('persist',  END);

  return graph.compile();
}

// Singleton compiled graph — compiled once per process
let _compiledGraph: ReturnType<typeof buildAuditGraph> | null = null;

export function getAuditGraph() {
  if (!_compiledGraph) _compiledGraph = buildAuditGraph();
  return _compiledGraph;
}

// ─── Public entry point ───────────────────────────────────────────────────────

export interface AuditGraphInput {
  url: string;
  auditRunId: string;
  tier: string;
  userId: string;
  workspaceId?: string | null;
}

export interface AuditGraphOutput {
  visibilityScore: number;
  grade: string;
  dimensionScores: Record<string, number>;
  aiInsight: string;
  graphNodes: number;
  graphEdges: number;
  stageTimings: Record<string, number>;
  errors: string[];
  completed: boolean;
}

/**
 * Run the full CITE LEDGER audit pipeline through LangGraph.
 * All stages trace to LangSmith when LANGCHAIN_API_KEY is configured.
 */
export async function runAuditGraph(input: AuditGraphInput): Promise<AuditGraphOutput> {
  const graph = getAuditGraph();

  if (langsmithEnabled) {
    console.log(`[AuditGraph] LangSmith tracing enabled — project: ${process.env.LANGCHAIN_PROJECT}`);
  }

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

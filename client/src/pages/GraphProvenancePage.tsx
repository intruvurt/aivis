import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  ArrowLeft,
  ExternalLink,
  Loader2,
  Activity,
  GitBranch,
  Zap,
  AlertTriangle,
} from 'lucide-react';
import GraphProvenanceView from '../components/GraphProvenanceView.js';
import apiFetch from '../utils/api.js';

interface PipelineStatus {
  auditId: string;
  status: string;
  pipelineStage: string | null;
  pipelineProgress: number | null;
  isLangGraphRun: boolean;
  langsmithEnabled: boolean;
  langsmithUrl: string | null;
  graphNodes: number;
  graphEdges: number;
  aiInsight: string | null;
  visibilityScore: number | null;
  stageTimings: Record<string, number>;
}

const STAGE_LABELS: Record<string, string> = {
  crawl: 'Crawling page',
  'crawl:done': 'Page crawled',
  extract: 'Extracting signals',
  'extract:done': 'Signals extracted',
  evidence: 'Building evidence ledger',
  'evidence:done': 'Evidence built',
  score: 'Computing visibility score',
  'score:done': 'Score computed',
  graphrag: 'Indexing knowledge graph',
  'graphrag:done': 'Graph indexed',
  persist: 'Finalising',
  completed: 'Complete',
};

/**
 * Standalone page for the evidence-bound knowledge graph of a single audit.
 * Shows LangGraph pipeline status and direct LangSmith trace link for
 * signal/agency/scorefix tiers.
 */
export default function GraphProvenancePage() {
  const { auditId } = useParams<{ auditId: string }>();
  const [pipeline, setPipeline] = useState<PipelineStatus | null>(null);
  const [pipelineLoading, setPipelineLoading] = useState(true);

  useEffect(() => {
    if (!auditId) return;
    let mounted = true;
    apiFetch(`/api/graph/pipeline-status/${encodeURIComponent(auditId)}`)
      .then((r) => r.json().catch(() => null))
      .then((d) => {
        if (mounted && d && !d.error) setPipeline(d as PipelineStatus);
      })
      .catch(() => undefined)
      .finally(() => {
        if (mounted) setPipelineLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [auditId]);

  const totalStageMs = Object.values(pipeline?.stageTimings ?? {}).reduce((a, b) => a + b, 0);

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8">
      <Link
        to="/app/reports"
        className="mb-5 inline-flex items-center gap-1.5 text-xs text-white/50 hover:text-white/80"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Back to reports
      </Link>

      {/* Header */}
      <div className="mb-6 flex items-start gap-4">
        <img
          src="/graphrag-architecture.svg"
          alt="GraphRAG architecture diagram"
          className="w-14 h-14 shrink-0 rounded-xl border border-white/10 bg-[rgba(13,18,16,0.7)] p-1 shadow-lg shadow-black/30"
          loading="eager"
        />
        <div className="flex-1 min-w-0">
          <h1 className="mb-0.5 text-lg font-semibold text-white/90">Evidence Graph</h1>
          <p className="text-[11px] font-medium tracking-wide uppercase text-[#5dcaa5]/70">
            Postgres-native GraphRAG · LangGraph pipeline
          </p>
          {pipeline?.aiInsight && (
            <p className="mt-1.5 text-sm text-cyan-200/80 italic">"{pipeline.aiInsight}"</p>
          )}
        </div>
        {/* LangSmith trace link */}
        {pipeline?.langsmithEnabled && pipeline.langsmithUrl && (
          <a
            href={pipeline.langsmithUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-violet-400/25 bg-violet-400/5 px-3 py-2 text-xs font-medium text-violet-300 hover:border-violet-400/45 transition-colors shrink-0"
          >
            <Activity className="h-3.5 w-3.5" />
            LangSmith trace
            <ExternalLink className="h-3 w-3 opacity-60" />
          </a>
        )}
      </div>

      {/* Pipeline status panel */}
      {pipelineLoading ? (
        <div className="mb-5 flex items-center gap-2 text-sm text-white/40">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading pipeline status…
        </div>
      ) : pipeline ? (
        <div className="mb-6 rounded-xl border border-white/10 bg-[#0d1321] p-4 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-3">
            {/* Run type badge */}
            <div className="flex items-center gap-2">
              {pipeline.isLangGraphRun ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-1 text-xs font-medium text-emerald-300">
                  <Zap className="h-3 w-3" />
                  LangGraph run
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-2.5 py-1 text-xs text-white/50">
                  <GitBranch className="h-3 w-3" />
                  Legacy pipeline
                </span>
              )}
              <span
                className={`text-xs font-medium px-2 py-0.5 rounded ${
                  pipeline.status === 'completed'
                    ? 'text-emerald-300'
                    : pipeline.status === 'failed'
                      ? 'text-red-400'
                      : 'text-amber-300'
                }`}
              >
                {pipeline.status}
              </span>
            </div>
            {/* Graph stats */}
            <div className="flex items-center gap-4 text-xs text-white/50">
              <span>
                <strong className="text-white/70">{pipeline.graphNodes}</strong> nodes
              </span>
              <span>
                <strong className="text-white/70">{pipeline.graphEdges}</strong> edges
              </span>
              {pipeline.visibilityScore !== null && (
                <span>
                  Score <strong className="text-white/70">{pipeline.visibilityScore}</strong>/100
                </span>
              )}
              {totalStageMs > 0 && (
                <span>
                  Pipeline{' '}
                  <strong className="text-white/70">{(totalStageMs / 1000).toFixed(1)}s</strong>
                </span>
              )}
            </div>
          </div>

          {/* Stage timings bar */}
          {Object.keys(pipeline.stageTimings).length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[10px] uppercase tracking-wider text-white/30">Stage timings</p>
              <div className="flex gap-1 h-3 rounded overflow-hidden">
                {(['crawl', 'extract', 'evidence', 'score', 'graphrag', 'persist'] as const).map(
                  (stage) => {
                    const ms = pipeline.stageTimings[stage] ?? 0;
                    const pct = totalStageMs > 0 ? (ms / totalStageMs) * 100 : 0;
                    const colors: Record<string, string> = {
                      crawl: '#22d3ee',
                      extract: '#a78bfa',
                      evidence: '#f59e0b',
                      score: '#22ff6e',
                      graphrag: '#f472b6',
                      persist: '#60a5fa',
                    };
                    return pct > 0 ? (
                      <div
                        key={stage}
                        style={{ width: `${pct}%`, background: colors[stage] }}
                        title={`${stage}: ${ms}ms`}
                        className="first:rounded-l last:rounded-r"
                      />
                    ) : null;
                  }
                )}
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                {Object.entries(pipeline.stageTimings).map(([stage, ms]) => (
                  <span key={stage} className="text-[10px] text-white/35">
                    {stage}: {ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* LangSmith not enabled notice */}
          {!pipeline.langsmithEnabled && (
            <div className="flex items-center gap-2 rounded-lg border border-amber-400/20 bg-amber-400/5 px-3 py-2 text-xs text-amber-300/80">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              Set <code className="font-mono">LANGCHAIN_API_KEY</code> in Railway to enable
              LangSmith trace linking for full pipeline observability.
            </div>
          )}
        </div>
      ) : null}

      {/* Evidence graph */}
      {auditId ? (
        <GraphProvenanceView auditId={auditId} />
      ) : (
        <p className="text-sm text-white/50">No audit specified.</p>
      )}
    </div>
  );
}

import React, { useMemo } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  CheckCircle2,
  Compass,
  Eye,
  Gauge,
  Loader2,
  Minimize2,
  Network,
  Search,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { normalizeAuditStage } from '../utils/auditStageMap.js';

export interface LiveArtifacts {
  title?: string;
  metaDescription?: string | null;
  canonical?: string | null;
  robots?: { present?: boolean };
  sitemap?: { present?: boolean; candidateCount?: number };
  llmsTxt?: { present?: boolean; sectionCount?: number };
  structuredData?: { itemCount?: number; schemaTypes?: string[]; hasOrganization?: boolean };
  evidence?: { count?: number; contradictions?: number };
  retrievalState?: { citationProbability?: number };
  summary?: string[];
  score?: number;
}

interface Props {
  step: string;
  /** Plain-language description of the worker's current stage, from the queue SSE. */
  stageDetail?: string | null;
  percent: number;
  artifacts?: LiveArtifacts;
  /** 'url' for a live website scan (default), 'upload' for an uploaded file analysis. */
  mode?: 'url' | 'upload';
  /** File name or count label shown in upload mode. */
  sourceLabel?: string;
  activeUrl?: string;
  timelineCount?: number;
  liveCiteCount?: number;
  liveIssueCount?: number;
  liveScore?: number | null;
  onCancel?: () => void;
  onMinimize?: () => void;
}

type Phase = {
  key: string;
  label: string;
  plain: string;
  icon: React.ElementType;
};

const TOKENS = {
  bg: '#0f1117',
  panel: '#181c26',
  border: 'rgba(148, 163, 184, 0.22)',
  soft: 'rgba(148, 163, 184, 0.14)',
  text: '#e5e7eb',
  dim: 'rgba(229, 231, 235, 0.62)',
  accentA: '#54c6eb',
  accentB: '#ff8a5b',
  done: '#59d18c',
};

const PHASES: Phase[] = [
  {
    key: 'connect',
    label: 'Connect',
    plain: 'Checking your website and loading the page.',
    icon: Compass,
  },
  {
    key: 'understand',
    label: 'Understand',
    plain: 'Reading headings, metadata, and structured signals.',
    icon: Eye,
  },
  {
    key: 'verify',
    label: 'Verify',
    plain: 'Checking trust, crawl access, and consistency.',
    icon: ShieldCheck,
  },
  {
    key: 'test',
    label: 'Test',
    plain: 'Testing citation visibility patterns across AI surfaces.',
    icon: Search,
  },
  {
    key: 'report',
    label: 'Report',
    plain: 'Preparing your score and prioritized action plan.',
    icon: Sparkles,
  },
];

// Upload analysis never crawls a website, so its steps describe reading the file.
// Same five slots as PHASES so the progress rail keeps its layout.
const UPLOAD_PHASES: Phase[] = [
  {
    key: 'read',
    label: 'Read',
    plain: 'Receiving and validating your uploaded file.',
    icon: Compass,
  },
  {
    key: 'extract',
    label: 'Extract',
    plain: 'Pulling text, headings, and metadata out of the file.',
    icon: Eye,
  },
  {
    key: 'schema',
    label: 'Schema',
    plain: 'Reading structured data and evidence signals in the file.',
    icon: ShieldCheck,
  },
  {
    key: 'analyze',
    label: 'Analyze',
    plain: 'AI is reviewing the content for citation readiness.',
    icon: Search,
  },
  {
    key: 'report',
    label: 'Report',
    plain: 'Preparing your score and prioritized action plan.',
    icon: Sparkles,
  },
];

function resolveUploadPhase(step: string): { index: number } {
  const s = normalizedStep(step);
  if (s === 'complete') return { index: UPLOAD_PHASES.length - 1 };
  if (['starting', 'initializing', 'processing', 'validating', 'parsing'].includes(s)) {
    return { index: 0 };
  }
  if (['extract', 'entity_resolving', 'entity_resolved'].includes(s)) {
    return { index: 1 };
  }
  if (['schema', 'technical', 'security', 'edge_building', 'edge_generation'].includes(s)) {
    return { index: 2 };
  }
  if (['ai1', 'ai2', 'ai3', 'embedding', 'claim_writing'].includes(s)) {
    return { index: 3 };
  }
  if (['compile', 'finalize', 'scoring', 'ingestion_complete'].includes(s)) {
    return { index: 4 };
  }
  return { index: 0 };
}

function normalizedStep(step: string): string {
  // Accept both client pipeline keys and raw worker stage names.
  return normalizeAuditStage(step);
}

function resolvePhase(step: string): { index: number; next?: Phase } {
  const s = normalizedStep(step);
  if (s === 'complete') return { index: PHASES.length - 1 };

  if (['starting', 'initializing', 'processing', 'dns', 'crawl', 'fetch'].includes(s)) {
    return { index: 0, next: PHASES[1] };
  }
  if (['extract', 'schema', 'entity_resolving', 'entity_resolved'].includes(s)) {
    return { index: 1, next: PHASES[2] };
  }
  if (['technical', 'security', 'edge_building', 'edge_generation'].includes(s)) {
    return { index: 2, next: PHASES[3] };
  }
  if (['ai1', 'ai2', 'ai3', 'embedding', 'claim_writing'].includes(s)) {
    return { index: 3, next: PHASES[4] };
  }
  if (['compile', 'finalize', 'scoring', 'ingestion_complete'].includes(s)) {
    return { index: 4 };
  }

  return { index: 0, next: PHASES[1] };
}

function hostFromUrl(activeUrl?: string): string {
  if (!activeUrl) return 'your website';
  try {
    const target = activeUrl.startsWith('http') ? activeUrl : `https://${activeUrl}`;
    return new URL(target).hostname.replace(/^www\./, '');
  } catch {
    return activeUrl;
  }
}

function CompactMetric({ label, value }: { label: string; value: string }) {
  return (
    <div
      className="rounded-xl border px-3 py-2"
      style={{ borderColor: TOKENS.soft, background: 'rgba(15, 17, 23, 0.42)' }}
    >
      <p className="text-[10px] uppercase tracking-[0.14em]" style={{ color: TOKENS.dim }}>
        {label}
      </p>
      <p className="mt-0.5 text-sm font-semibold" style={{ color: TOKENS.text }}>
        {value}
      </p>
    </div>
  );
}

function ProgressBar({ percent }: { percent: number }) {
  const clamped = Math.max(0, Math.min(100, percent));
  return (
    <div
      className="h-2.5 w-full overflow-hidden rounded-full"
      style={{ background: 'rgba(148,163,184,0.18)' }}
    >
      <motion.div
        className="h-full rounded-full"
        style={{
          background: `linear-gradient(90deg, ${TOKENS.accentA}, ${TOKENS.accentB})`,
          width: `${clamped}%`,
        }}
        transition={{ duration: 0.3, ease: 'easeOut' }}
      />
    </div>
  );
}

function LiveAuditProgress({
  step,
  stageDetail,
  percent,
  artifacts,
  mode = 'url',
  sourceLabel,
  activeUrl,
  timelineCount,
  liveCiteCount,
  liveIssueCount,
  liveScore,
  onCancel,
  onMinimize,
}: Props) {
  const isUpload = mode === 'upload';
  const siteHost = useMemo(() => hostFromUrl(activeUrl), [activeUrl]);
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const phases = isUpload ? UPLOAD_PHASES : PHASES;
  const phase = isUpload ? resolveUploadPhase(step) : resolvePhase(step);
  const current = phases[phase.index];
  const subjectLabel = isUpload ? sourceLabel?.trim() || 'your upload' : siteHost;

  const evidenceCount = Number(artifacts?.evidence?.count || 0);
  const citeCount = Number(liveCiteCount || evidenceCount || 0);
  const issueCount = Number(liveIssueCount || 0);
  const schemaCount = Number(artifacts?.structuredData?.itemCount || 0);
  const citationProbability =
    typeof artifacts?.retrievalState?.citationProbability === 'number'
      ? Math.round(Math.max(0, Math.min(1, artifacts.retrievalState.citationProbability)) * 100)
      : null;

  return (
    <div
      className="fixed inset-0 z-[120] overflow-y-auto"
      style={{
        background: `radial-gradient(circle at 16% 12%, rgba(84,198,235,0.15), transparent 30%), radial-gradient(circle at 86% 14%, rgba(255,138,91,0.14), transparent 28%), ${TOKENS.bg}`,
      }}
      role="status"
      aria-live="polite"
      aria-label="Audit in progress"
    >
      <div className="mx-auto flex min-h-full w-full max-w-4xl items-center px-4 py-6 sm:px-6 sm:py-8">
        <motion.section
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full rounded-2xl border p-4 shadow-2xl sm:p-5"
          style={{ borderColor: TOKENS.border, background: TOKENS.panel, color: TOKENS.text }}
        >
          <header className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 flex-1">
              <p className="text-[11px] uppercase tracking-[0.16em]" style={{ color: TOKENS.dim }}>
                {isUpload ? 'Upload Analysis' : 'Live SSE Audit'}
              </p>
              <h2 className="mt-1 break-words text-lg font-semibold" style={{ color: TOKENS.text }}>
                {isUpload ? `Analyzing ${subjectLabel}` : `Checking ${subjectLabel}`}
              </h2>
              <p className="mt-1 text-sm" style={{ color: TOKENS.dim }}>
                {current.plain}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {onMinimize && (
                <button
                  type="button"
                  onClick={onMinimize}
                  className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border px-3 py-2 text-xs sm:min-h-0 sm:flex-none sm:px-2.5 sm:py-1.5"
                  style={{ borderColor: TOKENS.soft, color: TOKENS.dim }}
                  title="Keep running in the background"
                >
                  <Minimize2 className="h-3.5 w-3.5 shrink-0" /> Background
                </button>
              )}
              {onCancel && (
                <button
                  type="button"
                  onClick={onCancel}
                  className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border px-3 py-2 text-xs sm:min-h-0 sm:flex-none sm:px-2.5 sm:py-1.5"
                  style={{ borderColor: TOKENS.soft, color: TOKENS.dim }}
                >
                  <X className="h-3.5 w-3.5 shrink-0" /> Cancel
                </button>
              )}
            </div>
          </header>

          <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto] sm:items-center">
            <div>
              <div className="mb-2 flex items-center justify-between text-sm">
                <span style={{ color: TOKENS.dim }}>Progress</span>
                <span className="font-semibold tabular-nums">{clamped}%</span>
              </div>
              <ProgressBar percent={clamped} />
            </div>
            <div
              className="inline-flex items-center gap-2 rounded-xl border px-3 py-2"
              style={{ borderColor: TOKENS.soft }}
            >
              {clamped >= 100 ? (
                <CheckCircle2 className="h-4 w-4" style={{ color: TOKENS.done }} />
              ) : (
                <Loader2 className="h-4 w-4 animate-spin" style={{ color: TOKENS.accentA }} />
              )}
              <span className="text-sm font-semibold">
                {clamped >= 100 ? 'Complete' : current.label}
              </span>
            </div>
          </div>

          <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <CompactMetric
              label="Signals"
              value={schemaCount > 0 ? `${schemaCount} found` : 'Reading'}
            />
            <CompactMetric
              label="Evidence"
              value={citeCount > 0 ? `${citeCount} captured` : 'Collecting'}
            />
            <CompactMetric
              label="Issues"
              value={issueCount > 0 ? `${issueCount} flagged` : 'None yet'}
            />
            <CompactMetric
              label="Live Score"
              value={typeof liveScore === 'number' ? `${liveScore}/100` : 'Calculating'}
            />
          </div>

          <div
            className="rounded-xl border p-3"
            style={{ borderColor: TOKENS.soft, background: 'rgba(10,12,18,0.45)' }}
          >
            <ol className="space-y-2">
              {phases.map((item, index) => {
                const isDone = index < phase.index || clamped >= 100;
                const isActive = index === phase.index && clamped < 100;
                const Icon = item.icon;
                return (
                  <li key={item.key} className="flex items-start gap-2.5">
                    <span
                      className="mt-0.5 inline-flex h-6 w-6 items-center justify-center rounded-md border"
                      style={{
                        borderColor: isDone
                          ? 'rgba(89,209,140,0.45)'
                          : isActive
                            ? 'rgba(84,198,235,0.5)'
                            : TOKENS.soft,
                        background: isDone
                          ? 'rgba(89,209,140,0.14)'
                          : isActive
                            ? 'rgba(84,198,235,0.12)'
                            : 'transparent',
                      }}
                    >
                      {isDone ? (
                        <CheckCircle2 className="h-3.5 w-3.5" style={{ color: TOKENS.done }} />
                      ) : (
                        <Icon
                          className="h-3.5 w-3.5"
                          style={{ color: isActive ? TOKENS.accentA : TOKENS.dim }}
                        />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p
                        className="text-sm font-medium"
                        style={{ color: isDone || isActive ? TOKENS.text : TOKENS.dim }}
                      >
                        {item.label}
                      </p>
                      <p className="text-xs" style={{ color: TOKENS.dim }}>
                        {isActive && stageDetail ? stageDetail : item.plain}
                      </p>
                    </div>
                    <AnimatePresence>
                      {isActive && (
                        <motion.span
                          initial={{ opacity: 0, x: -4 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0 }}
                          className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-wide"
                          style={{ borderColor: 'rgba(84,198,235,0.45)', color: TOKENS.accentA }}
                        >
                          Now <ArrowRight className="h-3 w-3" />
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </li>
                );
              })}
            </ol>
          </div>

          <footer
            className="mt-3 flex flex-wrap items-center gap-3 text-xs"
            style={{ color: TOKENS.dim }}
          >
            {typeof timelineCount === 'number' && timelineCount > 0 && (
              <span className="inline-flex items-center gap-1">
                <Network className="h-3.5 w-3.5" style={{ color: TOKENS.accentA }} />{' '}
                {timelineCount} live events
              </span>
            )}
            {typeof citationProbability === 'number' && (
              <span className="inline-flex items-center gap-1">
                <Gauge className="h-3.5 w-3.5" style={{ color: TOKENS.accentB }} />{' '}
                {citationProbability}% citation probability
              </span>
            )}
            {clamped < 3 && <span>Waiting for the worker to begin processing.</span>}
          </footer>
        </motion.section>
      </div>
    </div>
  );
}

export default React.memo(LiveAuditProgress);

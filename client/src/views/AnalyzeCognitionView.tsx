/**
 * AnalyzeCognitionView.tsx
 *
 * Full-viewport replacement for the analyze page.
 * Three phases, zero SaaS chrome.
 *
 *   idle     → black screen, centered URL input
 *   scanning → 3-panel layout, commits growing in real-time
 *   complete → 3-panel layout, full entity graph, time scrubber active
 *
 * The view sits at z-[100] (fixed overlay) so it covers AppShell while
 * keeping auth and routing intact.
 */

import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ClipboardPaste } from 'lucide-react';
import CognitionReplay from '../components/cognition/CognitionReplay.js';
import ScanStageTimeline, {
  pipelineStepToStage,
  type ScanStage,
} from '../components/cognition/ScanStageTimeline.js';
import StageDeepView from '../components/cognition/StageDeepView.js';
import { NistRmfProfileCard } from '../components/NistRmfProfileCard.js';
import CytoscapeGraph from '../components/cognition/CytoscapeGraph.js';
import { buildCognitionData } from '../components/cognition/buildCognitionData.js';
import { buildReplayData, buildScanReplayNodes } from '../components/cognition/buildReplayData.js';
import { graphEventBus } from '../lib/graphEventBus.js';
import {
  replayEngine,
  setReplayMode,
  onReplayModeChange,
  type ReplayMode,
} from '../lib/replayEngine.js';
import { useReplayStore } from '../stores/replayStore.js';
import type { CognitionData, CognitionNode, CognitionEdge } from '../components/cognition/types.js';
import type { AnalysisResponse, ScanEvent } from '@aivis/shared-types';
import { hasValidAnalysisResult } from '../utils/analysisResult.js';
import '../styles/forensic-grid.css';
import '../styles/cognition-replay.css';

class LocalPanelErrorBoundary extends React.Component<
  { fallback: React.ReactNode; children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { fallback: React.ReactNode; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch(error: unknown) {
    console.error('[AnalyzeCognitionView] local panel failed:', error);
  }
  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

type TimelineEvent = {
  id: string;
  seq: number;
  timestamp: number;
  event: ScanEvent;
};

function isScanEventLike(value: unknown): value is ScanEvent {
  return (
    !!value && typeof value === 'object' && typeof (value as { type?: unknown }).type === 'string'
  );
}

// ── Score color ───────────────────────────────────────────────────────────────

function scoreColor(s: number): string {
  if (s >= 65) return '#22c55e';
  if (s >= 40) return '#eab308';
  return '#ef4444';
}

function visibilityLabel(score: number): 'LOW' | 'MEDIUM' | 'HIGH' {
  if (score >= 65) return 'HIGH';
  if (score >= 40) return 'MEDIUM';
  return 'LOW';
}

function normalizeToken(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function nodeMatchesAnyToken(label: string, tokens: string[]): boolean {
  const normalized = ` ${normalizeToken(label)} `;
  return tokens.some((token) => {
    const t = normalizeToken(token);
    if (!t) return false;
    return normalized.includes(` ${t} `) || normalized.includes(t);
  });
}

function lastSeqOrZero(nodes: Array<{ seq?: number }> | undefined): number {
  const seq = nodes?.at(-1)?.seq;
  return typeof seq === 'number' && Number.isFinite(seq) ? seq : 0;
}

const PIPELINE_STEP_KEYS = [
  'dns',
  'crawl',
  'extract',
  'schema',
  'technical',
  'security',
  'ai1',
  'ai2',
  'ai3',
  'compile',
  'finalize',
  'complete',
] as const;

type CanonicalPipelineStep = (typeof PIPELINE_STEP_KEYS)[number];

function normalizeScanStep(step: string): CanonicalPipelineStep {
  const normalized = (step || '').toLowerCase().trim();
  if ((PIPELINE_STEP_KEYS as readonly string[]).includes(normalized)) {
    return normalized as CanonicalPipelineStep;
  }
  if (/dns|resolve/.test(normalized)) return 'dns';
  if (/crawl|fetch|ingest/.test(normalized)) return 'crawl';
  if (/extract|chunk|parse|signal/.test(normalized)) return 'extract';
  if (/schema|entity/.test(normalized)) return 'schema';
  if (/technical|trust|edge|graph/.test(normalized)) return 'technical';
  if (/security|risk/.test(normalized)) return 'security';
  if (/ai.?1|embed/.test(normalized)) return 'ai1';
  if (/ai.?2|claim/.test(normalized)) return 'ai2';
  if (/ai.?3|validat|gate/.test(normalized)) return 'ai3';
  if (/compile|score/.test(normalized)) return 'compile';
  if (/final|report|complete/.test(normalized)) return 'finalize';
  return 'dns';
}

function stepIndexFor(step: string): number {
  const idx = PIPELINE_STEP_KEYS.indexOf(normalizeScanStep(step));
  return idx < 0 ? 0 : idx;
}

function mapTimelineStageToStep(stage: string): CanonicalPipelineStep {
  switch (stage) {
    case 'ingesting':
      return 'crawl';
    case 'chunking':
    case 'chunked':
      return 'extract';
    case 'embedding':
      return 'ai1';
    case 'entity_resolving':
    case 'entity_resolved':
      return 'schema';
    case 'claim_writing':
      return 'ai2';
    case 'edge_building':
      return 'technical';
    case 'edge_generation':
      return 'security';
    case 'scoring':
      return 'compile';
    case 'ingestion_complete':
    case 'complete':
      return 'finalize';
    default:
      return 'extract';
  }
}

function buildTimelineFlash(event: unknown): string | null {
  if (!isScanEventLike(event)) return null;

  if (event.type === 'HTML_FETCHED') {
    const kb = Math.max(1, Math.round((event.bytes || 0) / 1024));
    return `Fetched ${kb}kb of page HTML`;
  }

  if (event.type === 'DOM_PARSED') {
    return `Parsed DOM tree with ${event.nodes} nodes`;
  }

  if (event.type === 'PIPELINE_STAGE') {
    const stage = String(event.stage || '')
      .replace(/_/g, ' ')
      .trim();
    if (!stage) return null;
    return `Stage advanced: ${stage}`;
  }

  if (event.type === 'ENTITY_EXTRACTED') {
    const name = String(event.entity?.name || '').trim();
    if (!name) return null;
    return `Entity detected: ${name}`;
  }

  if (event.type === 'CITE_FOUND') {
    const key = String(event.cite?.evidence_key || 'evidence').replace(/[_-]+/g, ' ');
    return `Citation signal surfaced: ${key}`;
  }

  return null;
}

type LiveTelemetry = {
  htmlBytes: number | null;
  domNodes: number | null;
  chunkCount: number;
  candidateChunks: number;
  acceptedChunks: number;
  cites: number;
  entities: number;
  stages: number;
  lastStage: string | null;
};

function formatBytes(bytes?: number | null): string {
  if (bytes == null) return 'collecting';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function formatMetric(value?: number | string | null): string {
  if (value === null || value === undefined || value === '') return 'unavailable';
  return String(value);
}

function safeHostname(value?: string): string {
  if (!value) return '';
  try {
    return new URL(value).hostname;
  } catch {
    return value.replace(/^https?:\/\//, '').split('/')[0] || '';
  }
}

function buildLiveTimelineGraph(
  timelineEvents: TimelineEvent[],
  scanStep: string
): { nodes: CognitionNode[]; edges: CognitionEdge[]; telemetry: LiveTelemetry } {
  const readPayloadNumber = (
    payload: Record<string, unknown>,
    keys: string[],
    fallback = 0
  ): number => {
    for (const key of keys) {
      const value = payload[key];
      const numeric = Number(value);
      if (Number.isFinite(numeric)) return numeric;
    }
    return fallback;
  };

  const currentStepIndex = stepIndexFor(scanStep);
  const nodes: CognitionNode[] = [];
  const edges: CognitionEdge[] = [];
  const seenNodeIds = new Set<string>();
  const seenEdgeIds = new Set<string>();
  const telemetry: LiveTelemetry = {
    htmlBytes: null,
    domNodes: null,
    chunkCount: 0,
    candidateChunks: 0,
    acceptedChunks: 0,
    cites: 0,
    entities: 0,
    stages: 0,
    lastStage: null,
  };

  const addNode = (node: CognitionNode) => {
    if (seenNodeIds.has(node.id)) return;
    if (node.revealedAtStep > currentStepIndex) return;
    seenNodeIds.add(node.id);
    nodes.push(node);
  };

  const addEdge = (edge: CognitionEdge) => {
    if (edge.revealedAtStep > currentStepIndex) return;
    const edgeKey = `${edge.source}=>${edge.target}`;
    if (seenEdgeIds.has(edgeKey)) return;
    seenEdgeIds.add(edgeKey);
    edges.push(edge);
  };

  const stageNodeIdByStep = new Map<CanonicalPipelineStep, string>();
  const ensureStageNode = (step: CanonicalPipelineStep) => {
    const existing = stageNodeIdByStep.get(step);
    if (existing) return existing;
    const id = `tl-stage-${step}`;
    stageNodeIdByStep.set(step, id);
    addNode({
      id,
      label: `${step} stage`,
      type: 'category',
      confidence: 0.64,
      status: stepIndexFor(step) <= currentStepIndex ? 'confirmed' : 'uncertain',
      radius: 7,
      revealedAtStep: stepIndexFor(step),
      sources: 1,
    });
    return id;
  };

  for (const entry of timelineEvents) {
    const event = entry?.event;
    if (!isScanEventLike(event)) continue;

    if (event.type === 'PIPELINE_STAGE') {
      const step = mapTimelineStageToStep(event.stage);
      telemetry.stages += 1;
      telemetry.lastStage = event.stage;
      const stageId = ensureStageNode(step);
      const payload = (event.payload ?? {}) as Record<string, unknown>;
      const chunks = readPayloadNumber(payload, [
        'chunks',
        'accepted_chunks',
        'acceptedChunks',
        'candidate_chunks',
        'candidateChunks',
        'total_chunks',
        'totalChunks',
        'chunk_count',
        'chunkCount',
        'segments',
      ]);
      if (chunks > telemetry.chunkCount) telemetry.chunkCount = chunks;

      const candidateChunks = readPayloadNumber(payload, [
        'candidate_chunks',
        'candidateChunks',
        'total_chunks',
        'totalChunks',
        'chunks',
      ]);
      if (candidateChunks > telemetry.candidateChunks) {
        telemetry.candidateChunks = candidateChunks;
      }

      const acceptedChunks = readPayloadNumber(payload, [
        'accepted_chunks',
        'acceptedChunks',
        'chunks',
      ]);
      if (acceptedChunks > telemetry.acceptedChunks) {
        telemetry.acceptedChunks = acceptedChunks;
      }

      const htmlBytes = readPayloadNumber(payload, ['bytes', 'html_bytes', 'htmlBytes'], NaN);
      if (Number.isFinite(htmlBytes)) telemetry.htmlBytes = htmlBytes;

      const domNodes = readPayloadNumber(
        payload,
        ['estimated_nodes', 'estimatedNodes', 'dom_nodes', 'domNodes'],
        NaN
      );
      if (Number.isFinite(domNodes)) telemetry.domNodes = domNodes;
      continue;
    }

    if (event.type === 'HTML_FETCHED') {
      telemetry.htmlBytes = event.bytes;
      const crawlNodeId = `tl-html-${Math.round(event.bytes / 1024)}`;
      addNode({
        id: crawlNodeId,
        label: `html ${Math.max(1, Math.round(event.bytes / 1024))}kb`,
        type: 'claim',
        confidence: 0.62,
        status: 'confirmed',
        radius: 5,
        revealedAtStep: stepIndexFor('crawl'),
        sources: 1,
      });
      addEdge({
        source: crawlNodeId,
        target: ensureStageNode('crawl'),
        strength: 0.52,
        revealedAtStep: stepIndexFor('crawl'),
      });
      continue;
    }

    if (event.type === 'DOM_PARSED') {
      telemetry.domNodes = event.nodes;
      const domNodeId = `tl-dom-${event.nodes}`;
      addNode({
        id: domNodeId,
        label: `dom nodes ${event.nodes}`,
        type: 'claim',
        confidence: 0.58,
        status: 'uncertain',
        radius: 5,
        revealedAtStep: stepIndexFor('extract'),
        sources: 1,
      });
      addEdge({
        source: domNodeId,
        target: ensureStageNode('extract'),
        strength: 0.48,
        revealedAtStep: stepIndexFor('extract'),
      });
      continue;
    }

    if (event.type === 'CITE_FOUND') {
      telemetry.cites += 1;
      if (telemetry.cites > 14) continue;
      const sourceLabel =
        normalizeToken(event.cite.evidence_key).replace(/\s+/g, '-') || 'evidence';
      const citeId = `tl-cite-${sourceLabel}-${telemetry.cites}`;
      addNode({
        id: citeId,
        label: `cite ${sourceLabel}`,
        type: 'query',
        confidence: Math.max(0.4, Math.min(1, event.cite.reliability_score ?? 0.72)),
        status: 'confirmed',
        radius: 6,
        revealedAtStep: stepIndexFor('extract'),
        sources: 1,
      });
      addEdge({
        source: citeId,
        target: ensureStageNode('extract'),
        strength: 0.66,
        revealedAtStep: stepIndexFor('extract'),
      });
      continue;
    }

    if (event.type === 'ENTITY_EXTRACTED') {
      telemetry.entities += 1;
      if (telemetry.entities > 14) continue;
      const entityId = `tl-entity-${normalizeToken(event.entity.name).replace(/\s+/g, '-') || telemetry.entities}`;
      addNode({
        id: entityId,
        label: event.entity.name,
        type: 'entity',
        confidence: Math.max(0.35, Math.min(1, event.entity.confidence || 0.55)),
        status: event.entity.confidence >= 0.68 ? 'confirmed' : 'uncertain',
        radius: 7,
        revealedAtStep: stepIndexFor('schema'),
        sources: 1,
      });
      addEdge({
        source: entityId,
        target: ensureStageNode('schema'),
        strength: 0.62,
        revealedAtStep: stepIndexFor('schema'),
      });
      continue;
    }
  }

  if (nodes.length === 0) {
    addNode({
      id: 'tl-heartbeat',
      label: 'crawl stream pending',
      type: 'entity',
      confidence: 0.32,
      status: 'pending',
      radius: 6,
      revealedAtStep: 0,
      sources: 0,
    });
  }

  return { nodes, edges, telemetry };
}

function buildTimelineCognitionData(
  activeUrl: string,
  timelineEvents: TimelineEvent[],
  scanStep: string,
  telemetry: LiveTelemetry,
  nodes: CognitionNode[],
  edges: CognitionEdge[]
): CognitionData {
  const commits = timelineEvents.map((entry, idx) => {
    const eventType = isScanEventLike(entry.event) ? entry.event.type : 'SCAN_EVENT';
    const label = buildTimelineFlash(entry.event) ?? eventType.toLowerCase().replace(/_/g, ' ');
    return {
      id: `timeline-commit-${entry.seq}`,
      stepIndex: idx,
      type:
        eventType === 'PIPELINE_STAGE'
          ? 'scan'
          : eventType === 'ENTITY_EXTRACTED'
            ? 'add'
            : 'extract',
      label,
      agent: 'timeline-stream',
      confidence: 0.6,
      relatedNodeIds: nodes.slice(0, 8).map((n) => n.id),
    } as const;
  });

  return {
    nodes,
    edges,
    commits,
    url: activeUrl,
    score: Math.max(
      0,
      Math.min(100, telemetry.entities * 5 + telemetry.cites * 3 + telemetry.stages * 2)
    ),
    analyzedAt: new Date().toISOString(),
  };
}

// ── URL validation (mirrors AnalyzePage) ─────────────────────────────────────

function isValidUrl(input: string): boolean {
  try {
    const normalized = input.startsWith('http') ? input : `https://${input}`;
    const u = new URL(normalized);
    const h = u.hostname.toLowerCase();
    if (
      h === 'localhost' ||
      h === '127.0.0.1' ||
      h === '0.0.0.0' ||
      /^10\./.test(h) ||
      /^192\.168\./.test(h) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(h)
    )
      return false;
    return !!h && h.includes('.');
  } catch {
    return false;
  }
}

// ── Idle screen ───────────────────────────────────────────────────────────────

interface IdleProps {
  onSubmit: (input: { kind: 'url'; url: string } | { kind: 'upload'; files: File[] }) => void;
  error: string | null;
  /** Whether to show a link back to the main dashboard */
  showBack?: boolean;
}

function IdleScreen({ onSubmit, error, showBack }: IdleProps) {
  const [searchParams] = useSearchParams();
  const requestedMode = searchParams.get('mode') === 'upload' ? 'upload' : 'url';
  const [value, setValue] = useState('');
  const [mode, setMode] = useState<'url' | 'upload'>(requestedMode);
  const [files, setFiles] = useState<File[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setMode(requestedMode);
  }, [requestedMode]);

  useEffect(() => {
    // Autofocus after mount transition
    const t = setTimeout(() => inputRef.current?.focus(), 320);
    return () => clearTimeout(t);
  }, []);

  const handlePasteUrl = useCallback(async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) setValue(text.trim());
    } catch {
      // Clipboard access may be unavailable until the workspace member grants permission.
    }
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'upload') {
      if (!files.length) return;
      onSubmit({ kind: 'upload', files });
      return;
    }

    const trimmed = value.trim();
    if (!trimmed || !isValidUrl(trimmed)) return;
    onSubmit({ kind: 'url', url: trimmed });
  };

  return (
    <motion.div
      key="idle"
      className="fixed inset-0 flex flex-col items-center justify-center"
      style={{ background: 'var(--shell-bg)', color: 'var(--text)' }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, scale: 0.97 }}
      transition={{ duration: 0.4 }}
    >
      {/* Escape, back to dashboard */}
      {showBack && (
        <div className="absolute top-4 right-5 z-10">
          <Link
            to="/app/overview"
            className="text-[10px] font-mono text-[color:var(--text-dim)] hover:text-[color:var(--text)] transition-colors"
          >
            ← dashboard
          </Link>
        </div>
      )}

      {/* Subtle grid background */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          backgroundImage:
            'linear-gradient(var(--shell-grid-line) 1px,transparent 1px),' +
            'linear-gradient(90deg,var(--shell-grid-line) 1px,transparent 1px)',
          backgroundSize: '48px 48px',
          opacity: 'var(--shell-grid-opacity)',
        }}
      />

      <div
        className="relative z-10 flex w-full max-w-xl flex-col items-center gap-8 px-6 py-10"
        style={{
          background: 'color-mix(in srgb, var(--bg-elevated) 82%, transparent)',
          border: '1px solid color-mix(in srgb, var(--border-bright) 58%, transparent)',
          borderRadius: '1.25rem',
          backdropFilter: 'blur(8px)',
        }}
      >
        {/* System label */}
        <div className="flex flex-col items-center gap-1 text-center">
          <div className="text-[11px] font-mono tracking-[0.22em] text-[color:var(--text-dim)] uppercase">
            AI Visibility Audit
          </div>
          <p className="text-[11px] text-white/45 font-mono">
            See exactly which AI engines cite you — and why they don&apos;t
          </p>
        </div>

        <div className="inline-flex rounded-md border border-white/15 overflow-hidden">
          <button
            type="button"
            onClick={() => setMode('url')}
            className={`px-3 py-1 text-[10px] font-mono tracking-wide ${mode === 'url' ? 'bg-white/15 text-white' : 'text-white/60 hover:text-white/85'}`}
          >
            URL
          </button>
          <button
            type="button"
            onClick={() => setMode('upload')}
            className={`px-3 py-1 text-[10px] font-mono tracking-wide ${mode === 'upload' ? 'bg-white/15 text-white' : 'text-white/60 hover:text-white/85'}`}
          >
            UPLOAD
          </button>
        </div>

        {/* Input */}
        <form onSubmit={handleSubmit} className="w-full flex flex-col items-center gap-3">
          {mode === 'url' ? (
            <>
              <label className="sr-only" htmlFor="cog-url-input">
                URL to analyze
              </label>
              <div className="relative w-full">
                <input
                  id="cog-url-input"
                  ref={inputRef}
                  type="text"
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  placeholder="paste url"
                  autoComplete="off"
                  spellCheck={false}
                  className="w-full bg-transparent border-0 border-b text-[color:var(--text)] text-2xl font-mono text-center py-3 pl-2 pr-24 outline-none placeholder:text-[color:var(--text-muted)] transition-colors"
                  style={{
                    borderBottomColor: 'color-mix(in srgb, var(--border-bright) 65%, transparent)',
                  }}
                  onFocus={(e) =>
                    (e.currentTarget.style.borderBottomColor =
                      'color-mix(in srgb, var(--signal) 45%, var(--border-bright))')
                  }
                  onBlur={(e) =>
                    (e.currentTarget.style.borderBottomColor =
                      'color-mix(in srgb, var(--border-bright) 65%, transparent)')
                  }
                />
                <button
                  type="button"
                  onClick={handlePasteUrl}
                  className="absolute right-0 top-1/2 inline-flex -translate-y-1/2 items-center gap-1 rounded-md px-2 py-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-white/45 transition hover:bg-white/10 hover:text-white"
                  title="Paste from clipboard"
                  aria-label="Paste URL from clipboard"
                >
                  <ClipboardPaste className="h-3.5 w-3.5" />
                  Paste
                </button>
              </div>
            </>
          ) : (
            <div className="w-full rounded-md border border-white/20 bg-white/5 p-4 text-center">
              <input
                type="file"
                multiple
                accept=".txt,.md,.markdown,.html,.htm,.pdf,.docx,.png,.jpg,.jpeg,.webp,.tif,.tiff,.bmp,.js,.jsx,.mjs,.cjs,.ts,.tsx,.py,.php,.css,.json"
                onChange={(e) => setFiles(Array.from(e.target.files || []))}
                aria-label="Upload documents or source files for analysis"
                title="Upload documents or source files for analysis"
                className="w-full text-xs text-white/70 file:mr-3 file:rounded file:border-0 file:bg-white/15 file:px-3 file:py-1.5 file:text-white"
              />
              <p className="mt-2 text-[10px] font-mono text-white/55">
                Upload docs or source files to run OCR/parse-backed audit flow.
              </p>
            </div>
          )}

          <button
            type="submit"
            disabled={mode === 'url' ? !value.trim() || !isValidUrl(value) : files.length === 0}
            className="mt-2 text-[12px] font-mono text-white/70 hover:text-white disabled:text-white/25 disabled:cursor-not-allowed border border-white/25 hover:border-white/45 disabled:border-white/10 px-5 py-1.5 transition-all duration-150"
          >
            {mode === 'url' ? '[ analyze ]' : '[ upload + analyze ]'}
          </button>
        </form>

        {/* Error */}
        {error && (
          <p className="text-[11px] font-mono text-[color:var(--red)] text-center max-w-sm">
            {error}
          </p>
        )}

        {/* Score hint */}
        <p className="text-[10px] font-mono text-white/30 text-center">
          schema · content · trust · citations · authority · technical · entity · 7 weighted
          dimensions · scored out of 100
        </p>
        <p className="text-[9px] font-mono text-white/18 text-center -mt-5">
          NIST RMF profiling · forensic evidence ledger
        </p>
      </div>
    </motion.div>
  );
}

// ── Cognition overlay ─────────────────────────────────────────────────────────

interface CognitionOverlayProps {
  scanning: boolean;
  scanStep: string;
  progressPercent: number;
  result: AnalysisResponse | null;
  activeUrl?: string;
  progressArtifacts?: {
    title?: string;
    metaDescription?: string | null;
    canonical?: string | null;
    lang?: string | null;
    robots?: {
      fetched: boolean;
      present: boolean;
      userAgents: string[];
      disallow: string[];
      allow: string[];
      sitemapUrls: string[];
      aiBotsAllowed: string[];
    };
    sitemap?: {
      fetched: boolean;
      present: boolean;
      candidateCount: number;
      selectedCount: number;
      selectedPaths: string[];
    };
    llmsTxt?: {
      fetched: boolean;
      present: boolean;
      title?: string;
      description?: string;
      sectionCount: number;
      hasEntityInfo: boolean;
      hasCanonicalPages: boolean;
      hasQA: boolean;
      sections: string[];
    };
    structuredData?: {
      itemCount: number;
      schemaTypes: string[];
      hasOrganization: boolean;
      hasWebSite: boolean;
      hasWebPage: boolean;
      hasFAQPage: boolean;
    };
    evidence?: {
      count: number;
      contradictions: number;
      topItems: Array<{
        key: string;
        label: string;
        status: string;
        confidence: number;
      }>;
    };
    pageChecks?: Array<{
      path: string;
      status: string;
      score?: number;
      reason?: string;
    }>;
    security?: {
      ok: boolean;
      checks: Record<string, unknown>;
    };
    artifactEvents?: Array<{
      artifact: string;
      value: string;
      source: string;
      confidence: number;
      assessment: string;
    }>;
    retrievalState?: {
      discovery: number;
      extraction: number;
      trust: number;
      entity: number;
      citation: number;
      conflict: number;
      crawlerAccessibility: number;
      llmInterpretability: number;
      citationProbability: number;
    };
    summary?: string[];
    score?: number;
  };
  onReset: () => void;
  onExitReplay?: () => void;
  timelineScanId?: string | null;
  timelineEvents: TimelineEvent[];
}

type ActionMode = 'all' | 'content' | 'citation' | 'extractability';

function CognitionOverlay({
  scanning,
  scanStep,
  progressPercent,
  result,
  activeUrl,
  progressArtifacts,
  onReset,
  onExitReplay,
  timelineScanId,
  timelineEvents,
}: CognitionOverlayProps) {
  const hasResult = hasValidAnalysisResult(result);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [cognData, setCognData] = useState<CognitionData | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [replayMode, setLocalReplayMode] = useState<ReplayMode>('LIVE');
  const normalizedScanStep = useMemo(() => normalizeScanStep(scanStep), [scanStep]);
  const liveTimeline = useMemo(
    () => buildLiveTimelineGraph(timelineEvents, normalizedScanStep),
    [timelineEvents, normalizedScanStep]
  );
  const scanFlashes = useMemo(() => {
    const fromTimeline = timelineEvents
      .slice(-24)
      .map((entry) => buildTimelineFlash(entry?.event))
      .filter((line): line is string => !!line);

    const unique: string[] = [];
    const seen = new Set<string>();
    for (const line of fromTimeline) {
      if (seen.has(line)) continue;
      seen.add(line);
      unique.push(line);
    }

    if (unique.length > 0) return unique.slice(-8);

    return [
      `Stage advanced: ${normalizedScanStep.replace(/_/g, ' ')}`,
      'Collecting crawl and extractability evidence',
      'Resolving entity and citation confidence signals',
    ];
  }, [timelineEvents, normalizedScanStep]);
  const [flashIndex, setFlashIndex] = useState(0);
  const activeFlash = scanFlashes[flashIndex % Math.max(scanFlashes.length, 1)] || '';

  // Stage-primary desktop layout: user can select a stage to inspect
  const [selectedStage, setSelectedStage] = useState<ScanStage>(
    pipelineStepToStage(normalizedScanStep)
  );
  const [showStableNodes, setShowStableNodes] = useState(false);
  const [actionMode, setActionMode] = useState<ActionMode>('all');
  const scannedUrl = useMemo(
    () =>
      (
        result?.analysis_integrity?.normalized_target_url ??
        activeUrl ??
        result?.url ??
        (result as any)?.inputUrl ??
        (result as any)?.finalUrl ??
        searchParams.get('url') ??
        ''
      ).trim(),
    [result, activeUrl, searchParams]
  );
  const scannedHost = useMemo(() => safeHostname(scannedUrl), [scannedUrl]);

  // Follow active pipeline stage until user overrides
  const userOverrodeStageRef = useRef(false);
  useEffect(() => {
    if (!scanning || !!result) return;
    if (scanFlashes.length <= 1) return;

    let cancelled = false;
    let timeoutId: number | null = null;

    const rotate = () => {
      if (cancelled) return;
      setFlashIndex((prev) => (prev + 1) % scanFlashes.length);
      const nextDelay = document.hidden ? 4200 : 2600;
      timeoutId = window.setTimeout(rotate, nextDelay);
    };

    timeoutId = window.setTimeout(rotate, 2600);

    return () => {
      cancelled = true;
      if (timeoutId !== null) window.clearTimeout(timeoutId);
    };
  }, [scanning, result, scanFlashes]);

  useEffect(() => {
    if (!userOverrodeStageRef.current) {
      setSelectedStage(pipelineStepToStage(normalizedScanStep));
    }
  }, [normalizedScanStep]);
  // When scan completes, unlock override so stage auto-advances to 'score'
  useEffect(() => {
    if (result) {
      userOverrodeStageRef.current = false;
      setSelectedStage('score');
    }
  }, [result]);

  const handleStageSelect = useCallback((stage: ScanStage) => {
    userOverrodeStageRef.current = true;
    setSelectedStage(stage);
  }, []);

  const loadCommits = useReplayStore((s) => s.loadCommits);
  const cursorSeq = useReplayStore((s) => s.cursor?.seq ?? 0);
  const maxSeq = useReplayStore((s) => s.maxSeq);
  const storeReset = useReplayStore((s) => s.reset);

  // Track last synced step to avoid redundant store writes
  const syncedStepRef = useRef<string>('');
  const syncedTimelineSeqRef = useRef<number>(-1);
  const syncedResultRef = useRef<string>('');

  // ── Sync local mode state from engine singleton ────────────────────────────
  useEffect(() => {
    return onReplayModeChange((m) => setLocalReplayMode(m));
  }, []);

  // ── Auto-detect LIVE vs REPLAY from cursor position ───────────────────────
  // If user drags scrubber below maxSeq → enter REPLAY; reach maxSeq → LIVE.
  useEffect(() => {
    if (maxSeq === 0) return;
    const derived: ReplayMode = cursorSeq < maxSeq ? 'REPLAY' : 'LIVE';
    setReplayMode(derived);
  }, [cursorSeq, maxSeq]);

  // ── Scanning phase: populate store + set live graph from placeholder data ──
  useEffect(() => {
    if (!scanning || result) return;
    const latestTimelineSeq = timelineEvents[timelineEvents.length - 1]?.seq ?? -1;
    if (
      normalizedScanStep === syncedStepRef.current &&
      latestTimelineSeq === syncedTimelineSeqRef.current
    ) {
      return;
    }
    syncedStepRef.current = normalizedScanStep;
    syncedTimelineSeqRef.current = latestTimelineSeq;

    graphEventBus.emit('step', normalizedScanStep);

    const timelineDrivenData = buildTimelineCognitionData(
      scannedUrl,
      timelineEvents,
      normalizedScanStep,
      liveTimeline.telemetry,
      liveTimeline.nodes,
      liveTimeline.edges
    );
    setCognData(timelineDrivenData);

    // Load engine with live timeline data from scan response stream
    replayEngine.load(timelineDrivenData);

    const nodes = buildScanReplayNodes(timelineDrivenData.commits);
    loadCommits('scanning', nodes, {});
    // LIVE mode: advance cursor only if not in REPLAY
    if (replayMode === 'LIVE') {
      useReplayStore.getState().setCursorSeq(lastSeqOrZero(nodes));
    }
  }, [
    scanning,
    normalizedScanStep,
    result,
    loadCommits,
    replayMode,
    timelineEvents,
    liveTimeline,
    scannedUrl,
  ]);

  // ── Complete phase: populate engine + store with real analysis data ────────
  useEffect(() => {
    if (!result) return;
    const cacheKey = result.analyzed_at + result.url;
    if (cacheKey === syncedResultRef.current) return;
    syncedResultRef.current = cacheKey;

    const data = buildCognitionData(result);
    setCognData(data);

    // Load deterministic engine, builds all snapshots O(n)
    replayEngine.load(data);

    const { commitNodes, diffs } = buildReplayData(data);
    loadCommits(result.url, commitNodes, diffs);
    // Always advance to end on completion (LIVE init position)
    useReplayStore.getState().setCursorSeq(lastSeqOrZero(commitNodes));
    setReplayMode('LIVE');

    graphEventBus.emit('complete', result);
  }, [result, loadCommits]);

  // ── Clean up engine + store + bus on unmount ──────────────────────────────
  useEffect(() => {
    return () => {
      storeReset();
      graphEventBus.emit('reset', undefined);
      setReplayMode('LIVE');
    };
  }, [storeReset]);

  // ── Deterministic state projection via ReplayEngine ───────────────────────
  // resolve(cursorSeq) → ScanState checkpoint + forward replay.
  // O(SNAPSHOT_INTERVAL=50) max regardless of total commit count.
  // Falls back to simple revealedAtStep filter if engine not yet loaded.
  const projectedState = useMemo(() => {
    if (replayEngine.isLoaded()) {
      return replayEngine.resolve(cursorSeq);
    }
    // Pre-load fallback (scanning placeholder, engine not ready yet)
    return null;
  }, [cursorSeq]);

  const visibleNodes = useMemo(() => {
    if (projectedState) return [...projectedState.nodes.values()];
    return cognData?.nodes.filter((n) => n.revealedAtStep <= cursorSeq) ?? [];
  }, [projectedState, cognData, cursorSeq]);

  const visibleEdges = useMemo(() => {
    if (projectedState) return projectedState.edges;
    return cognData?.edges.filter((e) => e.revealedAtStep <= cursorSeq) ?? [];
  }, [projectedState, cognData, cursorSeq]);

  const trustFocusTokens = useMemo(() => {
    if (!result) return ['trust', 'authority', 'security', 'https', 'entity'];

    const rubricTrust = (result.strict_rubric?.gates ?? [])
      .filter((g) => /trust|security|author|https|crawl|reliability/i.test(`${g.id} ${g.label}`))
      .map((g) => ({ token: g.label, deficit: Math.max(0, 100 - g.score_0_100) }));

    const presence = result.answer_presence;
    const presenceSignals = [
      {
        token: 'authority',
        deficit: Math.max(0, 100 - (presence?.authority_alignment_score ?? 100)),
      },
      { token: 'entity', deficit: Math.max(0, 100 - (presence?.entity_clarity_score ?? 100)) },
      { token: 'citation', deficit: Math.max(0, 100 - (presence?.citation_coverage_score ?? 100)) },
    ];

    return [...rubricTrust, ...presenceSignals]
      .sort((a, b) => b.deficit - a.deficit)
      .slice(0, 5)
      .map((x) => x.token)
      .concat(['trust', 'authority', 'security', 'https']);
  }, [result]);

  const scoreFocusTokens = useMemo(() => {
    if (!result) return ['score', 'category', 'issue'];

    const gradeSignals = (result.category_grades ?? []).map((g) => ({
      token: g.label,
      deficit: Math.max(0, 100 - g.score),
    }));

    const presence = result.answer_presence;
    const presenceSignals = [
      {
        token: 'citation coverage',
        deficit: Math.max(0, 100 - (presence?.citation_coverage_score ?? 100)),
      },
      {
        token: 'authority alignment',
        deficit: Math.max(0, 100 - (presence?.authority_alignment_score ?? 100)),
      },
      {
        token: 'entity clarity',
        deficit: Math.max(0, 100 - (presence?.entity_clarity_score ?? 100)),
      },
    ];

    return [...gradeSignals, ...presenceSignals]
      .sort((a, b) => b.deficit - a.deficit)
      .slice(0, 6)
      .map((x) => x.token)
      .concat(['score', 'issue', 'gap']);
  }, [result]);

  const stageFilteredNodeIds = useMemo(() => {
    const matchesStage = (node: (typeof visibleNodes)[number]) => {
      switch (selectedStage as string) {
        case 'conflict':
          return (
            node.status === 'conflict' ||
            node.status === 'uncertain' ||
            node.type === 'issue' ||
            node.type === 'gap'
          );
        case 'trust':
          return (
            nodeMatchesAnyToken(node.label, trustFocusTokens) ||
            ((node.type === 'entity' || node.type === 'category') && node.confidence >= 0.6) ||
            node.status === 'conflict'
          );
        case 'score':
          return (
            node.type === 'category' ||
            node.type === 'issue' ||
            node.type === 'gap' ||
            nodeMatchesAnyToken(node.label, scoreFocusTokens)
          );
        case 'schema':
          return /schema|json|markup/i.test(node.label) || node.type === 'issue';
        case 'extract':
          return (
            node.type === 'entity' ||
            node.type === 'claim' ||
            node.type === 'keyword' ||
            node.type === 'query' ||
            node.type === 'gap'
          );
        case 'fetch':
          return node.type === 'entity' || node.type === 'category' || node.type === 'issue';
        case 'resolve':
        default:
          return true;
      }
    };

    const ids = new Set<string>();
    for (const node of visibleNodes) {
      const keepByStage = matchesStage(node);
      const hideStable = !!result && !showStableNodes && node.status === 'confirmed';
      const keepSelected = node.id === selectedNodeId;
      if ((keepByStage && !hideStable) || keepSelected) {
        ids.add(node.id);
      }
    }

    if (ids.size === 0) {
      for (const node of visibleNodes) ids.add(node.id);
    }

    return ids;
  }, [
    visibleNodes,
    selectedStage,
    result,
    showStableNodes,
    selectedNodeId,
    trustFocusTokens,
    scoreFocusTokens,
  ]);

  const focusedNodes = useMemo(() => {
    const filtered = visibleNodes.filter((n) => stageFilteredNodeIds.has(n.id));
    if (filtered.length > 0) return filtered;
    if (scanning && !result) {
      return [
        {
          id: 'scan-heartbeat',
          label: 'crawl stream pending',
          type: 'entity',
          confidence: 0.3,
          status: 'pending',
          radius: 6,
          revealedAtStep: 0,
          sources: 0,
        } as CognitionNode,
      ];
    }
    return filtered;
  }, [visibleNodes, stageFilteredNodeIds, scanning, result]);

  const focusedEdges = useMemo(
    () =>
      visibleEdges.filter(
        (e) => stageFilteredNodeIds.has(e.source) && stageFilteredNodeIds.has(e.target)
      ),
    [visibleEdges, stageFilteredNodeIds]
  );

  const conflictCount = useMemo(
    () => visibleNodes.filter((n) => n.status === 'conflict').length,
    [visibleNodes]
  );
  const uncertainCount = useMemo(
    () => visibleNodes.filter((n) => n.status === 'uncertain').length,
    [visibleNodes]
  );

  const weakAuthority = useMemo(() => {
    const authorityFromPresence = (result?.answer_presence?.authority_alignment_score ?? 100) < 60;
    const authorityFromGrades =
      (result?.category_grades ?? []).find((g) => /authority|trust/i.test(g.label))?.score ?? 100;
    return authorityFromPresence || authorityFromGrades < 60;
  }, [result]);

  const missingCoverage = useMemo(() => {
    const coverage = result?.answer_presence?.citation_coverage_score;
    const gaps = result?.answer_presence?.gaps?.length ?? 0;
    if (coverage == null) return gaps > 0;
    return coverage < 60 || gaps > 0;
  }, [result]);

  const primaryIssueNode = useMemo(() => {
    const pool = visibleNodes.filter(
      (n) =>
        n.status === 'conflict' ||
        n.status === 'uncertain' ||
        n.type === 'issue' ||
        n.type === 'gap'
    );
    if (pool.length === 0) return visibleNodes[0] ?? null;
    return pool.sort((a, b) => a.confidence - b.confidence)[0] ?? null;
  }, [visibleNodes]);

  const selectedNode = useMemo(
    () => visibleNodes.find((n) => n.id === selectedNodeId) ?? null,
    [visibleNodes, selectedNodeId]
  );

  const issueNode = selectedNode ?? primaryIssueNode;

  const matchedRecommendation = useMemo(() => {
    if (!issueNode || !result) return null;
    if (issueNode.type !== 'issue' && issueNode.type !== 'gap') return null;

    const nodeLabel = normalizeToken(issueNode.label.replace(/^Missing evidence for:\s*/i, ''));
    if (!nodeLabel) return null;

    return (
      (result.recommendations ?? []).find((r) => {
        const title = normalizeToken(r.title || '');
        if (!title) return false;
        return title.includes(nodeLabel) || nodeLabel.includes(title);
      }) ?? null
    );
  }, [issueNode, result]);

  const issueEvidenceLines = useMemo(() => {
    if (!issueNode || !result) return [] as string[];

    const lines: string[] = [];
    const targetUrl = result.analysis_integrity?.normalized_target_url || result.url;
    if (targetUrl) lines.push(`target: ${targetUrl}`);

    if (matchedRecommendation?.brag_id) {
      lines.push(`brag_id: ${matchedRecommendation.brag_id}`);
    }

    if (
      Array.isArray(matchedRecommendation?.evidence_ids) &&
      matchedRecommendation.evidence_ids.length > 0
    ) {
      lines.push(`evidence_ids: ${matchedRecommendation.evidence_ids.slice(0, 4).join(', ')}`);
    }

    if (issueNode.type === 'gap' && /missing evidence/i.test(issueNode.label)) {
      lines.push('evidence_status: missing_binding');
    }

    if (lines.length === 1) {
      lines.push('evidence_status: no explicit recommendation evidence bound to this node');
    }

    return lines;
  }, [issueNode, result, matchedRecommendation]);

  const nodeConflictCount = useCallback(
    (nodeId: string): number => {
      let count = 0;
      for (const e of visibleEdges) {
        const linkedId = e.source === nodeId ? e.target : e.target === nodeId ? e.source : null;
        if (!linkedId) continue;
        const linked = visibleNodes.find((n) => n.id === linkedId);
        if (linked?.status === 'conflict') count++;
      }
      return count;
    },
    [visibleEdges, visibleNodes]
  );

  const nodeFixPath = useCallback(
    (node: NonNullable<typeof issueNode>) => {
      const rec = (result?.recommendations ?? []).find((r) => {
        const nodeLabel = normalizeToken(node.label.replace(/^Missing evidence for:\s*/i, ''));
        const recTitle = normalizeToken(r.title || '');
        if (!nodeLabel || !recTitle) return false;
        return nodeLabel.includes(recTitle) || recTitle.includes(nodeLabel);
      });

      if (rec?.description) {
        return [
          rec.title,
          rec.description,
          (Array.isArray(rec.evidence_ids) && rec.evidence_ids.length > 0) ||
          (typeof rec.brag_id === 'string' && rec.brag_id.length > 0)
            ? 'Evidence binding present. Apply fix and re-scan same URL for attributable delta.'
            : 'Recommendation is missing evidence binding. Attach evidence_ids or brag_id before actioning.',
          rec.category
            ? `Re-test ${rec.category.toLowerCase()} after applying fix`
            : 'Re-scan to verify evidence change',
        ];
      }

      if (node.type === 'gap' && /missing evidence/i.test(node.label)) {
        return [
          'Bind this finding to evidence before execution',
          'Ensure recommendation includes evidence_ids and/or brag_id from the current scan ledger',
          'Re-run scan on the same canonical URL and verify the finding is now evidence-backed',
        ];
      }

      if (node.type === 'entity') {
        return [
          'Update homepage H1 to one canonical positioning statement',
          'Align meta description and Organization schema with the same wording',
          'Reinforce that statement in three supporting pages',
        ];
      }

      if (node.type === 'category' && /schema|json/i.test(node.label)) {
        return [
          'Add or repair JSON-LD blocks for primary entity pages',
          'Validate schema output against required properties',
          'Re-scan and verify citation coverage lift',
        ];
      }

      return [
        'Unify conflicting claims across key pages',
        'Back claims with structured evidence and source citations',
        'Re-run analysis and verify conflict count reduction',
      ];
    },
    [issueNode, result]
  );

  const actionableItems = useMemo(() => {
    if (!result)
      return [] as Array<{
        mode: Exclude<ActionMode, 'all'>;
        source: 'recommendation' | 'gap';
        title: string;
        detail: string;
        priority?: string;
        difficulty?: string;
        evidenceBound?: boolean;
      }>;

    const modeForText = (text: string): Exclude<ActionMode, 'all'> => {
      const t = normalizeToken(text);
      if (
        /extract|crawl|index|render|javascript|robots|headers|speed|core web|fetch|technical/.test(
          t
        )
      ) {
        return 'extractability';
      }
      if (/citation|evidence|entity|authority|trust|schema|source|ledger/.test(t)) {
        return 'citation';
      }
      return 'content';
    };

    const fromRecommendations = (result.recommendations ?? []).map((r) => {
      const text = `${r.category} ${r.title} ${r.description} ${r.implementation}`;
      return {
        mode: modeForText(text),
        source: 'recommendation' as const,
        title: r.title,
        detail: r.description || r.implementation || r.impact,
        priority: r.priority,
        difficulty: r.difficulty,
        evidenceBound:
          (Array.isArray(r.evidence_ids) && r.evidence_ids.length > 0) ||
          (typeof r.brag_id === 'string' && r.brag_id.length > 0),
      };
    });

    const fromGaps = (result.answer_presence?.gaps ?? []).map((g) => {
      const text = `${g.type} ${g.description} ${g.action}`;
      const mode: Exclude<ActionMode, 'all'> =
        g.type === 'content'
          ? 'content'
          : g.type === 'citation' || g.type === 'authority' || g.type === 'entity_clarity'
            ? 'citation'
            : modeForText(text);
      return {
        mode,
        source: 'gap' as const,
        title: g.description,
        detail: g.action,
        priority: 'high',
        evidenceBound: true,
      };
    });

    return [...fromGaps, ...fromRecommendations];
  }, [result]);

  const actionCounts = useMemo(
    () => ({
      all: actionableItems.length,
      content: actionableItems.filter((i) => i.mode === 'content').length,
      citation: actionableItems.filter((i) => i.mode === 'citation').length,
      extractability: actionableItems.filter((i) => i.mode === 'extractability').length,
    }),
    [actionableItems]
  );

  const filteredActions = useMemo(() => {
    if (actionMode === 'all') return actionableItems;
    return actionableItems.filter((item) => item.mode === actionMode);
  }, [actionMode, actionableItems]);

  const readinessSnapshot = useMemo(() => {
    const p = result?.answer_presence;
    if (!p) {
      return {
        citationCoverage: null as number | null,
        entityClarity: null as number | null,
        authorityAlign: null as number | null,
      };
    }
    return {
      citationCoverage: p.citation_coverage_score,
      entityClarity: p.entity_clarity_score,
      authorityAlign: p.authority_alignment_score,
    };
  }, [result]);

  // Conflicts derived from engine state (shown in graph overlay)
  const conflicts = projectedState?.conflicts ?? [];

  const handleNodeClick = useCallback(
    (id: string) => setSelectedNodeId((prev) => (prev === id ? null : id)),
    []
  );

  const score = result?.visibility_score;

  // Keyboard escape for replay mode: return to results tab when available.
  useEffect(() => {
    if (!result || !onExitReplay) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onExitReplay();
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [result, onExitReplay]);

  // Center panel: entity graph
  const graphSlot = (
    <div className="relative w-full h-full">
      <LocalPanelErrorBoundary
        fallback={
          <div className="absolute inset-0 z-10 grid place-items-center bg-slate-950/55 px-6 text-center">
            <p className="max-w-xl text-sm text-slate-200/90">
              Live crawl visualization is temporarily unavailable. The scan form and audit results
              are still available.
            </p>
          </div>
        }
      >
        <CytoscapeGraph
          nodes={focusedNodes}
          edges={focusedEdges}
          selectedNodeId={selectedNodeId}
          onNodeHover={setHoveredNodeId}
          onNodeClick={handleNodeClick}
        />
      </LocalPanelErrorBoundary>

      {/* Narrative-first overlay */}
      <div
        className="fl-graph__overlay-tl font-mono"
        style={{ color: 'rgba(241,245,249,0.94)', pointerEvents: 'auto', maxWidth: 440 }}
      >
        {result ? (
          <div
            className="rounded-md border px-3 py-2"
            style={{
              borderColor: 'rgba(148,163,184,0.35)',
              background: 'linear-gradient(145deg, rgba(3,12,24,0.9), rgba(10,24,42,0.86))',
              boxShadow: '0 12px 28px rgba(2,6,23,0.45)',
              backdropFilter: 'blur(4px)',
            }}
          >
            <div className="text-[10px] tracking-widest uppercase text-white/40">
              Decision Surface
            </div>
            <div className="mt-1 text-[12px] text-white/90">
              Your visibility is{' '}
              <span style={{ color: score != null ? scoreColor(score) : '#888' }}>
                {score != null ? visibilityLabel(score) : 'UNKNOWN'}
              </span>{' '}
              because:
            </div>
            <ul className="mt-1 text-[11px] space-y-1 text-white/80">
              <li>- {conflictCount} conflicting claims detected</li>
              <li>
                - {weakAuthority ? 'weak entity authority signals' : 'authority signals are stable'}
              </li>
              <li>
                - {missingCoverage ? 'missing citation coverage' : 'citation coverage is holding'}
              </li>
            </ul>
            <div className="mt-2 text-[10px] text-white/45">
              score {score ?? '–'} · focused {focusedNodes.length} / {visibleNodes.length} nodes
            </div>
          </div>
        ) : (
          <>
            <span style={{ color: 'rgba(255,255,255,0.15)' }}>status:</span>{' '}
            <span style={{ color: 'var(--signal)' }}>{scanStep}…</span>
          </>
        )}
      </div>

      {scanning && (
        <div
          className="absolute left-3 top-24 rounded-md border px-3 py-2 font-mono"
          style={{
            borderColor: 'rgba(0,230,184,0.35)',
            background: 'rgba(2,18,28,0.72)',
            color: 'rgba(224,242,254,0.92)',
            zIndex: 11,
            maxWidth: 360,
          }}
        >
          <div className="text-[10px] tracking-wide uppercase text-cyan-200/75">
            How AiVIS reads this URL before scoring it
          </div>
          <div className="mt-1 text-[11px] text-cyan-100/90">
            URL scanned: {scannedUrl || 'No URL selected yet. Enter a URL to begin a scan.'}
          </div>
          {scannedHost && (
            <div className="mt-0.5 text-[10px] text-cyan-100/70">Host: {scannedHost}</div>
          )}
          <div className="mt-0.5 text-[10px] text-cyan-100/70">
            This page appears to be:{' '}
            {(result as unknown as { page_signals?: { title?: string } } | null)?.page_signals
              ?.title || 'still collecting enough crawl evidence to identify the page'}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-1 text-[10px] text-cyan-100/85">
            <div>HTTP: {formatMetric((result as any)?.technical_signals?.status_code)}</div>
            <div>
              Fetch: {formatMetric((result as any)?.technical_signals?.response_time_ms)} ms
            </div>
            <div>
              HTML:{' '}
              {formatBytes(
                liveTimeline.telemetry.htmlBytes ??
                  (result as any)?.htmlBytes ??
                  (result as any)?.html_size
              )}
            </div>
            <div>
              DOM:{' '}
              {formatMetric(
                liveTimeline.telemetry.domNodes ??
                  (result as any)?.domNodes ??
                  (result as any)?.dom_node_count
              )}
            </div>
            <div>
              Words:{' '}
              {formatMetric(
                (result as any)?.page_signals?.word_count ??
                  (result as any)?.content_analysis?.word_count
              )}
            </div>
            <div>
              Chunks:{' '}
              {formatMetric(
                liveTimeline.telemetry.acceptedChunks > 0
                  ? liveTimeline.telemetry.acceptedChunks
                  : Array.isArray((result as any)?.visibility_candidates)
                    ? (result as any).visibility_candidates.length
                    : null
              )}
              /
              {formatMetric(
                liveTimeline.telemetry.candidateChunks > 0
                  ? liveTimeline.telemetry.candidateChunks
                  : liveTimeline.telemetry.chunkCount > 0
                    ? liveTimeline.telemetry.chunkCount
                    : Array.isArray((result as any)?.citable_blocks)
                      ? (result as any).citable_blocks.length
                      : null
              )}
            </div>
            <div>
              H1/H2/H3:{' '}
              {formatMetric(
                (result as any)?.content_analysis?.headings?.h1 ??
                  ((result as any)?.page_signals?.h1 ? 1 : undefined)
              )}
              /
              {formatMetric(
                (result as any)?.content_analysis?.headings?.h2 ??
                  (result as any)?.page_signals?.h2_count
              )}
              /{formatMetric((result as any)?.content_analysis?.headings?.h3)}
            </div>
            <div>Images: {formatMetric((result as any)?.technical_signals?.image_count)}</div>
            <div>Scripts: {formatMetric((result as any)?.script_count)}</div>
            <div>
              Internal links:{' '}
              {formatMetric((result as any)?.links?.internal ?? (result as any)?.internal_links)}
            </div>
            <div>
              External links:{' '}
              {formatMetric((result as any)?.links?.external ?? (result as any)?.external_links)}
            </div>
            <div>Schema blocks: {formatMetric((result as any)?.schema_markup?.json_ld_count)}</div>
            <div>
              Canonical:{' '}
              {(result as any)?.canonical || (result as any)?.canonical_url || 'not detected'}
            </div>
            <div>
              OG/Twitter: {(result as any)?.rich_results?.signals?.has_open_graph ? 'OG' : 'no OG'}{' '}
              ·{' '}
              {(result as any)?.rich_results?.signals?.has_twitter_cards ? 'Twitter' : 'no Twitter'}
            </div>
            <div>
              Robots:{' '}
              {Array.isArray((result as any)?.headers?.robots)
                ? (result as any).headers.robots.join(', ')
                : 'unavailable'}
            </div>
          </div>
          <div className="mt-0.5 text-[9px] leading-relaxed text-cyan-100/55">
            accepted = passed reliability gate
            <br />
            candidate = extracted before filtering
          </div>
          <div className="mt-0.5 text-[10px] text-cyan-100/60">
            stage {liveTimeline.telemetry.lastStage?.replace(/_/g, ' ') || normalizedScanStep}
          </div>
          <div className="mt-0.5 text-[10px] text-cyan-100/75">
            cites {liveTimeline.telemetry.cites > 0 ? liveTimeline.telemetry.cites : 'collecting'} ·
            entities{' '}
            {liveTimeline.telemetry.entities > 0 ? liveTimeline.telemetry.entities : 'collecting'} ·
            events {timelineEvents.length > 0 ? timelineEvents.length : 'collecting'}
          </div>
          <div className="mt-1 text-[10px] text-cyan-100/75 font-mono min-h-[16px]">
            {activeFlash}
            <span className="ml-0.5 animate-pulse">▋</span>
          </div>
          {progressArtifacts && (
            <div className="mt-3 rounded-md border border-cyan-400/15 bg-cyan-400/5 p-2 text-[10px] leading-relaxed text-cyan-50/85">
              <div className="uppercase tracking-[0.18em] text-cyan-200/70">Live evidence</div>
              <div className="mt-1 space-y-1">
                <div>
                  <span className="text-cyan-200/70">Title:</span>{' '}
                  {progressArtifacts.title || 'missing'}
                </div>
                <div>
                  <span className="text-cyan-200/70">Description:</span>{' '}
                  {progressArtifacts.metaDescription || 'missing'}
                </div>
                <div>
                  <span className="text-cyan-200/70">Robots:</span>{' '}
                  {progressArtifacts.robots?.present ? 'present' : 'missing'} · sitemap refs{' '}
                  {progressArtifacts.robots?.sitemapUrls.length || 0}
                </div>
                <div>
                  <span className="text-cyan-200/70">LLMs:</span>{' '}
                  {progressArtifacts.llmsTxt?.present ? 'present' : 'missing'} · sections{' '}
                  {progressArtifacts.llmsTxt?.sectionCount || 0}
                </div>
                <div>
                  <span className="text-cyan-200/70">Schema:</span>{' '}
                  {progressArtifacts.structuredData?.itemCount || 0} items · org{' '}
                  {progressArtifacts.structuredData?.hasOrganization ? 'yes' : 'no'} · faq{' '}
                  {progressArtifacts.structuredData?.hasFAQPage ? 'yes' : 'no'}
                </div>
                <div>
                  <span className="text-cyan-200/70">Evidence:</span>{' '}
                  {progressArtifacts.evidence?.count || 0} items · contradictions{' '}
                  {progressArtifacts.evidence?.contradictions || 0}
                </div>
                <div>
                  <span className="text-cyan-200/70">Security:</span>{' '}
                  {progressArtifacts.security
                    ? progressArtifacts.security.ok
                      ? 'pass'
                      : 'fail'
                    : 'pending'}
                </div>
              </div>
              {Array.isArray(progressArtifacts.artifactEvents) &&
                progressArtifacts.artifactEvents.length > 0 && (
                  <div className="mt-2 space-y-1 border-t border-cyan-300/15 pt-2">
                    {progressArtifacts.artifactEvents.slice(0, 4).map((evt) => (
                      <div
                        key={`${evt.artifact}-${evt.source}`}
                        className="rounded border border-cyan-200/10 bg-[#041521] px-2 py-1"
                      >
                        <div className="text-cyan-100/90">
                          {evt.artifact}: {evt.value}
                        </div>
                        <div className="text-cyan-200/60">
                          src {evt.source} · conf {Math.round((evt.confidence || 0) * 100)}% ·{' '}
                          {evt.assessment}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              {progressArtifacts.retrievalState &&
                (() => {
                  const rs = progressArtifacts.retrievalState!;
                  const dims: [string, number][] = [
                    ['discovery', rs.discovery],
                    ['extraction', rs.extraction],
                    ['trust', rs.trust],
                    ['entity', rs.entity],
                    ['citation', rs.citation],
                    ['conflict', rs.conflict],
                    ['crawler', rs.crawlerAccessibility],
                    ['llm-interp', rs.llmInterpretability],
                    ['cite-prob', rs.citationProbability],
                  ];
                  return (
                    <div className="mt-2 border-t border-cyan-300/15 pt-2">
                      <div className="mb-1 uppercase tracking-[0.18em] text-cyan-200/60 text-[9px]">
                        Retrieval state Δ
                      </div>
                      <div className="grid grid-cols-3 gap-x-2 gap-y-0.5">
                        {dims.map(([label, val]) => {
                          const pct = Math.round((val ?? 0) * 100);
                          const color =
                            pct >= 70
                              ? 'text-emerald-300/80'
                              : pct >= 40
                                ? 'text-amber-300/80'
                                : 'text-rose-400/80';
                          return (
                            <div key={label} className="flex items-center justify-between gap-1">
                              <span className="text-cyan-200/60 truncate">{label}</span>
                              <span className={`font-mono tabular-nums ${color}`}>{pct}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}
            </div>
          )}
        </div>
      )}

      {/* LIVE / REPLAY mode badge */}
      <div
        className="absolute top-2 left-1/2 -translate-x-1/2 pointer-events-none"
        style={{ zIndex: 10 }}
      >
        <span
          className="text-[9px] font-mono px-2 py-0.5 border"
          style={
            replayMode === 'LIVE'
              ? {
                  color: '#22c55e',
                  borderColor: 'rgba(34,197,94,0.3)',
                  background: 'rgba(34,197,94,0.06)',
                }
              : {
                  color: '#eab308',
                  borderColor: 'rgba(234,179,8,0.3)',
                  background: 'rgba(234,179,8,0.06)',
                }
          }
        >
          {replayMode === 'LIVE' ? '● LIVE' : '⏸ REPLAY'}
        </span>
      </div>

      {/* Top-right: action buttons */}
      <div className="fl-graph__overlay-tr gap-2">
        {result && (
          <button
            type="button"
            onClick={() => setShowStableNodes((prev) => !prev)}
            className="text-[10px] font-mono text-white/55 hover:text-white/85 border px-3 py-1 transition-all"
            style={{
              borderColor: showStableNodes ? 'rgba(34,197,94,0.45)' : 'rgba(255,255,255,0.2)',
              background: showStableNodes ? 'rgba(34,197,94,0.08)' : 'rgba(0,0,0,0.35)',
            }}
            title="Toggle stable nodes"
          >
            {showStableNodes ? 'hide stable' : 'show stable'}
          </button>
        )}
        {result?.audit_id && (
          <Link
            to={`/app/audits/${result.audit_id}`}
            className="text-[10px] font-mono text-white/30 hover:text-white/60 border border-white/10 hover:border-white/25 px-3 py-1 transition-all"
          >
            full report →
          </Link>
        )}
        <button
          type="button"
          onClick={onReset}
          className="text-[10px] font-mono text-white/20 hover:text-white/40 border border-white/8 hover:border-white/20 px-3 py-1 transition-all"
        >
          ✕ new scan
        </button>
      </div>

      {/* Current issue panel */}
      {result && issueNode && (
        <div
          className="absolute bottom-3 right-3 w-[min(360px,calc(100%-1.5rem))] max-h-[46vh] overflow-auto rounded-md border p-3 font-mono"
          style={{
            background: 'rgba(2,8,23,0.82)',
            borderColor: 'rgba(255,255,255,0.14)',
            zIndex: 12,
          }}
        >
          <div className="text-[10px] tracking-widest uppercase text-white/45">Current Issue</div>
          <div className="mt-1 text-[12px] text-white/90">
            Primary {issueNode.status === 'conflict' ? 'Conflict' : 'Focus'}: {issueNode.label}
          </div>
          <div className="mt-2 text-[11px] text-white/70">Impact surface:</div>
          <div className="mt-1 grid grid-cols-3 gap-1 text-[10px]">
            <div className="rounded border border-white/10 bg-white/[0.03] px-2 py-1">
              <div className="text-white/35">citation</div>
              <div
                className={`font-semibold ${(readinessSnapshot.citationCoverage ?? 0) >= 60 ? 'ui-accent-text' : (readinessSnapshot.citationCoverage ?? 0) >= 40 ? 'ui-accent-text' : 'text-red-300'}`}
              >
                {readinessSnapshot.citationCoverage != null
                  ? `${Math.round(readinessSnapshot.citationCoverage)}`
                  : '–'}
              </div>
            </div>
            <div className="rounded border border-white/10 bg-white/[0.03] px-2 py-1">
              <div className="text-white/35">entity</div>
              <div
                className={`font-semibold ${(readinessSnapshot.entityClarity ?? 0) >= 60 ? 'ui-accent-text' : (readinessSnapshot.entityClarity ?? 0) >= 40 ? 'ui-accent-text' : 'text-red-300'}`}
              >
                {readinessSnapshot.entityClarity != null
                  ? `${Math.round(readinessSnapshot.entityClarity)}`
                  : '–'}
              </div>
            </div>
            <div className="rounded border border-white/10 bg-white/[0.03] px-2 py-1">
              <div className="text-white/35">authority</div>
              <div
                className={`font-semibold ${(readinessSnapshot.authorityAlign ?? 0) >= 60 ? 'ui-accent-text' : (readinessSnapshot.authorityAlign ?? 0) >= 40 ? 'ui-accent-text' : 'text-red-300'}`}
              >
                {readinessSnapshot.authorityAlign != null
                  ? `${Math.round(readinessSnapshot.authorityAlign)}`
                  : '–'}
              </div>
            </div>
          </div>
          <div className="mt-2 text-[10px] tracking-wide uppercase text-white/45">Evidence</div>
          <ul className="mt-1 text-[11px] text-white/75 space-y-1">
            {issueEvidenceLines.map((line, i) => (
              <li key={`${issueNode.id}-ev-${i}`}>- {line}</li>
            ))}
          </ul>
          <div className="mt-1 text-[11px] text-white/60">
            Node stats: confidence {issueNode.confidence.toFixed(2)} · mentions{' '}
            {issueNode.sources ?? 0} · linked conflicts {nodeConflictCount(issueNode.id)}
          </div>

          <div className="mt-3 text-[10px] tracking-wide uppercase text-white/45">
            Action Filters
          </div>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {(
              [
                ['all', 'all'],
                ['content', 'content dev'],
                ['citation', 'citation readiness'],
                ['extractability', 'extractability'],
              ] as Array<[ActionMode, string]>
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setActionMode(mode)}
                className={`text-[10px] px-2 py-1 border rounded transition-colors ${
                  actionMode === mode
                    ? 'text-white border-cyan-300/45 bg-cyan-300/10'
                    : 'text-white/55 border-white/15 hover:text-white/80 hover:border-white/35'
                }`}
              >
                {label} ({actionCounts[mode]})
              </button>
            ))}
          </div>

          <div className="mt-2 text-[10px] tracking-wide uppercase text-white/45">
            Engine Actions
          </div>
          <ul className="mt-1 text-[11px] text-white/80 space-y-1.5 max-h-28 overflow-auto pr-1">
            {filteredActions.slice(0, 4).map((item, i) => (
              <li
                key={`${item.source}-${item.title}-${i}`}
                className="border border-white/10 rounded px-2 py-1 bg-white/[0.03]"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-white/85">
                    {i + 1}. {item.title}
                  </span>
                  <span className="text-[9px] text-white/40 uppercase">{item.source}</span>
                </div>
                <div className="mt-0.5 text-white/55">{item.detail}</div>
                <div className="mt-0.5 text-[10px] text-white/40">
                  {item.priority ? `priority ${item.priority}` : 'priority n/a'}
                  {(item as { difficulty?: string }).difficulty
                    ? ` · difficulty ${(item as { difficulty?: string }).difficulty}`
                    : ''}
                  {item.evidenceBound ? ' · evidence bound' : ' · evidence binding missing'}
                </div>
              </li>
            ))}
            {filteredActions.length === 0 && (
              <li className="text-white/50">
                No engine-bound actions in this filter yet. Run full scan and ensure recommendation
                evidence binding.
              </li>
            )}
          </ul>

          <div className="mt-2 text-[10px] tracking-wide uppercase text-white/45">Fix Path</div>
          <ol className="mt-1 text-[11px] text-white/80 space-y-1">
            {nodeFixPath(issueNode).map((stepText, i) => (
              <li key={`${issueNode.id}-fix-${i}`}>
                {i + 1}. {stepText}
              </li>
            ))}
          </ol>

          <div className="mt-2 flex items-center gap-2 text-[10px]">
            <Link
              to="/app/citations"
              className="border border-white/15 px-2 py-1 text-white/60 hover:text-white/90 hover:border-white/35 transition-colors"
            >
              citation engine →
            </Link>
            <Link
              to="/app/content-extractability"
              className="border border-white/15 px-2 py-1 text-white/60 hover:text-white/90 hover:border-white/35 transition-colors"
            >
              extractability tool →
            </Link>
          </div>
        </div>
      )}

      {/* Focus hint */}
      {result && !showStableNodes && (
        <div
          className="absolute bottom-3 left-3 text-[10px] font-mono px-2 py-1 border rounded"
          style={{
            borderColor: 'rgba(234,179,8,0.35)',
            color: 'rgba(255,255,255,0.75)',
            background: 'rgba(234,179,8,0.08)',
            zIndex: 11,
          }}
        >
          Focus mode: highlighting conflicts ({conflictCount}) + uncertain ({uncertainCount}),
          stable nodes hidden
        </div>
      )}

      {result?.nist_rmf_profile && (
        <div
          className="absolute left-3 top-16 w-[min(420px,calc(100%-1.5rem))] max-h-[48vh] overflow-auto rounded-md border p-3"
          style={{
            background: 'rgba(2,8,23,0.85)',
            borderColor: 'rgba(255,255,255,0.14)',
            zIndex: 12,
          }}
        >
          <NistRmfProfileCard profile={result.nist_rmf_profile} compact showFindings={false} />
        </div>
      )}
    </div>
  );

  return (
    <motion.div
      key="overlay"
      className="fixed inset-0 z-[100]"
      initial={{ opacity: 0, scale: 1.01 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.35, ease: 'easeOut' }}
    >
      {/* CognitionReplay renders MainGrid (fl-shell) with CommitGraph,
          CommitInspector, TimelineControls already wired to replayStore.
          We inject our EntityGraph as the center slot. */}
      <CognitionReplay
        targetUrl={result?.url || activeUrl || ''}
        graphSlot={graphSlot}
        topBarLabel={scanning && !result ? 'Scan Live' : 'Cognition Replay'}
        topBarActions={
          <>
            {result && onExitReplay && (
              <button
                type="button"
                onClick={onExitReplay}
                className="text-[10px] font-mono text-cyan-200 border border-cyan-400/35 bg-cyan-400/10 px-2 py-1 hover:bg-cyan-400/18 transition-colors"
                title="Return to Results"
              >
                ← results
              </button>
            )}
            <button
              type="button"
              onClick={onReset}
              className="text-[10px] font-mono text-white/70 border border-white/20 px-2 py-1 hover:text-white hover:border-white/35 transition-colors"
              title="Start a new scan"
            >
              new url
            </button>
            <button
              type="button"
              onClick={() => navigate('/app/overview')}
              className="text-[10px] font-mono text-white/65 border border-white/15 px-2 py-1 hover:text-white/90 hover:border-white/30 transition-colors"
              title="Back to app navigation"
            >
              app nav
            </button>
          </>
        }
        // Hide timeline during scan, scrubbing is for post-scan replay
        hideTimeline={scanning && !result}
        // Stage-primary desktop layout
        stageMode
        stageRail={
          <ScanStageTimeline
            currentStep={normalizedScanStep}
            complete={!!result}
            progressPercent={progressPercent}
            selectedStage={selectedStage}
            onStageSelect={handleStageSelect}
          />
        }
        stagePanel={
          <div className="flex h-full min-h-0 flex-col gap-3">
            <div className="min-h-0 flex-1">
              <StageDeepView
                stage={selectedStage}
                result={hasResult ? result : null}
                targetUrl={result?.url || activeUrl || ''}
                graphConflicts={conflicts}
                timelineScanId={timelineScanId}
                timelineEvents={timelineEvents}
                scanStep={scanStep}
                scanning={scanning}
                replayCursorSeq={cursorSeq}
                replayMaxSeq={maxSeq}
              />
            </div>
            {result?.nist_rmf_profile && (
              <div className="max-h-[42vh] overflow-auto rounded-xl border border-white/10 bg-black/25 p-3">
                <NistRmfProfileCard profile={result.nist_rmf_profile} showFindings />
              </div>
            )}
          </div>
        }
      />
    </motion.div>
  );
}

// ── Public component ──────────────────────────────────────────────────────────

export interface AnalyzeCognitionViewProps {
  /** Whether a scan is in progress */
  loading: boolean;
  /** Current pipeline step key (e.g. "dns", "ai1") */
  step: string;
  /** Animated progress percent from SSE stream */
  progressPercent?: number;
  /** AnalysisResponse, undefined/null until scan completes */
  result: AnalysisResponse | null;
  /** Error message if scan failed */
  error: string | null;
  /** Called when user submits a URL in the idle input */
  onSubmit: (input: { kind: 'url'; url: string } | { kind: 'upload'; files: File[] }) => void;
  /** Called when the user clicks "new scan", parent should clear its result state */
  onReset?: () => void;
  /** Optional replay exit action (e.g. switch back to results tab) */
  onExitReplay?: () => void;
  /** Current target URL being scanned (used when result URL is not available yet) */
  activeUrl?: string;
  /** Live audit artifact snapshot from the SSE stream */
  progressArtifacts?: {
    title?: string;
    metaDescription?: string | null;
    canonical?: string | null;
    lang?: string | null;
    robots?: {
      fetched: boolean;
      present: boolean;
      userAgents: string[];
      disallow: string[];
      allow: string[];
      sitemapUrls: string[];
      aiBotsAllowed: string[];
    };
    sitemap?: {
      fetched: boolean;
      present: boolean;
      candidateCount: number;
      selectedCount: number;
      selectedPaths: string[];
    };
    llmsTxt?: {
      fetched: boolean;
      present: boolean;
      title?: string;
      description?: string;
      sectionCount: number;
      hasEntityInfo: boolean;
      hasCanonicalPages: boolean;
      hasQA: boolean;
      sections: string[];
    };
    structuredData?: {
      itemCount: number;
      schemaTypes: string[];
      hasOrganization: boolean;
      hasWebSite: boolean;
      hasWebPage: boolean;
      hasFAQPage: boolean;
    };
    evidence?: {
      count: number;
      contradictions: number;
      topItems: Array<{
        key: string;
        label: string;
        status: string;
        confidence: number;
      }>;
    };
    pageChecks?: Array<{
      path: string;
      status: string;
      score?: number;
      reason?: string;
    }>;
    security?: {
      ok: boolean;
      checks: Record<string, unknown>;
    };
    artifactEvents?: Array<{
      artifact: string;
      value: string;
      source: string;
      confidence: number;
      assessment: string;
    }>;
    retrievalState?: {
      discovery: number;
      extraction: number;
      trust: number;
      entity: number;
      citation: number;
      conflict: number;
      crawlerAccessibility: number;
      llmInterpretability: number;
      citationProbability: number;
    };
    summary?: string[];
    score?: number;
  };
  timelineScanId?: string | null;
  timelineEvents: TimelineEvent[];
}

export default function AnalyzeCognitionView({
  loading,
  step,
  progressPercent,
  result,
  error,
  onSubmit,
  onReset,
  onExitReplay,
  activeUrl,
  progressArtifacts,
  timelineScanId,
  timelineEvents,
}: AnalyzeCognitionViewProps) {
  const [dismissed, setDismissed] = useState(false);

  // When user clicks "new scan":
  //   1. tell parent to clear its result state (so result becomes null)
  //   2. set dismissed for the brief fade-out duration
  //   3. When dismissed resets and result is now null → showIdle stays true
  const handleReset = useCallback(() => {
    onReset?.();
    setDismissed(true);
    setTimeout(() => setDismissed(false), 420);
  }, [onReset]);

  // Add safe defaults. This wrapper accepts both the canonical AnalysisResponse
  // and the legacy cognition payload shape ({ data, scores, cognition }).
  const legacyShape = result as unknown as {
    data?: unknown[];
    scores?: { baseline?: number };
    cognition?: unknown[];
  } | null;
  const hasResult =
    !!legacyShape?.data?.length ||
    !!legacyShape?.scores ||
    !!legacyShape?.cognition?.length ||
    false;

  const safeData =
    result ??
    ({
      data: [],
      scores: { baseline: 0 },
      cognition: [],
    } as unknown as NonNullable<typeof result>);
  const showOverlay = !dismissed && (loading || hasResult);
  const showIdle = !showOverlay;

  return (
    <AnimatePresence mode="wait">
      {showIdle ? (
        <IdleScreen key="idle" onSubmit={onSubmit} error={error} showBack />
      ) : (
        <CognitionOverlay
          key="overlay"
          scanning={loading}
          scanStep={step}
          progressPercent={Math.max(0, Math.min(100, Math.round(progressPercent ?? 0)))}
          result={hasResult ? safeData : null}
          activeUrl={activeUrl}
          progressArtifacts={progressArtifacts}
          onReset={handleReset}
          onExitReplay={onExitReplay}
          timelineScanId={timelineScanId}
          timelineEvents={timelineEvents}
        />
      )}
    </AnimatePresence>
  );
}

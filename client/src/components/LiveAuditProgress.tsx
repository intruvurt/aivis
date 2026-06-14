/**
 * LiveAuditProgress, full-surface real-time SSE progress overlay.
 *
 * Rendered during an active audit (loading=true). Consumes the live
 * `progress` step/percent, the streamed `artifacts` snapshot, and the
 * `timelineEvents` that AnalyzePage already tracks, and turns them into a
 * legible, color-coded, animated scanning surface:
 *
 *   • Procedural canvas flow-field backdrop that reacts to progress.
 *   • Inline-SVG progress ring (the % + current stage).
 *   • Vertical pipeline stage rail (done / active / pending) with microcopy.
 *   • Live metric tiles populated from the streamed artifacts.
 *   • Per-engine readiness preview chips.
 *
 * Self-contained: no coupling to the cognition replay engine, so it is safe
 * to render as the primary scan surface without touching that subsystem.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Globe,
  FileSearch,
  Boxes,
  ShieldCheck,
  ScanLine,
  Sparkles,
  Users,
  CheckCircle2,
  Loader2,
  X,
  Gauge,
  FileText,
  Network,
  AlertTriangle,
  Minimize2,
} from 'lucide-react';

// ─── Stage model (mirrors AnalyzePage PIPELINE_STEPS) ──────────────────────────

type StageKey =
  | 'dns'
  | 'crawl'
  | 'extract'
  | 'schema'
  | 'technical'
  | 'security'
  | 'ai1'
  | 'ai2'
  | 'ai3'
  | 'compile'
  | 'finalize';

const STAGES: Array<{ key: StageKey; label: string; sub: string; Icon: React.ElementType }> = [
  { key: 'dns', label: 'Resolving domain', sub: 'Reachability + audit context', Icon: Globe },
  { key: 'crawl', label: 'Reading the page', sub: 'Fetching rendered content', Icon: FileSearch },
  { key: 'extract', label: 'Extracting signals', sub: 'Headings, meta, entities', Icon: ScanLine },
  { key: 'schema', label: 'Validating schema', sub: 'JSON-LD + entity graph', Icon: Boxes },
  { key: 'technical', label: 'Checking trust', sub: 'Canonicals, crawl access', Icon: Network },
  { key: 'security', label: 'Scanning risk', sub: 'Exposure + integrity', Icon: ShieldCheck },
  { key: 'ai1', label: 'AI analysis', sub: 'Primary citation scoring', Icon: Sparkles },
  { key: 'ai2', label: 'Peer critique', sub: 'Cross-model agreement', Icon: Users },
  { key: 'ai3', label: 'Verification gate', sub: 'Locking the verdict', Icon: ShieldCheck },
  { key: 'compile', label: 'Compiling score', sub: 'Category grades', Icon: Gauge },
  { key: 'finalize', label: 'Building fix plan', sub: 'Ranked remediation', Icon: CheckCircle2 },
];

const STAGE_ALIASES: Record<string, StageKey> = {
  starting: 'dns',
  initializing: 'dns',
  processing: 'crawl',
  fetch: 'crawl',
  evidence: 'extract',
  score: 'compile',
  persist: 'finalize',
  recommend: 'finalize',
  report: 'finalize',
};

function resolveStageIndex(step: string): number {
  const norm = String(step || '').toLowerCase().trim();
  if (norm === 'complete') return STAGES.length;
  const direct = STAGES.findIndex((s) => s.key === norm);
  if (direct >= 0) return direct;
  const alias = STAGE_ALIASES[norm];
  if (alias) return STAGES.findIndex((s) => s.key === alias);
  return 0;
}

// ─── Artifact shape (loose mirror of AnalyzePage ProgressState['artifacts']) ────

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
  percent: number;
  artifacts?: LiveArtifacts;
  activeUrl?: string;
  timelineCount?: number;
  /** Live count of cite:add events streamed from the worker. */
  liveCiteCount?: number;
  /** Live count of issue:add events streamed from the worker. */
  liveIssueCount?: number;
  /** Progressive visibility score derived from streamed score:update frames (0-100), before the terminal result. */
  liveScore?: number | null;
  onCancel?: () => void;
  /** Hide the full-screen overlay and keep the audit running in the background. */
  onMinimize?: () => void;
}

// ─── Color tokens ──────────────────────────────────────────────────────────────

const ACCENT = '#22ff6e'; // primary green
const ACCENT_WARM = '#f4b860'; // amber
const TRACK = 'rgba(255,255,255,0.08)';

function metricTone(ok: boolean | undefined): { color: string; bg: string; border: string } {
  if (ok === true) return { color: '#7dffaf', bg: 'rgba(34,255,110,0.08)', border: 'rgba(34,255,110,0.22)' };
  if (ok === false) return { color: '#ff9b9b', bg: 'rgba(255,86,86,0.07)', border: 'rgba(255,86,86,0.2)' };
  return { color: 'rgba(255,255,255,0.55)', bg: 'rgba(255,255,255,0.03)', border: 'rgba(255,255,255,0.1)' };
}

// ─── Procedural canvas flow-field backdrop ─────────────────────────────────────

function FlowFieldBackdrop({ percent, active }: { percent: number; active: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const percentRef = useRef(percent);
  percentRef.current = percent;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

    let raf = 0;
    let width = 0;
    let height = 0;
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    const PARTICLES = prefersReduced ? 0 : 70;
    const particles: Array<{ x: number; y: number; vx: number; vy: number; life: number }> = [];

    const resize = () => {
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const spawn = () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: 0,
      vy: 0,
      life: Math.random() * 200,
    });
    for (let i = 0; i < PARTICLES; i += 1) particles.push(spawn());

    let t = 0;
    const draw = () => {
      t += 0.0016;
      const p = percentRef.current / 100;
      // fade trails, darker fade = longer streaks at high progress
      ctx.fillStyle = `rgba(6,10,8,${0.12 + 0.05 * (1 - p)})`;
      ctx.fillRect(0, 0, width, height);

      for (const particle of particles) {
        // flow field angle from a cheap noise-ish function
        const angle =
          Math.cos(particle.x * 0.0042 + t) * 1.6 +
          Math.sin(particle.y * 0.0042 - t * 0.8) * 1.6 +
          p * Math.PI;
        const speed = 0.4 + p * 1.4;
        particle.vx = Math.cos(angle) * speed;
        particle.vy = Math.sin(angle) * speed;
        const px = particle.x;
        const py = particle.y;
        particle.x += particle.vx;
        particle.y += particle.vy;
        particle.life -= 1;

        if (
          particle.life <= 0 ||
          particle.x < 0 ||
          particle.x > width ||
          particle.y < 0 ||
          particle.y > height
        ) {
          Object.assign(particle, spawn());
          continue;
        }

        // green→amber gradient blend by progress
        const g = Math.round(255 - p * 80);
        ctx.strokeStyle = `rgba(${Math.round(60 + p * 160)},${g},${Math.round(110 - p * 30)},0.5)`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(particle.x, particle.y);
        ctx.stroke();
      }
      raf = window.requestAnimationFrame(draw);
    };

    if (active && PARTICLES > 0) {
      draw();
    } else {
      ctx.fillStyle = 'rgba(6,10,8,1)';
      ctx.fillRect(0, 0, width, height);
    }

    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, [active]);

  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none absolute inset-0 h-full w-full"
      style={{ opacity: 0.55 }}
      aria-hidden="true"
    />
  );
}

// ─── Progress ring ──────────────────────────────────────────────────────────────

function ProgressRing({ percent, label }: { percent: number; label: string }) {
  const r = 70;
  const circ = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, percent));
  const offset = circ * (1 - clamped / 100);
  const done = clamped >= 100;

  return (
    <div className="relative inline-flex h-36 w-36 items-center justify-center sm:h-48 sm:w-48">
      <svg viewBox="0 0 168 168" className="h-36 w-36 -rotate-90 overflow-visible sm:h-48 sm:w-48">
        <defs>
          <linearGradient id="ring-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={ACCENT} />
            <stop offset="100%" stopColor={ACCENT_WARM} />
          </linearGradient>
          <filter id="ring-glow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="4" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <circle cx="84" cy="84" r={r} strokeWidth="10" fill="none" stroke={TRACK} />
        <circle
          cx="84"
          cy="84"
          r={r}
          strokeWidth="10"
          fill="none"
          strokeLinecap="round"
          stroke="url(#ring-grad)"
          filter="url(#ring-glow)"
          style={{
            strokeDasharray: circ,
            strokeDashoffset: offset,
            transition: 'stroke-dashoffset 0.6s cubic-bezier(0.4,0,0.2,1)',
          }}
        />
      </svg>
      <div className="absolute flex flex-col items-center leading-none">
        <span className="text-4xl font-extrabold tabular-nums text-white">{Math.round(clamped)}</span>
        <span className="mt-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-white/40">
          percent
        </span>
        <span
          className="mt-2 flex items-center gap-1.5 text-[11px] font-semibold"
          style={{ color: done ? ACCENT : ACCENT_WARM }}
        >
          {done ? (
            <CheckCircle2 className="h-3.5 w-3.5" />
          ) : (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          )}
          {label}
        </span>
      </div>
    </div>
  );
}

// ─── Live metric tile ───────────────────────────────────────────────────────────

function MetricTile({
  icon: Icon,
  label,
  value,
  ok,
}: {
  icon: React.ElementType;
  label: string;
  value: string;
  ok?: boolean;
}) {
  const tone = metricTone(ok);
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex items-center gap-2.5 rounded-lg border px-3 py-2"
      style={{ background: tone.bg, borderColor: tone.border }}
    >
      <Icon className="h-4 w-4 shrink-0" style={{ color: tone.color }} />
      <div className="min-w-0">
        <p className="truncate text-[10px] uppercase tracking-wider text-white/40">{label}</p>
        <p className="truncate text-sm font-semibold" style={{ color: tone.color }}>
          {value}
        </p>
      </div>
    </motion.div>
  );
}

// ─── Main overlay ────────────────────────────────────────────────────────────────

function LiveAuditProgress({
  step,
  percent,
  artifacts,
  activeUrl,
  timelineCount,
  liveCiteCount,
  liveIssueCount,
  liveScore,
  onCancel,
  onMinimize,
}: Props) {
  const activeIndex = resolveStageIndex(step);
  const stageLabel = STAGES[Math.min(activeIndex, STAGES.length - 1)]?.label ?? 'Working';

  const host = useMemo(() => {
    if (!activeUrl) return '';
    try {
      return new URL(activeUrl.startsWith('http') ? activeUrl : `https://${activeUrl}`).hostname.replace(
        /^www\./,
        ''
      );
    } catch {
      return activeUrl;
    }
  }, [activeUrl]);

  const schemaCount = artifacts?.structuredData?.itemCount ?? 0;
  const evidenceCount = artifacts?.evidence?.count ?? 0;
  const citationProb =
    typeof artifacts?.retrievalState?.citationProbability === 'number'
      ? Math.round(artifacts.retrievalState.citationProbability * 100)
      : null;

  return (
    <div
      className="fixed inset-0 z-[120] flex flex-col overflow-hidden"
      style={{ background: 'var(--shell-bg, #060a08)', color: 'var(--text, #fff)' }}
      role="status"
      aria-live="polite"
      aria-label="Audit in progress"
    >
      <FlowFieldBackdrop percent={percent} active />

      {/* grain / scanline overlay (SVG-generated, no asset) */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            'repeating-linear-gradient(0deg, rgba(255,255,255,0.025) 0px, rgba(255,255,255,0.025) 1px, transparent 1px, transparent 3px)',
          opacity: 0.5,
          mixBlendMode: 'overlay',
        }}
        aria-hidden="true"
      />

      <div className="absolute right-4 top-4 z-10 flex items-center gap-2">
        {onMinimize && (
          <button
            type="button"
            onClick={onMinimize}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#22ff6e]/25 bg-[#22ff6e]/10 px-3 py-1.5 text-xs font-medium text-[#7dffaf] backdrop-blur transition-colors hover:border-[#22ff6e]/45 hover:text-[#a8ffce]"
            title="Keep auditing in the background and continue using AiVIS"
          >
            <Minimize2 className="h-3.5 w-3.5" />
            Run in background
          </button>
        )}
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-black/40 px-3 py-1.5 text-xs font-medium text-white/60 backdrop-blur transition-colors hover:border-white/30 hover:text-white/90"
          >
            <X className="h-3.5 w-3.5" />
            Cancel
          </button>
        )}
      </div>

      {/* Outer = the scroll viewport; inner = min-h-full centers when it fits and
          scrolls from the top when it doesn't. Using justify-center directly on a
          scroll container clips the top of tall content on mobile (unreachable). */}
      <div className="relative z-[1] w-full flex-1 overflow-y-auto overflow-x-hidden">
        <div className="mx-auto flex min-h-full w-full max-w-5xl flex-col items-center justify-center gap-6 px-4 py-8 sm:gap-8 sm:px-5 sm:py-10">
        {/* Header */}
        <div className="max-w-full text-center">
          <p className="text-[10px] font-semibold uppercase tracking-[0.28em] text-[#22ff6e]/70">
            AiVIS Cite Ledger · Live Audit
          </p>
          <h2 className="mt-2 text-base font-semibold text-white/90 sm:text-lg">
            Auditing{' '}
            <span className="break-all font-mono text-[#7dffaf]">{host || 'your page'}</span>
          </h2>
          <p className="mt-1 text-xs text-white/45">
            Streaming evidence in real time, this usually takes 30–60 seconds.
          </p>
        </div>

        <div className="grid w-full grid-cols-1 items-center gap-6 sm:gap-8 md:grid-cols-[auto_1fr]">
          {/* Left: ring + live counters */}
          <div className="flex flex-col items-center gap-5">
            <ProgressRing percent={percent} label={stageLabel} />
            {typeof liveScore === 'number' && (
              <motion.div
                layout
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex items-center gap-2 rounded-full border border-[#22ff6e]/30 bg-[#22ff6e]/10 px-4 py-1.5"
              >
                <Gauge className="h-4 w-4 text-[#7dffaf]" />
                <span className="text-[11px] uppercase tracking-wider text-white/45">Building score</span>
                <span className="text-lg font-extrabold tabular-nums text-[#7dffaf]">{liveScore}</span>
                <span className="text-[11px] text-white/40">/100</span>
              </motion.div>
            )}
            <div className="grid w-full max-w-[18rem] grid-cols-2 gap-2">
              <MetricTile
                icon={FileText}
                label="Title"
                value={artifacts?.title ? 'Found' : ','}
                ok={artifacts?.title ? true : undefined}
              />
              <MetricTile
                icon={ShieldCheck}
                label="Robots"
                value={artifacts?.robots?.present ? 'Present' : artifacts?.robots ? 'Missing' : ','}
                ok={artifacts?.robots?.present}
              />
              <MetricTile
                icon={Boxes}
                label="Schemas"
                value={schemaCount > 0 ? `${schemaCount}` : artifacts?.structuredData ? '0' : ','}
                ok={schemaCount > 0 ? true : artifacts?.structuredData ? false : undefined}
              />
              <MetricTile
                icon={Network}
                label="Cites"
                value={
                  (liveCiteCount ?? 0) > 0
                    ? `${liveCiteCount}`
                    : evidenceCount > 0
                      ? `${evidenceCount}`
                      : ','
                }
                ok={(liveCiteCount ?? 0) > 0 || evidenceCount > 0 ? true : undefined}
              />
            </div>
            {(liveCiteCount || liveIssueCount) && (
              <div className="flex items-center gap-3 text-[11px] text-white/55">
                <span className="inline-flex items-center gap-1">
                  <Network className="h-3 w-3 text-[#7dffaf]" />
                  <span className="font-semibold text-[#7dffaf]">{liveCiteCount ?? 0}</span> cites
                </span>
                <span className="inline-flex items-center gap-1">
                  <AlertTriangle className="h-3 w-3 text-[#f4b860]" />
                  <span className="font-semibold text-[#f4b860]">{liveIssueCount ?? 0}</span> issues
                </span>
              </div>
            )}
            {citationProb !== null && (
              <div className="flex items-center gap-2 text-xs text-white/55">
                <Gauge className="h-3.5 w-3.5 text-[#f4b860]" />
                Live citation probability:{' '}
                <span className="font-semibold text-[#f4b860]">{citationProb}%</span>
              </div>
            )}
            {typeof timelineCount === 'number' && timelineCount > 0 && (
              <p className="text-[11px] text-white/35">{timelineCount} timeline events streamed</p>
            )}
          </div>

          {/* Right: pipeline stage rail */}
          <ol className="relative w-full space-y-1.5 rounded-2xl border border-white/10 bg-black/30 p-4 backdrop-blur-sm">
            {STAGES.map((stage, i) => {
              const state =
                i < activeIndex ? 'done' : i === activeIndex ? 'active' : 'pending';
              const Icon = stage.Icon;
              return (
                <li key={stage.key} className="flex items-center gap-3">
                  <span
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors"
                    style={{
                      borderColor:
                        state === 'done'
                          ? 'rgba(34,255,110,0.4)'
                          : state === 'active'
                            ? 'rgba(244,184,96,0.5)'
                            : 'rgba(255,255,255,0.1)',
                      background:
                        state === 'done'
                          ? 'rgba(34,255,110,0.1)'
                          : state === 'active'
                            ? 'rgba(244,184,96,0.12)'
                            : 'rgba(255,255,255,0.02)',
                    }}
                  >
                    {state === 'done' ? (
                      <CheckCircle2 className="h-4 w-4 text-[#22ff6e]" />
                    ) : state === 'active' ? (
                      <Icon className="h-4 w-4 animate-pulse text-[#f4b860]" />
                    ) : (
                      <Icon className="h-4 w-4 text-white/25" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p
                      className="text-sm font-medium transition-colors"
                      style={{
                        color:
                          state === 'pending'
                            ? 'rgba(255,255,255,0.4)'
                            : state === 'active'
                              ? '#ffe7c2'
                              : 'rgba(255,255,255,0.8)',
                      }}
                    >
                      {stage.label}
                    </p>
                    <p className="truncate text-[11px] text-white/35">{stage.sub}</p>
                  </div>
                  <AnimatePresence>
                    {state === 'active' && (
                      <motion.span
                        initial={{ opacity: 0, scale: 0.8 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0 }}
                        className="rounded-full border border-[#f4b860]/30 bg-[#f4b860]/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#f4b860]"
                      >
                        Live
                      </motion.span>
                    )}
                  </AnimatePresence>
                </li>
              );
            })}
          </ol>
        </div>

        {/* Per-engine preview */}
        <div className="flex flex-wrap items-center justify-center gap-2">
          {['ChatGPT', 'Perplexity', 'Google AI', 'Claude'].map((engine) => {
            const reached = activeIndex >= resolveStageIndex('ai1');
            return (
              <span
                key={engine}
                className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors"
                style={{
                  borderColor: reached ? 'rgba(34,255,110,0.25)' : 'rgba(255,255,255,0.1)',
                  background: reached ? 'rgba(34,255,110,0.06)' : 'rgba(255,255,255,0.02)',
                  color: reached ? '#7dffaf' : 'rgba(255,255,255,0.4)',
                }}
              >
                {reached ? (
                  <Sparkles className="h-3 w-3" />
                ) : (
                  <Loader2 className="h-3 w-3 animate-spin opacity-50" />
                )}
                {engine}
              </span>
            );
          })}
        </div>

        {percent < 5 && (
          <p className="flex items-center gap-1.5 text-[11px] text-white/40">
            <AlertTriangle className="h-3 w-3 text-[#f4b860]" />
            Waiting for the audit worker to pick up the job…
          </p>
        )}
        </div>
      </div>
    </div>
  );
}

export default React.memo(LiveAuditProgress);

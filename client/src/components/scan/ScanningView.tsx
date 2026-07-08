/**
 * ScanningView.tsx
 *
 * SCANNING phase visualizer, rich SSE-driven visual.
 * Evidence popups, scraped-content flash cards, animated stage pipeline,
 * gradient progress bar. All derived from ScanContext (no extra state).
 */

import { motion, AnimatePresence } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { SCAN_STAGE_ORDER, STAGE_LABEL } from '../../machines/scanMachine.js';
import type { ScanStage } from '../../machines/scanMachine.js';
import { useScan } from '../../context/ScanContext.js';
import type { CiteEntry, EntityRef } from '@aivis/shared-types';

interface Props {
  stage: ScanStage;
  url: string;
}

// ── Stage metadata ────────────────────────────────────────────────────────────

const STAGE_META: Record<ScanStage, { prefix: string; color: string; bg: string; glow: string }> = {
  ingesting: {
    prefix: '[ingest]',
    color: 'text-cyan-400',
    bg: 'bg-cyan-400/10',
    glow: 'shadow-[0_0_14px_rgba(34,211,238,0.3)]',
  },
  chunking: {
    prefix: '[chunk]',
    color: 'text-cyan-300',
    bg: 'bg-cyan-300/10',
    glow: 'shadow-[0_0_14px_rgba(103,232,249,0.25)]',
  },
  embedding: {
    prefix: '[embed]',
    color: 'text-violet-400',
    bg: 'bg-violet-400/10',
    glow: 'shadow-[0_0_14px_rgba(167,139,250,0.3)]',
  },
  entity_resolving: {
    prefix: '[entity]',
    color: 'text-violet-300',
    bg: 'bg-violet-300/10',
    glow: 'shadow-[0_0_14px_rgba(196,181,253,0.25)]',
  },
  edge_building: {
    prefix: '[graph]',
    color: 'text-emerald-400',
    bg: 'bg-emerald-400/10',
    glow: 'shadow-[0_0_14px_rgba(52,211,153,0.3)]',
  },
  scoring: {
    prefix: '[score]',
    color: 'text-amber-400',
    bg: 'bg-amber-400/10',
    glow: 'shadow-[0_0_14px_rgba(251,191,36,0.3)]',
  },
};

const STAGE_DETAIL: Record<ScanStage, string> = {
  ingesting: 'Fetched the live page. Verifying what AI crawlers can actually see.',
  chunking: 'Observed content blocks and structural sections.',
  embedding: 'Extracting evidence fragments AI models could cite.',
  entity_resolving: 'Detecting brand and entity references across sections.',
  edge_building: 'Linking detected entities to citation evidence.',
  scoring: 'Evaluating findings against citation evidence. No estimates.',
};

// ── Source type → dot color ───────────────────────────────────────────────────

const SOURCE_COLOR: Record<string, string> = {
  crawl: 'bg-blue-500',
  semantic: 'bg-emerald-500',
  authority: 'bg-amber-500',
  entity: 'bg-violet-500',
  signal: 'bg-pink-500',
  fact: 'bg-cyan-500',
  source: 'bg-sky-500',
  relationship: 'bg-rose-500',
};

function sourceColor(s: string | undefined): string {
  return SOURCE_COLOR[(s ?? '').toLowerCase()] ?? 'bg-slate-500';
}

// ── Evidence popup types ──────────────────────────────────────────────────────

type PopupKind = 'cite' | 'entity' | 'stage';

interface EvidencePopup {
  id: string;
  kind: PopupKind;
  label: string;
  sub: string;
  confidence?: number;
  ts: number;
}

// ── Gradient progress bar ─────────────────────────────────────────────────────

function ProgressBar({ value }: { value: number }) {
  return (
    <div className="relative w-full h-2 rounded-full bg-white/8 overflow-hidden">
      <motion.div
        className="h-full rounded-full"
        style={{ background: 'linear-gradient(90deg, #22d3ee 0%, #a78bfa 55%, #34d399 100%)' }}
        initial={{ width: '0%' }}
        animate={{ width: `${value}%` }}
        transition={{ duration: 0.55, ease: 'easeOut' }}
      />
      <motion.div
        className="absolute inset-0 w-1/3 rounded-full"
        style={{
          background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.18), transparent)',
        }}
        animate={{ x: ['-100%', '400%'] }}
        transition={{ duration: 1.8, repeat: Infinity, ease: 'linear', repeatDelay: 0.5 }}
      />
    </div>
  );
}

// ── Evidence popup card (auto-expires after 3.8 s) ────────────────────────────

function PopupCard({ popup, onDone }: { popup: EvidencePopup; onDone: (id: string) => void }) {
  useEffect(() => {
    const t = setTimeout(() => onDone(popup.id), 3800);
    return () => clearTimeout(t);
  }, [popup.id, onDone]);

  const kindStyle: Record<
    PopupKind,
    { border: string; bg: string; badge: string; badgeText: string }
  > = {
    cite: {
      border: 'border-cyan-500/35',
      bg: 'bg-cyan-500/5',
      badge: 'CITE',
      badgeText: 'text-cyan-400',
    },
    entity: {
      border: 'border-violet-500/35',
      bg: 'bg-violet-500/5',
      badge: 'ENTITY',
      badgeText: 'text-violet-400',
    },
    stage: {
      border: 'border-white/10',
      bg: 'bg-white/[0.03]',
      badge: 'STAGE',
      badgeText: 'text-white/30',
    },
  };
  const st = kindStyle[popup.kind];

  return (
    <motion.div
      initial={{ opacity: 0, y: 10, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -8, scale: 0.95, transition: { duration: 0.3 } }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
      style={{ willChange: 'transform, opacity' }}
      className={`rounded-xl border px-3 py-2 text-left ${st.border} ${st.bg}`}
    >
      <div className="flex items-center gap-2 mb-0.5">
        <span className={`text-[9px] font-bold tracking-widest uppercase ${st.badgeText}`}>
          {st.badge}
        </span>
        {popup.confidence !== undefined ? (
          <span className="text-[9px] text-white/30 tabular-nums ml-auto">
            {Math.round(popup.confidence * 100)}%
          </span>
        ) : (
          <span className="text-[9px] text-white/20 ml-auto tabular-nums">
            {new Date(popup.ts).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            })}
          </span>
        )}
      </div>
      <p className="text-[11px] text-white/80 leading-snug line-clamp-2">{popup.label}</p>
      {popup.sub && <p className="text-[10px] text-white/35 mt-0.5 truncate">{popup.sub}</p>}
    </motion.div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

export function ScanningView({ stage, url }: Props) {
  const { state } = useScan();

  const cites: CiteEntry[] = state.phase === 'SCANNING' ? state.cites : [];
  const entities: EntityRef[] = state.phase === 'SCANNING' ? state.entities : [];
  const stageProgress =
    state.phase === 'SCANNING' ? Math.round((state.stageProgress || 0) * 100) : 0;
  const scoreValues =
    state.phase === 'SCANNING'
      ? [state.scores.crawl, state.scores.semantic, state.scores.authority].filter(
          (v): v is number => typeof v === 'number'
        )
      : [];
  const scoreLive =
    scoreValues.length > 0
      ? Math.round(scoreValues.reduce((sum, v) => sum + v, 0) / scoreValues.length)
      : 0;
  const currentIndex = SCAN_STAGE_ORDER.indexOf(stage);

  const totalStages = SCAN_STAGE_ORDER.length;
  const overallProgress = Math.min(
    100,
    Math.round(((currentIndex + stageProgress / 100) / totalStages) * 100)
  );

  // ── Evidence popup queue ──────────────────────────────────────────────────
  const [popups, setPopups] = useState<EvidencePopup[]>([]);
  const seenCiteIds = useRef(new Set<string>());
  const seenEntityKeys = useRef(new Set<string>());
  const lastStageRef = useRef<ScanStage | null>(null);
  const citeCountRef = useRef(0);
  const entityCountRef = useRef(0);

  const removePopup = (id: string) => setPopups((prev) => prev.filter((p) => p.id !== id));
  const pushPopups = (entries: Array<Omit<EvidencePopup, 'ts'>>) => {
    if (entries.length === 0) return;
    const now = new Date().getTime();
    setPopups((prev) => [...entries.map((p) => ({ ...p, ts: now })), ...prev].slice(0, 6));
  };

  useEffect(() => {
    if (cites.length <= citeCountRef.current) return;
    const newCites = cites.slice(citeCountRef.current);
    citeCountRef.current = cites.length;
    const nextPopups: Array<Omit<EvidencePopup, 'ts'>> = [];
    for (const c of newCites.slice(-2)) {
      if (seenCiteIds.current.has(c.id)) continue;
      seenCiteIds.current.add(c.id);
      nextPopups.push({
        id: `cite-${c.id}`,
        kind: 'cite',
        label: c.extracted_signal || c.evidence_key || 'Evidence fragment found',
        sub: c.source_type ? `source: ${c.source_type}` : '',
        confidence: c.confidence_score,
      });
    }
    pushPopups(nextPopups);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cites.length]);

  useEffect(() => {
    if (entities.length <= entityCountRef.current) return;
    const newEntities = entities.slice(entityCountRef.current);
    entityCountRef.current = entities.length;
    const nextPopups: Array<Omit<EvidencePopup, 'ts'>> = [];
    for (const e of newEntities.slice(-2)) {
      const key = `${e.name}:${e.type}`;
      if (seenEntityKeys.current.has(key)) continue;
      seenEntityKeys.current.add(key);
      nextPopups.push({
        id: `entity-${key}-${new Date().getTime()}`,
        kind: 'entity',
        label: e.name,
        sub: e.type ? `type: ${e.type}` : '',
        confidence: e.confidence,
      });
    }
    pushPopups(nextPopups);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entities.length]);

  useEffect(() => {
    if (stage === lastStageRef.current) return;
    lastStageRef.current = stage;
    pushPopups([
      {
        id: `stage-${stage}-${new Date().getTime()}`,
        kind: 'stage',
        label: STAGE_DETAIL[stage],
        sub: STAGE_META[stage].prefix,
      },
    ]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage]);

  const tickerCites = cites.slice(-4).reverse();

  return (
    <div className="w-full max-w-lg mx-auto mt-4 space-y-3">
      {/* ── Terminal shell ────────────────────────────────────────────────── */}
      <div className="rounded-2xl border border-white/10 bg-[#0d1117] overflow-hidden">
        {/* Titlebar */}
        <div className="flex items-center gap-2 px-4 py-2.5 border-b border-white/8 bg-[#111827]/60">
          <span className="w-2.5 h-2.5 rounded-full bg-red-500/60" />
          <span className="w-2.5 h-2.5 rounded-full bg-amber-400/60" />
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-500/60" />
          <span className="ml-3 text-xs text-white/30 font-mono truncate max-w-[220px]">{url}</span>
          <span className="ml-auto text-[10px] font-bold uppercase tracking-widest text-white/20 shrink-0">
            cite-ledger scan
          </span>
        </div>

        {/* Stage pipeline */}
        <div className="p-4 font-mono text-sm space-y-1">
          {SCAN_STAGE_ORDER.map((s, i) => {
            const meta = STAGE_META[s];
            const isActive = s === stage;
            const isDone = i < currentIndex;
            const isPending = i > currentIndex;
            const dotColorClass = isDone
              ? 'bg-emerald-400'
              : isActive
                ? meta.color.replace('text-', 'bg-')
                : 'bg-white/15';

            return (
              <motion.div
                key={s}
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: isPending ? 0.22 : 1, x: 0 }}
                transition={{ duration: 0.2, delay: i * 0.04 }}
                className={`flex items-center gap-2 rounded-lg px-2 py-1 transition-all duration-300 ${
                  isActive ? `${meta.bg} ${meta.glow}` : ''
                }`}
              >
                <span className="relative flex h-2 w-2 shrink-0">
                  {isActive && (
                    <span
                      className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-60 ${dotColorClass}`}
                    />
                  )}
                  <span className={`relative inline-flex rounded-full h-2 w-2 ${dotColorClass}`} />
                </span>

                <span
                  className={`shrink-0 text-[11px] ${meta.color} ${isDone ? 'opacity-35' : ''}`}
                >
                  {meta.prefix}
                </span>

                <span
                  className={`text-[12px] flex-1 ${isDone ? 'text-white/30' : isActive ? 'text-white/90' : 'text-white/40'}`}
                >
                  {STAGE_LABEL[s]}
                </span>

                {isActive && s === 'embedding' && cites.length > 0 && (
                  <motion.span
                    key={cites.length}
                    initial={{ scale: 1.35, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    className="text-[10px] text-cyan-400 tabular-nums font-bold"
                  >
                    {cites.length} cites
                  </motion.span>
                )}
                {isActive && s === 'entity_resolving' && entities.length > 0 && (
                  <motion.span
                    key={entities.length}
                    initial={{ scale: 1.35, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    className="text-[10px] text-violet-300 tabular-nums font-bold"
                  >
                    {entities.length} entities
                  </motion.span>
                )}
                {isActive && s === 'scoring' && scoreLive > 0 && (
                  <motion.span
                    key={scoreLive}
                    initial={{ scale: 1.35, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    className="text-[10px] text-amber-300 tabular-nums font-bold"
                  >
                    score {scoreLive}
                  </motion.span>
                )}

                {isDone && <span className="text-emerald-400 text-[11px] ml-auto">&#10003;</span>}
                {isActive && (
                  <svg
                    className="w-3 h-3 text-white/40 animate-spin ml-auto shrink-0"
                    fill="none"
                    viewBox="0 0 24 24"
                  >
                    <circle
                      className="opacity-25"
                      cx="12"
                      cy="12"
                      r="10"
                      stroke="currentColor"
                      strokeWidth="4"
                    />
                    <path
                      className="opacity-75"
                      fill="currentColor"
                      d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
                    />
                  </svg>
                )}
              </motion.div>
            );
          })}
        </div>

        {/* Gradient progress bar + stat counters */}
        <div className="px-4 pb-4 space-y-2 border-t border-white/8 pt-3">
          <div className="flex items-center justify-between text-[11px] text-white/35 mb-1 font-mono">
            <span>pipeline progress</span>
            <span className="tabular-nums">{overallProgress}%</span>
          </div>
          <ProgressBar value={overallProgress} />

          <div className="grid grid-cols-3 gap-2 text-center pt-1">
            <div className="rounded-lg border border-cyan-500/20 bg-cyan-500/5 px-2 py-1.5">
              <div className="text-[9px] text-white/25 uppercase tracking-widest mb-0.5">cites</div>
              <motion.div
                key={cites.length}
                initial={{ scale: 1.25 }}
                animate={{ scale: 1 }}
                className="tabular-nums text-cyan-300 font-bold text-sm"
              >
                {cites.length}
              </motion.div>
            </div>
            <div className="rounded-lg border border-violet-500/20 bg-violet-500/5 px-2 py-1.5">
              <div className="text-[9px] text-white/25 uppercase tracking-widest mb-0.5">
                entities
              </div>
              <motion.div
                key={entities.length}
                initial={{ scale: 1.25 }}
                animate={{ scale: 1 }}
                className="tabular-nums text-violet-300 font-bold text-sm"
              >
                {entities.length}
              </motion.div>
            </div>
            <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-2 py-1.5">
              <div className="text-[9px] text-white/25 uppercase tracking-widest mb-0.5">score</div>
              <motion.div
                key={scoreLive}
                initial={{ scale: 1.25 }}
                animate={{ scale: 1 }}
                className="tabular-nums text-amber-300 font-bold text-sm"
              >
                {scoreLive > 0 ? scoreLive : '\u2014'}
              </motion.div>
            </div>
          </div>
        </div>
      </div>

      {/* ── Evidence popup stream ─────────────────────────────────────────── */}
      <AnimatePresence mode="sync" initial={false}>
        {popups.map((p) => (
          <PopupCard key={p.id} popup={p} onDone={removePopup} />
        ))}
      </AnimatePresence>

      {/* ── Live evidence ticker ──────────────────────────────────────────── */}
      {tickerCites.length > 0 && (
        <div className="rounded-xl border border-white/8 bg-[#0d1117]/80 overflow-hidden">
          <div className="px-3 py-2 border-b border-white/8 flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse" />
            <span className="text-[10px] text-white/25 uppercase tracking-widest font-mono">
              live evidence feed
            </span>
            <span className="ml-auto text-[10px] text-white/20 tabular-nums">
              {cites.length} total
            </span>
          </div>
          <div className="divide-y divide-white/5">
            <AnimatePresence initial={false}>
              {tickerCites.map((c, idx) => (
                <motion.div
                  key={c.id}
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: Math.max(0.2, 1 - idx * 0.22), y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18 }}
                  className="flex items-center gap-2 px-3 py-2"
                >
                  <span
                    className={`shrink-0 w-1.5 h-1.5 rounded-full ${sourceColor(c.source_type)}`}
                  />
                  <span className="text-[11px] text-white/70 flex-1 truncate font-mono">
                    {c.extracted_signal || c.evidence_key || 'evidence fragment'}
                  </span>
                  {c.source_type && (
                    <span className="shrink-0 text-[9px] px-1.5 py-0.5 rounded-full bg-white/8 text-white/45">
                      {c.source_type}
                    </span>
                  )}
                  {typeof c.confidence_score === 'number' && (
                    <span className="shrink-0 text-[9px] text-white/25 tabular-nums">
                      {Math.round(c.confidence_score * 100)}%
                    </span>
                  )}
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        </div>
      )}
    </div>
  );
}

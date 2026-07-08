/**
 * CognitionReplay.tsx, Assembled 3-panel cognition map.
 *
 * Assembles the full system inside MainGrid:
 *   LEFT   → CommitGraph   (history spine)
 *   CENTER → graphSlot     (WebGL / CausalityGraph, caller provides)
 *   RIGHT  → CommitInspector
 *   BOTTOM → TimelineControls
 *
 * The center slot is injectable via `graphSlot` prop so this component
 * has no hard dependency on any specific renderer. Default renders a
 * "watching cursor" info overlay when no slot is provided.
 *
 * useCursorSync (exported hook): bridges replayStore.cursor.seq →
 * debugStore.setReplayIndex so CausalityGraph reacts to commit navigation.
 */

import React, { useEffect, useMemo } from 'react';
import { MainGrid } from '../layout/MainGrid.js';
import CommitGraph from './CommitGraph.js';
import CommitInspector from './CommitInspector.js';
import TimelineControls from './TimelineControls.js';
import { useReplayStore } from '../../stores/replayStore.js';
import { useDebugStore } from '../../stores/debugStore.js';
import '../../styles/cognition-replay.css';

// ── useCursorSync ─────────────────────────────────────────────────────────────
// Syncs replayStore.cursor.seq → debugStore.replayIndex.
// When cursor advances to seq N, find the first debug event with seq >= N
// and set that as the replay point so the CausalityGraph shows matching state.

export function useCursorSync() {
  const cursor = useReplayStore((s) => s.cursor ?? { seq: 0 });
  const events = useDebugStore((s) => s.events);
  const setReplayIndex = useDebugStore((s) => s.setReplayIndex);

  useEffect(() => {
    if (events.length === 0) return;
    // Find first event at or beyond cursor.seq, if none, clamp to last
    const idx = events.findIndex((e) => e.seq >= cursor.seq);
    setReplayIndex(idx >= 0 ? idx : events.length - 1);
  }, [cursor.seq, events, setReplayIndex]);
}

// ── Default center placeholder ────────────────────────────────────────────────

function GraphPlaceholder({ seq }: { seq: number }) {
  return (
    <div className="cr-graph-placeholder">
      <div className="cr-graph-placeholder__inner">
        <div className="cr-graph-placeholder__seq">seq: {seq}</div>
        <div className="cr-graph-placeholder__label">
          Inject <code>graphSlot</code> to attach a renderer.
        </div>
      </div>
    </div>
  );
}

// ── TopBar ────────────────────────────────────────────────────────────────────

function CognitionTopBar({
  actions,
  label = 'Cognition Replay',
  targetUrl,
}: {
  actions?: React.ReactNode;
  label?: string;
  targetUrl?: string;
}) {
  const scanId = useReplayStore((s) => s.scanId);
  const commits = useReplayStore((s) => s.commits);
  const allBranches = useReplayStore((s) => s.allBranches);
  const cursor = useReplayStore((s) => s.cursor ?? { seq: 0 });

  // These counters are replay-graph artifacts derived from scan events,
  // not source-control commits/branches.
  const replaySteps = commits.length;
  const replayTracks = allBranches.length;

  const scanLabel = useMemo(() => {
    if (!scanId) return '';
    try {
      const parsed = new URL(scanId);
      const compactPath =
        parsed.pathname.length > 18 ? `${parsed.pathname.slice(0, 18)}…` : parsed.pathname;
      return `${parsed.hostname}${compactPath === '/' ? '' : compactPath}`;
    } catch {
      return scanId.length > 42 ? `${scanId.slice(0, 42)}…` : scanId;
    }
  }, [scanId]);

  return (
    <>
      <span className="cr-topbar-label">{label}</span>

      {targetUrl && (
        <span className="cr-topbar-scanid" title={targetUrl}>
          page <span className="cr-topbar-scanid-val">{targetUrl}</span>
        </span>
      )}

      {scanId && (
        <span className="cr-topbar-scanid" title={scanId}>
          scan <span className="cr-topbar-scanid-val">{scanLabel}</span>
        </span>
      )}

      <div className="fl-topbar__controls">
        <span className="cr-topbar-stat" title="Derived replay steps from scan events">
          {replaySteps} replay steps
        </span>
        <span className="cr-topbar-stat" title="Derived replay tracks from event lanes">
          {replayTracks} replay tracks
        </span>
        <span className="cr-topbar-stat cr-topbar-stat--seq">#{cursor.seq}</span>
      </div>

      {actions != null && <div className="fl-topbar__controls">{actions}</div>}
    </>
  );
}

// ── CognitionReplay ───────────────────────────────────────────────────────────

interface CognitionReplayProps {
  /**
   * Center panel, typically CausalityGraph or a WebGL renderer.
   * Receives cursor changes via useCursorSync (auto-wired when provided).
   * Omit to render the default placeholder.
   */
  graphSlot?: React.ReactNode;
  className?: string;
  /** When true, the timeline scrubber is hidden (e.g. during live scanning) */
  hideTimeline?: boolean;
  /**
   * Activates stage-primary desktop layout (fl-shell--stage).
   * Desktop: narrow stage rail + graph + deepview panel.
   * Mobile: ignored, stacked layout applies.
   */
  stageMode?: boolean;
  /** Narrow left stage-timeline rail (80px), desktop only in stageMode */
  stageRail?: React.ReactNode;
  /** Contextual evidence panel below graph, desktop only in stageMode */
  stagePanel?: React.ReactNode;
  /** Optional controls rendered on the top bar (e.g. exit/back nav) */
  topBarActions?: React.ReactNode;
  /** Optional top bar label override */
  topBarLabel?: string;
  /** URL currently being scanned/replayed */
  targetUrl?: string;
}

export default function CognitionReplay({
  graphSlot,
  className,
  hideTimeline,
  stageMode = false,
  stageRail,
  stagePanel,
  topBarActions,
  topBarLabel,
  targetUrl,
}: CognitionReplayProps) {
  const cursor = useReplayStore((s) => s.cursor ?? { seq: 0 });

  // Wire replayStore → debugStore automatically when graphSlot is provided
  useCursorSync();

  const center = graphSlot ?? <GraphPlaceholder seq={cursor.seq} />;

  return (
    <MainGrid
      className={className}
      topBar={<CognitionTopBar actions={topBarActions} label={topBarLabel} targetUrl={targetUrl} />}
      left={<CommitGraph />}
      center={center}
      right={<CommitInspector />}
      timeline={hideTimeline ? undefined : <TimelineControls />}
      stageMode={stageMode}
      stageRail={stageRail}
      stagePanel={stagePanel}
    />
  );
}

/**
 * GraphConflictPanel
 *
 * Surfaces low-confidence claims from the knowledge graph for a completed scan.
 * A "conflict" is any claim whose confidence fell below the resolution floor (0.5),
 * meaning competing claims exist and the system could not achieve a verified verdict.
 *
 * These are the exact rows driving the CONTRADICTORY / DEGRADED cluster statuses
 * in the claim resolution engine.
 *
 * Evidence principle: every row is traceable to a scan_id + claim_id from the
 * citation ledger. No fabricated signals are shown here.
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Loader2,
  ShieldAlert,
  RefreshCw,
} from 'lucide-react';
import type { AnalysisResponse } from '@aivis/shared-types';
import { getGraphConflicts, getGraphSubjectResolution } from '../api.js';
import type { GraphConflict, GraphSubjectResolution } from '../api.js';

// ────────────────────────────────────────────────────────────────────────────
// Helpers
// ────────────────────────────────────────────────────────────────────────────

function confidenceLabel(c: number): { label: string; color: string } {
  if (c >= 0.4) return { label: 'degraded', color: 'text-amber-400' };
  return { label: 'conflicted', color: 'text-rose-400' };
}

function shortSource(url: string): string {
  try {
    const { hostname } = new URL(url);
    return hostname.replace(/^www\./, '');
  } catch {
    return url.slice(0, 40);
  }
}

// ────────────────────────────────────────────────────────────────────────────
// Resolution drawer (lazy, opens on demand per conflict row)
// ────────────────────────────────────────────────────────────────────────────

function ResolutionDrawer({ subjectId, predicate }: { subjectId: string; predicate: string }) {
  const [loading, setLoading] = useState(false);
  const [resolution, setResolution] = useState<GraphSubjectResolution | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getGraphSubjectResolution(subjectId, predicate);
      setResolution(data);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load resolution';
      // 404 = no cluster yet, expected for fresh conflicts
      setError(
        msg.includes('404') || msg.includes('No cluster')
          ? 'No resolution cluster exists yet for this predicate.'
          : msg
      );
    } finally {
      setLoading(false);
    }
  }, [subjectId, predicate]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-2 text-xs text-slate-400">
        <Loader2 className="w-3 h-3 animate-spin" />
        Loading resolution candidates…
      </div>
    );
  }

  if (error) {
    return <p className="py-2 text-xs text-slate-500">{error}</p>;
  }

  if (!resolution || resolution.resolutions.length === 0) {
    return <p className="py-2 text-xs text-slate-500">No candidates computed yet.</p>;
  }

  return (
    <div className="mt-2 space-y-1.5">
      <p className="text-[10px] uppercase tracking-wide text-slate-500 mb-2">
        Resolution candidates, {resolution.resolutions.length} total
      </p>
      {resolution.resolutions.map((r) => (
        <div
          key={r.id}
          className="flex items-center justify-between rounded bg-slate-800/60 px-3 py-1.5 text-xs"
        >
          <span className="font-mono text-slate-200 truncate max-w-[60%]">{r.value}</span>
          <div className="flex items-center gap-3 shrink-0">
            <span
              className={
                r.status === 'VERIFIED'
                  ? 'text-emerald-400'
                  : r.status === 'DEGRADED'
                    ? 'text-amber-400'
                    : 'text-rose-400'
              }
            >
              {r.status.toLowerCase()}
            </span>
            <span className="text-slate-400">{(r.probability * 100).toFixed(1)}%</span>
          </div>
        </div>
      ))}
    </div>
  );
}

// ────────────────────────────────────────────────────────────────────────────
// Conflict row
// ────────────────────────────────────────────────────────────────────────────

function ConflictRow({ conflict }: { conflict: GraphConflict }) {
  const [expanded, setExpanded] = useState(false);
  const { label, color } = confidenceLabel(conflict.confidence);

  return (
    <div className="rounded-lg border border-slate-700/40 bg-slate-800/30 overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((p) => !p)}
        className="w-full flex items-start gap-3 px-4 py-3 text-left hover:bg-slate-700/20 transition-colors"
      >
        <div className="mt-0.5 shrink-0">
          {expanded ? (
            <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
          )}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-mono text-xs text-slate-300 bg-slate-700/50 px-1.5 py-0.5 rounded">
              {conflict.predicate}
            </span>
            <span className={`text-xs font-medium ${color}`}>{label}</span>
          </div>
          <p className="mt-1 text-sm text-white truncate">{conflict.object_value}</p>
        </div>

        <div className="shrink-0 text-right">
          <p className={`text-sm font-semibold tabular-nums ${color}`}>
            {(conflict.confidence * 100).toFixed(0)}%
          </p>
          <p className="text-[10px] text-slate-500">confidence</p>
        </div>
      </button>

      {expanded && (
        <div className="px-4 pb-4 pt-0 border-t border-slate-700/30 text-xs">
          <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 text-slate-400">
            <span>Subject ID</span>
            <span className="font-mono text-slate-300 truncate">{conflict.subject_id}</span>
            <span>Claim ID</span>
            <span className="font-mono text-slate-300 truncate">{conflict.id.slice(0, 18)}…</span>
            <span>Source</span>
            <a
              href={conflict.source_url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1 text-sky-400 hover:text-sky-300 truncate"
            >
              {shortSource(conflict.source_url)}
              <ExternalLink className="w-3 h-3 shrink-0" />
            </a>
            <span>Recorded</span>
            <span className="text-slate-300">
              {new Date(conflict.created_at).toLocaleDateString(undefined, {
                year: 'numeric',
                month: 'short',
                day: 'numeric',
              })}
            </span>
          </div>

          <div className="mt-4">
            <p className="text-[10px] uppercase tracking-wide text-slate-500 mb-1">
              Cluster resolution state
            </p>
            <ResolutionDrawer subjectId={conflict.subject_id} predicate={conflict.predicate} />
          </div>
        </div>
      )}
    </div>
  );
}

// ────────────────────────────────────────────────────────────────────────────
// Main component
// ────────────────────────────────────────────────────────────────────────────

interface GraphConflictPanelProps {
  /** Full analysis result, used to extract the scan_id */
  result: AnalysisResponse;
  className?: string;
}

export default function GraphConflictPanel({ result, className = '' }: GraphConflictPanelProps) {
  const scanId: string | null =
    (result as any).rag_pipeline?.scan_id ?? result.timeline_scan_id ?? null;

  const [loading, setLoading] = useState(false);
  const [conflicts, setConflicts] = useState<GraphConflict[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!scanId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await getGraphConflicts(scanId);
      setConflicts(data.conflicts);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load conflicts';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [scanId]);

  useEffect(() => {
    load();
  }, [load]);

  // No scan_id means the graph pipeline didn't run for this audit (observer tier, etc.)
  if (!scanId) return null;

  return (
    <section
      className={`rounded-xl border border-slate-700/40 bg-slate-900/60 overflow-hidden ${className}`}
    >
      {/* Header */}
      <div className="flex items-center justify-between px-5 py-4 border-b border-slate-700/30">
        <div className="flex items-center gap-2.5">
          <ShieldAlert className="w-4 h-4 text-amber-400" />
          <div>
            <h3 className="text-sm font-semibold text-white">Claim Conflicts</h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Claims from this scan where the resolution engine found competing evidence
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700/40 transition-colors disabled:opacity-40"
          title="Refresh conflicts"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Body */}
      <div className="px-5 py-4">
        {loading && !conflicts && (
          <div className="flex items-center gap-2 text-sm text-slate-400 py-4">
            <Loader2 className="w-4 h-4 animate-spin" />
            Loading conflict data…
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 text-sm text-rose-300 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            {error}
          </div>
        )}

        {conflicts && conflicts.length === 0 && (
          <div className="py-4 text-center">
            <p className="text-sm font-medium text-emerald-400">No claim conflicts detected</p>
            <p className="text-xs text-slate-500 mt-1">
              All claims in this scan met the confidence floor (&gt;50%).
            </p>
          </div>
        )}

        {conflicts && conflicts.length > 0 && (
          <>
            <div className="flex items-center gap-2 mb-4">
              <span className="text-xs font-medium text-amber-400 bg-amber-400/10 border border-amber-400/20 px-2 py-0.5 rounded-full">
                {conflicts.length} conflict{conflicts.length !== 1 ? 's' : ''}
              </span>
              <span className="text-xs text-slate-500">, confidence below 50% threshold</span>
            </div>
            <div className="space-y-2">
              {conflicts.map((c) => (
                <ConflictRow key={c.id} conflict={c} />
              ))}
            </div>
            <p className="mt-4 text-[11px] text-slate-600">
              Scan ID: <span className="font-mono">{scanId}</span>
            </p>
          </>
        )}
      </div>
    </section>
  );
}

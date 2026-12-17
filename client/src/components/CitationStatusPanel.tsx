/**
 * CitationStatusPanel.tsx
 *
 * Typed, truthful states for the Signal-tier citation-results surface.
 *
 * Replaces blank conditional rendering with explicit states derived from the
 * persisted `answer_presence_status` field and the presence of real
 * `answer_presence` data. Only counts that come from persisted records are
 * shown — never mocked zeroes or "no citations found" when no test ran.
 */
import React from 'react';
import { AlertTriangle, Clock, CheckCircle2, XCircle, Loader2, Eye } from 'lucide-react';

export type CitationStatus =
  | 'not_entitled'
  | 'not_started'
  | 'awaiting_confirmation'
  | 'queued'
  | 'running'
  | 'partial'
  | 'completed'
  | 'failed'
  | 'unavailable_for_legacy_audit';

interface CitationStatusPanelProps {
  status: CitationStatus;
  /** Persisted counts, if any. */
  completedScenarios?: number;
  approvedScenarios?: number;
  /** Human-safe detail line. */
  detail?: string;
}

const STATUS_META: Record<
  CitationStatus,
  { label: string; tone: CitationTone; icon: React.ElementType }
> = {
  not_entitled: { label: 'Citation testing requires the Alignment plan', tone: 'slate', icon: Eye },
  not_started: {
    label: 'Citation testing has not started for this audit',
    tone: 'slate',
    icon: Clock,
  },
  awaiting_confirmation: {
    label: 'Awaiting confirmation before citation testing',
    tone: 'amber',
    icon: Clock,
  },
  queued: { label: 'Citation testing queued', tone: 'amber', icon: Loader2 },
  running: { label: 'Citation testing in progress', tone: 'cyan', icon: Loader2 },
  partial: { label: 'Citation testing partially complete', tone: 'amber', icon: AlertTriangle },
  completed: { label: 'Citation testing complete', tone: 'emerald', icon: CheckCircle2 },
  failed: { label: 'Citation testing failed', tone: 'red', icon: XCircle },
  unavailable_for_legacy_audit: {
    label: 'Citation data unavailable for this legacy audit',
    tone: 'slate',
    icon: Clock,
  },
};

type CitationTone = 'amber' | 'cyan' | 'emerald' | 'red' | 'slate';

const TONE_CLASSES: Record<CitationTone, string> = {
  amber: 'border-amber-500/25 bg-amber-500/[0.05] text-amber-300',
  cyan: 'border-cyan-500/25 bg-cyan-500/[0.05] text-cyan-300',
  emerald: 'border-emerald-500/25 bg-emerald-500/[0.05] text-emerald-300',
  red: 'border-red-500/25 bg-red-500/[0.05] text-red-300',
  slate: 'border-white/10 bg-white/[0.02] text-white/60',
};

export default function CitationStatusPanel({
  status,
  completedScenarios,
  approvedScenarios,
  detail,
}: CitationStatusPanelProps) {
  const meta = STATUS_META[status];
  const Icon = meta.icon;
  const toneClass = TONE_CLASSES[meta.tone];

  return (
    <div className={`rounded-3xl border ${toneClass} p-8`}>
      <div className="flex items-start gap-3">
        <Icon
          className={`h-5 w-5 shrink-0 mt-0.5 ${status === 'running' || status === 'queued' ? 'animate-spin' : ''}`}
        />
        <div className="min-w-0">
          <p className="text-sm font-semibold">{meta.label}</p>
          {typeof completedScenarios === 'number' && typeof approvedScenarios === 'number' && (
            <p className="text-xs mt-1.5 opacity-80">
              Completed: {completedScenarios} of {approvedScenarios} approved scenarios.
            </p>
          )}
          {detail && <p className="text-xs mt-1.5 opacity-70 leading-relaxed">{detail}</p>}
        </div>
      </div>
    </div>
  );
}

/**
 * Derive a typed citation status from the persisted audit result.
 * Only uses real persisted fields — never fabricates counts.
 */
export function deriveCitationStatus(
  answerPresence: unknown,
  answerPresenceStatus: 'pending' | 'ready' | 'failed' | 'unavailable' | 'skipped' | undefined,
  tier: string
): CitationStatus {
  // Not entitled to citation testing. Matches the server: live citation
  // probing runs from Alignment up (isMeasurementEligible).
  if (tier !== 'alignment' && tier !== 'signal' && tier !== 'agency' && tier !== 'scorefix') {
    return 'not_entitled';
  }

  // No status field at all → legacy audit without citation pipeline.
  if (!answerPresenceStatus) {
    return answerPresence ? 'completed' : 'unavailable_for_legacy_audit';
  }

  switch (answerPresenceStatus) {
    case 'ready':
      return answerPresence ? 'completed' : 'partial';
    case 'pending':
      return 'running';
    case 'failed':
      return 'failed';
    default:
      return 'unavailable_for_legacy_audit';
  }
}

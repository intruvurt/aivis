/**
 * ResultView.tsx
 *
 * RESULT phase renderer.
 * Staggered section reveals match the scan-experience energy.
 * Fixed schema: ScorePanel → insight header → findings → snippets →
 * recommendation → hard blockers → evidence → dimension analysis → gate.
 */

import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../../stores/authStore.js';
import { ScorePanel } from './ScorePanel.js';
import { EvidencePanel } from './EvidencePanel.js';
import { CiteLedgerLayers } from '../CiteLedgerLayers.js';
import { useScan } from '../../context/ScanContext.js';
import { apiFetch } from '../../utils/api.js';
import CitationCausalityGraph from '../CitationCausalityGraph.js';
import type { ScanResult } from '../../machines/scanMachine.js';

interface Props {
  result: ScanResult;
}

// ── Security helpers ──────────────────────────────────────────────────────────

const SENSITIVE_PATTERNS: RegExp[] = [
  /-----BEGIN [A-Z ]+PRIVATE KEY-----/i,
  /\b(?:api[_-]?key|secret|password|token)\b\s*[:=]\s*[^\s]{8,}/i,
  /\b\d{3}-\d{2}-\d{4}\b/,
  /\b(?:\d[ -]*?){13,19}\b/,
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i,
];

// Control characters are stripped from display URLs on purpose.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\x00-\x1f\x7f]/g;

function sanitizeDisplayUrl(raw: string): string {
  const trimmed = String(raw || '')
    .trim()
    .replace(CONTROL_CHARS, '');
  if (!trimmed) return 'unknown-source';
  try {
    const parsed = new URL(trimmed);
    return `${parsed.hostname}${parsed.pathname}`.slice(0, 120);
  } catch {
    return trimmed.slice(0, 120);
  }
}

function redactSensitiveSnippet(text: string): { redacted: string; flagged: boolean } {
  let flagged = false;
  let output = String(text || '').trim();
  for (const pattern of SENSITIVE_PATTERNS) {
    if (pattern.test(output)) {
      flagged = true;
      output = output.replace(pattern, '[REDACTED-SENSITIVE]');
    }
  }
  return { redacted: output, flagged };
}

// ── Section animation wrapper ─────────────────────────────────────────────────

function Section({
  children,
  delay = 0,
  className = '',
}: {
  children: React.ReactNode;
  delay?: number;
  className?: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.38, delay, ease: [0.16, 1, 0.3, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

// ── Finding row ───────────────────────────────────────────────────────────────

function FindingRow({ text, index }: { text: string; index: number }) {
  return (
    <motion.div
      initial={{ opacity: 0, x: -8 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.3, delay: 0.45 + index * 0.06 }}
      className="flex items-start gap-2.5"
    >
      <span className="w-1.5 h-1.5 rounded-full bg-red-400 mt-[5px] shrink-0" />
      <span className="text-sm text-white/65 text-left leading-snug">{text}</span>
    </motion.div>
  );
}

// ── Dimension card ────────────────────────────────────────────────────────────

function DimensionCard({ f, index }: { f: any; index: number }) {
  const statusMap = {
    present: {
      border: 'border-emerald-400/20',
      bg: 'bg-emerald-500/6',
      text: 'text-emerald-300',
      dot: 'bg-emerald-400',
    },
    partial: {
      border: 'border-amber-400/20',
      bg: 'bg-amber-500/6',
      text: 'text-amber-300',
      dot: 'bg-amber-400',
    },
    absent: {
      border: 'border-red-400/20',
      bg: 'bg-red-500/6',
      text: 'text-red-300',
      dot: 'bg-red-400',
    },
  };
  const st = statusMap[f.status as keyof typeof statusMap] ?? statusMap.absent;

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: 0.65 + index * 0.055 }}
      className={`rounded-xl border px-3 py-2.5 ${st.border} ${st.bg}`}
    >
      <div className={`flex items-center gap-2 mb-1 ${st.text}`}>
        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${st.dot}`} />
        <span className="text-[10px] font-bold uppercase tracking-widest opacity-80">
          {f.dimensionLabel || f.dimension}
        </span>
        {typeof f.weight === 'number' && (
          <span className="text-[9px] opacity-40 ml-auto">{f.weight}%</span>
        )}
      </div>
      <p className={`text-xs leading-relaxed opacity-85 ${st.text}`}>{f.statement}</p>
    </motion.div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

export function ResultView({ result }: Props) {
  const { reset } = useScan();
  const { isAuthenticated } = useAuthStore();
  const navigate = useNavigate();
  const [escalationState, setEscalationState] = useState<'idle' | 'sending' | 'sent' | 'failed'>(
    'idle'
  );
  const lastEscalationKeyRef = useRef<string>('');

  const findings = Array.isArray(result.findings) ? result.findings : [];
  const hardBlockers = Array.isArray(result.hard_blockers) ? result.hard_blockers : [];
  const cites = Array.isArray(result.cites) ? result.cites : [];
  const displayUrl = sanitizeDisplayUrl(result.url);

  const scores = {
    crawl: result.scores.crawl ?? null,
    semantic: result.scores.semantic ?? null,
    authority: result.scores.authority ?? null,
  };

  const snippetItems = useMemo(
    () =>
      cites
        .slice(0, 3)
        .map((cite) => {
          const raw = cite.extracted_signal || cite.raw_evidence || '';
          const short = raw.length > 220 ? `${raw.slice(0, 220)}…` : raw;
          const safe = redactSensitiveSnippet(short);
          return {
            id: cite.id,
            evidenceKey: cite.evidence_key,
            snippet: safe.redacted,
            flagged: safe.flagged,
          };
        })
        .filter((item) => item.snippet.length > 0),
    [cites]
  );

  const flaggedSnippetItems = useMemo(
    () => snippetItems.filter((item) => item.flagged).slice(0, 3),
    [snippetItems]
  );

  const escalationKey = useMemo(() => {
    const keyParts = flaggedSnippetItems.map((item) => `${item.evidenceKey}:${item.id}`);
    return `${displayUrl}|${keyParts.join('|')}`;
  }, [displayUrl, flaggedSnippetItems]);

  const hasSensitiveExposureRisk = flaggedSnippetItems.length > 0;

  useEffect(() => {
    if (!hasSensitiveExposureRisk || !isAuthenticated) return;
    if (!escalationKey || escalationKey === lastEscalationKeyRef.current) return;

    let cancelled = false;
    lastEscalationKeyRef.current = escalationKey;
    setEscalationState('sending');

    (async () => {
      try {
        const response = await apiFetch('/api/support/escalations/sensitive-snippet', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: result.url,
            snippets: flaggedSnippetItems.map((item) => ({
              evidenceKey: item.evidenceKey,
              snippet: item.snippet,
              flagged: item.flagged,
            })),
            citeCount: cites.length,
            findingCount: findings.length,
          }),
        });
        if (!cancelled) setEscalationState(response.ok ? 'sent' : 'failed');
      } catch {
        if (!cancelled) setEscalationState('failed');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    hasSensitiveExposureRisk,
    isAuthenticated,
    escalationKey,
    result.url,
    flaggedSnippetItems,
    cites.length,
    findings.length,
  ]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
      className="result-grid mt-4 w-full max-w-5xl mx-auto px-0 sm:px-3"
    >
      <div className="rounded-2xl border border-white/10 bg-[#111827]/60 backdrop-blur-sm p-4 text-left shadow-2xl shadow-black/40 sm:p-8 space-y-5">
        {/* ── 0. What we verified — real counts, before the score ──────── */}
        <Section delay={0}>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pb-1 border-b border-white/5">
            <span className="text-[10px] text-white/30 font-bold uppercase tracking-widest">
              Verified from your live page
            </span>
            <span className="text-[11px] text-cyan-300/70 font-mono tabular-nums">
              {cites.length} evidence fragment{cites.length === 1 ? '' : 's'}
            </span>
            <span className="text-[11px] text-white/40 font-mono tabular-nums">
              {findings.length} finding{findings.length === 1 ? '' : 's'}
            </span>
            {hardBlockers.length > 0 && (
              <span className="text-[11px] text-red-400/80 font-mono tabular-nums">
                {hardBlockers.length} blocker{hardBlockers.length === 1 ? '' : 's'}
              </span>
            )}
          </div>
        </Section>

        {/* ── 1. Score reveal ──────────────────────────────────────────── */}
        <ScorePanel overall={result.score} scores={scores} />

        {/* ── 1b. Interpretation Ledger entry point ───────────────────── */}
        {result.audit_id && (
          <Section delay={0.16}>
            <Link
              to={`/app/interpretation-ledger/${result.audit_id}`}
              state={{ result }}
              className="group flex items-center justify-between w-full px-4 py-3 rounded-xl border border-[#22ff6e]/18 bg-[#22ff6e]/4 hover:border-[#22ff6e]/35 hover:bg-[#22ff6e]/8 transition-all"
            >
              <div className="flex items-center gap-3">
                <div className="w-7 h-7 rounded-lg bg-[#22ff6e]/10 border border-[#22ff6e]/20 flex items-center justify-center">
                  <svg
                    className="w-3.5 h-3.5 text-[#22ff6e]"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
                    />
                  </svg>
                </div>
                <div>
                  <p className="text-[11px] font-bold text-[#dfffe9] uppercase tracking-wider">
                    Interpretation Ledger
                  </p>
                  <p className="text-[10px] text-white/35">
                    8-family diagnostic profile · entity graph · evidence trail
                  </p>
                </div>
              </div>
              <svg
                className="w-4 h-4 text-[#22ff6e]/40 group-hover:text-[#22ff6e]/70 transition-colors flex-shrink-0"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M9 5l7 7-7 7"
                />
              </svg>
            </Link>
          </Section>
        )}

        {/* ── 2. Cite Ledger telemetry layers ─────────────────────────── */}
        <Section delay={0.2}>
          <CiteLedgerLayers
            input={{
              overallScore: result.score,
              citationModelRank: (result as any).citation_model_rank,
              groundedFindings: Array.isArray(result.grounded_findings)
                ? result.grounded_findings
                : undefined,
            }}
          />
        </Section>

        {/* ── 3. Citation causality graph (when present) ─────────────── */}
        {result.causality_graph && result.causality_graph.nodes.length > 0 && (
          <Section delay={0.25}>
            <CitationCausalityGraph
              graph={result.causality_graph}
              citationProbability={
                (result as any).citation_model_rank?.citationProbability ?? undefined
              }
              grade={(result as any).citation_model_rank?.grade ?? undefined}
            />
          </Section>
        )}

        {/* ── 4. Status header ─────────────────────────────────────────── */}
        <Section delay={0.3}>
          <p className="text-white font-bold text-base sm:text-lg leading-tight">
            {result.status_line}
          </p>
          <p className="text-white/30 text-xs font-mono mt-0.5 break-all sm:truncate">
            {displayUrl}
          </p>
          {result.grounded_summary && (
            <p className="text-sm text-white/50 leading-relaxed mt-2 whitespace-pre-line">
              {result.grounded_summary}
            </p>
          )}
        </Section>

        {/* ── 5. Sensitive exposure alert ──────────────────────────────── */}
        {hasSensitiveExposureRisk && (
          <Section delay={0.33}>
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-400/30">
              <p className="text-[10px] text-amber-300 font-bold uppercase tracking-widest mb-1">
                Sensitive Exposure Alert
              </p>
              <p className="text-xs text-amber-100/80">
                Potential sensitive patterns detected in parsed snippets — redacted above. Escalate
                for security review before sharing this replay.
              </p>
              <p className="text-[11px] text-amber-200/80 mt-2">
                {isAuthenticated
                  ? escalationState === 'sending'
                    ? 'Escalation in progress…'
                    : escalationState === 'sent'
                      ? 'Escalated to backend support queue.'
                      : escalationState === 'failed'
                        ? 'Escalation failed. Submit manually via Support.'
                        : 'Preparing escalation…'
                  : 'Sign in to auto-escalate this alert.'}
              </p>
            </div>
          </Section>
        )}

        {/* ── 6. Findings ──────────────────────────────────────────────── */}
        <Section delay={0.38}>
          <p className="text-[10px] text-white/30 font-bold uppercase tracking-widest mb-2">
            Findings
          </p>
          <div className="space-y-2">
            {findings.length > 0 ? (
              findings.map((finding, i) => <FindingRow key={i} text={finding} index={i} />)
            ) : (
              <div className="flex items-start gap-2.5">
                <span className="w-1.5 h-1.5 rounded-full bg-cyan-300 mt-[5px] shrink-0" />
                <span className="text-sm text-white/55 text-left">
                  Scan completed with limited findings. Run a deeper audit or upload draft material
                  in the full analyzer for richer extraction coverage.
                </span>
              </div>
            )}
          </div>
        </Section>

        {/* ── 7. Parsed source snippets ─────────────────────────────────── */}
        {snippetItems.length > 0 && (
          <Section delay={0.5}>
            <div className="p-3.5 rounded-xl bg-cyan-500/[0.06] border border-cyan-300/15">
              <p className="text-[10px] text-cyan-200 font-bold uppercase tracking-widest mb-2.5">
                Parsed source snippets
              </p>
              <div className="space-y-2">
                {snippetItems.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-lg border border-white/8 bg-black/20 px-3 py-2"
                  >
                    <p className="text-[10px] text-cyan-300/70 mb-1 font-mono">
                      {item.evidenceKey}
                    </p>
                    <p className="text-xs text-white/70 leading-relaxed">{item.snippet}</p>
                  </div>
                ))}
              </div>
            </div>
          </Section>
        )}

        {/* ── 8. Top fix recommendation ─────────────────────────────────── */}
        {result.recommendation && (
          <Section delay={0.55}>
            <div className="flex items-start gap-3 p-3.5 rounded-xl bg-emerald-500/[0.07] border border-emerald-400/15">
              <div className="w-7 h-7 rounded-full bg-emerald-500/15 border border-emerald-400/25 flex items-center justify-center shrink-0 mt-0.5">
                <svg
                  className="w-3.5 h-3.5 text-emerald-400"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2.5}
                    d="M5 13l4 4L19 7"
                  />
                </svg>
              </div>
              <div className="text-left">
                <p className="text-[10px] text-emerald-400 font-bold uppercase tracking-widest mb-1">
                  Top Fix
                </p>
                <p className="text-sm text-emerald-200/85 leading-snug">{result.recommendation}</p>
              </div>
            </div>
          </Section>
        )}

        {/* ── 9. Hard blockers ──────────────────────────────────────────── */}
        {hardBlockers.length > 0 && (
          <Section delay={0.58}>
            <div className="p-3.5 rounded-xl bg-red-500/[0.07] border border-red-400/15">
              <p className="text-[10px] text-red-400 font-bold uppercase tracking-widest mb-2">
                Hard blockers — capping your score
              </p>
              <div className="space-y-1.5">
                {hardBlockers.map((b, i) => (
                  <p key={i} className="text-sm text-red-300/70 text-left flex items-start gap-2">
                    <span className="text-red-500 mt-0.5 shrink-0">·</span>
                    {b}
                  </p>
                ))}
              </div>
            </div>
          </Section>
        )}

        {/* ── 10. Evidence panel ────────────────────────────────────────── */}
        {cites.length > 0 && (
          <Section delay={0.6}>
            <EvidencePanel cites={cites} />
          </Section>
        )}

        {/* ── 11. Dimension analysis ────────────────────────────────────── */}
        {Array.isArray(result.grounded_findings) && result.grounded_findings.length > 0 && (
          <Section delay={0.63}>
            <p className="text-[10px] text-cyan-200 font-bold uppercase tracking-widest mb-2.5">
              Dimension Analysis
            </p>
            <div className="space-y-2">
              {result.grounded_findings.slice(0, 7).map((f: any, i: number) => (
                <DimensionCard key={i} f={f} index={i} />
              ))}
            </div>
          </Section>
        )}

        {/* ── 12. Hard gate: unlock full audit ──────────────────────────── */}
        <Section delay={0.7}>
          <div className="relative rounded-xl border border-white/8 bg-[#0a0a14]/80 p-5 overflow-hidden text-center">
            {/* Frosted overlay */}
            <div className="absolute inset-0 backdrop-blur-sm bg-[#060607]/65 z-10 flex flex-col items-center justify-center gap-3 px-4">
              <div className="flex items-center gap-2 mb-1">
                <svg
                  className="w-4 h-4 text-violet-400/70"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
                  />
                </svg>
                <p className="text-white/45 text-xs text-center">
                  This scan extracted{' '}
                  {cites.length > 0 ? `${cites.length} evidence fragments` : 'surface evidence'}{' '}
                  from one page. The full audit covers category breakdowns, the complete BRAG
                  evidence chain, and fix priorities not included in this preview.
                </p>
              </div>
              <Link
                to={
                  isAuthenticated
                    ? '/app/analyze'
                    : `/auth?redirect=/app/analyze&url=${encodeURIComponent(result.url)}`
                }
                className="inline-flex items-center gap-2 bg-gradient-to-r from-cyan-500 to-violet-600 text-white px-5 py-2.5 rounded-full text-sm font-semibold hover:from-cyan-400 hover:to-violet-500 transition-all shadow-lg shadow-violet-500/25"
              >
                Unlock full audit, free
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M14 5l7 7m0 0l-7 7m7-7H3"
                  />
                </svg>
              </Link>
            </div>
            {/* Blurred skeleton behind overlay */}
            <div
              className="space-y-2.5 opacity-30 select-none pointer-events-none"
              aria-hidden="true"
            >
              <div className="h-3 bg-white/10 rounded w-3/4" />
              <div className="h-3 bg-white/10 rounded w-1/2" />
              <div className="h-3 bg-white/10 rounded w-2/3" />
              <div className="h-7 bg-white/5 rounded mt-3" />
              <div className="h-3 bg-white/10 rounded w-5/6" />
            </div>
          </div>
        </Section>

        {/* ── 13. Reset ─────────────────────────────────────────────────── */}
        <Section delay={0.74}>
          <button
            type="button"
            onClick={() => {
              reset();
              navigate('/landing', { replace: false });
            }}
            className="w-full text-xs text-white/20 hover:text-white/45 transition-colors py-1"
          >
            ← Scan another URL
          </button>
        </Section>
      </div>
    </motion.div>
  );
}

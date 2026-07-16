/**
 * InterpretationLedgerPage.tsx
 * /app/interpretation-ledger/:auditId
 *
 * Pure renderer. Reads the server-generated InterpretationModel from the
 * stored audit JSONB and passes it to display components. Contains ZERO
 * derivation logic — all scoring is computed once by interpretationEngine.ts.
 *
 * Data flow:
 *   GET /api/audits/:id → AnalysisResponse (with interpretation_model)
 *   → InterpretationModel (server-generated, immutable)
 *   → DiagnosticRadar / DiagnosticGraph (pure renderers)
 */
import React, { useEffect, useState } from 'react';
import { useNavigate, useParams, useLocation, Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Activity, Shield, AlertTriangle, FileText, Info } from 'lucide-react';
import AppPageFrame from '../components/AppPageFrame.js';
import { DiagnosticGraph } from '../components/scan/DiagnosticGraph.js';
import { DiagnosticRadar } from '../components/scan/DiagnosticRadar.js';
import { auditService } from '../services/auditService.js';
import Spinner from '../components/Spinner.js';
import type {
  InterpretationModel,
  RadarAxisScore,
  EntityRef,
  CausalityGraph,
  GroundedFinding,
} from '@aivis/shared-types';
import { usePageMeta } from '../hooks/usePageMeta.js';

type Tab = 'profile' | 'graph' | 'evidence';

/** Extract InterpretationModel from the raw API response (DB row + AnalysisResponse). */
function extractFromAuditRow(raw: Record<string, any>): {
  model: InterpretationModel | null;
  url: string;
  auditId: string;
  entities: EntityRef[];
  causality: CausalityGraph | undefined;
  groundedFindings: GroundedFinding[];
  visibilityScore: number;
} {
  const inner = raw.result && typeof raw.result === 'object' ? raw.result : {};
  const merged = { ...raw, ...inner };

  return {
    model: merged.interpretation_model ?? null,
    url: merged.url ?? '',
    auditId: merged.audit_id ?? merged.id ?? '',
    entities: (merged.entities ?? []) as EntityRef[],
    causality: merged.causality_graph as CausalityGraph | undefined,
    groundedFindings: (merged.grounded_findings ?? []) as GroundedFinding[],
    visibilityScore: Number(merged.visibility_score ?? merged.score ?? 0),
  };
}

export default function InterpretationLedgerPage() {
  const { auditId } = useParams<{ auditId: string }>();
  const location = useLocation();
  const navigate = useNavigate();

  // If navigated from ResultView with result in state, use it directly
  const stateResult = (location.state as any)?.result ?? null;

  const [data, setData] = useState(() => (stateResult ? extractFromAuditRow(stateResult) : null));
  const [loading, setLoading] = useState(!data);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<Tab>('profile');

  usePageMeta({
    title: 'Interpretation Ledger · AiVIS Cite Ledger',
    description:
      'Machine-readability diagnostics and immutable evidence record of how LLMs interpret your entity.',
    path: `/app/interpretation-ledger/${auditId ?? ''}`,
  });

  useEffect(() => {
    if (data || !auditId) return;
    setLoading(true);
    auditService
      .getAuditById(auditId)
      .then((raw: any) => setData(extractFromAuditRow(raw)))
      .catch((e: Error) => setError(e.message ?? 'Failed to load audit'))
      .finally(() => setLoading(false));
  }, [auditId, data]);

  if (loading) {
    return (
      <AppPageFrame title="Interpretation Ledger">
        <div className="flex items-center justify-center h-64">
          <Spinner size="lg" />
        </div>
      </AppPageFrame>
    );
  }

  if (error || !data) {
    return (
      <AppPageFrame title="Interpretation Ledger">
        <div className="flex flex-col items-center justify-center h-64 gap-4 text-center">
          <AlertTriangle className="w-10 h-10 text-amber-400" />
          <p className="text-white/60 text-sm">{error ?? 'Audit not found.'}</p>
          <button onClick={() => navigate(-1)} className="text-[#22ff6e] text-sm underline">
            Go back
          </button>
        </div>
      </AppPageFrame>
    );
  }

  const {
    model,
    url,
    auditId: resolvedAuditId,
    entities,
    causality,
    groundedFindings,
    visibilityScore,
  } = data;

  // When InterpretationModel is absent (old audit pre-engine), show a clear notice
  // rather than silently showing wrong data.
  const modelMissing = !model;
  const criticalCount = model?.critical_count ?? 0;

  return (
    <AppPageFrame title="Interpretation Ledger">
      {/* Header strip */}
      <div className="border-b border-[color:var(--border)] bg-[rgba(13,18,16,0.6)] px-6 py-4">
        <div className="max-w-7xl mx-auto flex items-start justify-between gap-4 flex-wrap">
          <div className="min-w-0">
            <div className="flex items-center gap-2 mb-1">
              <Shield className="w-4 h-4 text-[#22ff6e]" />
              <span className="text-[10px] font-bold uppercase tracking-widest text-[#22ff6e]">
                Interpretation Ledger
              </span>
              {criticalCount > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[9px] font-bold uppercase bg-red-500/10 border border-red-500/25 text-red-300">
                  <AlertTriangle className="w-3 h-3" />
                  {criticalCount} critical {criticalCount === 1 ? 'failure' : 'failures'}
                </span>
              )}
            </div>
            <p className="text-white/40 text-xs font-mono truncate max-w-[480px]">{url}</p>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            {resolvedAuditId && (
              <Link
                to={`/app/audits/${resolvedAuditId}`}
                className="flex items-center gap-1.5 text-[11px] text-white/50 hover:text-white transition-colors"
              >
                <FileText className="w-3.5 h-3.5" />
                Full audit report
              </Link>
            )}
            <Link
              to={`/app/graph/${resolvedAuditId ?? ''}`}
              className="flex items-center gap-1.5 text-[11px] text-white/50 hover:text-white transition-colors"
            >
              <Activity className="w-3.5 h-3.5" />
              Provenance graph
            </Link>
          </div>
        </div>
      </div>

      {/* Tab bar */}
      <div className="border-b border-[color:var(--border)] bg-[rgba(13,18,16,0.4)] px-6">
        <div className="max-w-7xl mx-auto flex gap-0">
          {(
            [
              { id: 'profile', label: 'Diagnostic Profile' },
              { id: 'graph', label: 'Entity Graph' },
              { id: 'evidence', label: 'Evidence Trail' },
            ] as { id: Tab; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`px-5 py-3.5 text-[11px] font-semibold uppercase tracking-wider border-b-2 transition-all ${
                activeTab === tab.id
                  ? 'border-[#22ff6e] text-[#dfffe9]'
                  : 'border-transparent text-white/35 hover:text-white/65'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Content */}
      <div className="max-w-7xl mx-auto px-6 py-8">
        <AnimatePresence mode="wait">
          {/* ── Diagnostic Profile ── */}
          {activeTab === 'profile' && (
            <motion.div
              key="profile"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.25 }}
              className="grid grid-cols-1 lg:grid-cols-2 gap-8"
            >
              {modelMissing ? (
                <div className="lg:col-span-2 flex flex-col items-center justify-center h-48 border border-dashed border-white/10 rounded-xl gap-3">
                  <Info className="w-8 h-8 text-white/20" />
                  <p className="text-[11px] text-white/40 uppercase tracking-widest font-mono text-center">
                    Interpretation model not available
                  </p>
                  <p className="text-[10px] text-white/25 text-center max-w-xs">
                    This audit was run before the interpretation engine was deployed. Re-run the
                    scan to generate a full interpretation diagnostic.
                  </p>
                  <div className="text-[10px] text-white/30 font-mono">
                    Overall visibility score: {visibilityScore}/100
                  </div>
                </div>
              ) : (
                <>
                  {/* Left: radar */}
                  <div className="bg-[rgba(13,18,16,0.7)] border border-[color:var(--border)] rounded-xl p-6">
                    <DiagnosticRadar axes={model!.radar} />
                  </div>

                  {/* Right: failure class cards */}
                  <div className="space-y-4">
                    <h3 className="text-[11px] font-bold uppercase tracking-widest text-white/35 mb-4">
                      Failure Classes
                    </h3>
                    {model!.radar.map((a: RadarAxisScore) => (
                      <div
                        key={a.key}
                        className={`p-4 rounded-lg border ${
                          a.failureClass
                            ? 'border-red-500/20 bg-red-500/5'
                            : 'border-[color:var(--border)] bg-[rgba(13,18,16,0.5)]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2 mb-1">
                          <span className="text-[11px] font-semibold text-white">{a.label}</span>
                          <span
                            className="text-[9px] font-black px-1.5 py-0.5 rounded flex-shrink-0"
                            style={{
                              background: a.failureClass ? '#ef444420' : '#22ff6e15',
                              color: a.failureClass ? '#f87171' : '#22ff6e',
                              border: `1px solid ${a.failureClass ? '#ef444440' : '#22ff6e30'}`,
                            }}
                          >
                            {a.failureClass ? a.grade : 'PASS'}
                          </span>
                        </div>
                        {a.failureClass && (
                          <p className="text-[10px] font-mono text-red-300/60 mb-1.5">
                            {a.failureClass}
                          </p>
                        )}
                        <p className="text-[11px] text-white/40 leading-relaxed">
                          {a.evidenceSummary}
                        </p>
                        {/* Evidence anchors */}
                        {a.evidence.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-2">
                            {a.evidence.slice(0, 4).map((ref, ri) => (
                              <span
                                key={ri}
                                className="text-[9px] font-mono text-white/20 bg-white/4 px-1.5 py-0.5 rounded border border-white/8"
                                title={`${ref.field} = ${ref.value}`}
                              >
                                {ref.field.split('.').pop()}: {String(ref.value).slice(0, 12)}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </>
              )}
            </motion.div>
          )}

          {/* ── Entity Graph ── */}
          {activeTab === 'graph' && (
            <motion.div
              key="graph"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.25 }}
            >
              {entities.length > 0 || causality ? (
                <div style={{ height: 540 }}>
                  <DiagnosticGraph entities={entities} causality={causality} />
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center h-64 border border-dashed border-white/10 rounded-xl gap-3">
                  <Activity className="w-10 h-10 text-white/10" />
                  <p className="text-[11px] text-white/30 uppercase tracking-widest font-mono">
                    No entity data in this audit
                  </p>
                  <p className="text-[10px] text-white/20">
                    Entity extraction requires a live scan (not a cached report).
                  </p>
                </div>
              )}

              {entities.length > 0 && (
                <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {(['source', 'signal', 'fact', 'relationship'] as const).map((t) => {
                    const count = entities.filter((e) => e.type === t).length;
                    return (
                      <div
                        key={t}
                        className="flex items-center gap-2 text-[10px] text-white/40 bg-white/3 border border-white/8 rounded-lg px-3 py-2"
                      >
                        <span
                          className="w-2 h-2 rounded-full flex-shrink-0"
                          style={{
                            background: {
                              source: '#22ff6e',
                              signal: '#ffb830',
                              fact: '#60a5fa',
                              relationship: '#a78bfa',
                            }[t],
                          }}
                        />
                        <span className="capitalize">{t}</span>
                        <span className="ml-auto font-mono">{count}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </motion.div>
          )}

          {/* ── Evidence Trail ── */}
          {activeTab === 'evidence' && (
            <motion.div
              key="evidence"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.25 }}
              className="space-y-3"
            >
              {groundedFindings.length > 0 ? (
                groundedFindings.map((gf: GroundedFinding, i: number) => (
                  <motion.div
                    key={i}
                    initial={{ opacity: 0, x: -6 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: i * 0.04 }}
                    className={`p-4 rounded-lg border ${
                      gf.status === 'present'
                        ? 'border-[#22ff6e]/20 bg-[#22ff6e]/4'
                        : gf.status === 'partial'
                          ? 'border-amber-500/20 bg-amber-500/4'
                          : 'border-red-500/20 bg-red-500/4'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <span
                        className={`mt-0.5 w-2 h-2 rounded-full flex-shrink-0 ${
                          gf.status === 'present'
                            ? 'bg-[#22ff6e]'
                            : gf.status === 'partial'
                              ? 'bg-amber-400'
                              : 'bg-red-400'
                        }`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-white/50">
                            {gf.dimensionLabel ?? gf.dimension}
                          </span>
                          <span
                            className={`text-[9px] font-mono px-1.5 py-0.5 rounded uppercase ${
                              gf.status === 'present'
                                ? 'text-[#22ff6e] bg-[#22ff6e]/10'
                                : gf.status === 'partial'
                                  ? 'text-amber-300 bg-amber-500/10'
                                  : 'text-red-300 bg-red-500/10'
                            }`}
                          >
                            {gf.status}
                          </span>
                          {typeof gf.weight === 'number' && (
                            <span className="text-[9px] text-white/20 font-mono">
                              w={Math.round(gf.weight * 100)}%
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-white/65 leading-relaxed">{gf.statement}</p>
                        {Array.isArray(gf.evidenceKeys) && gf.evidenceKeys.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-2">
                            {gf.evidenceKeys.map((k: string) => (
                              <span
                                key={k}
                                className="text-[9px] font-mono text-white/25 bg-white/4 px-1.5 py-0.5 rounded border border-white/8"
                              >
                                {k}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </motion.div>
                ))
              ) : (
                <div className="flex flex-col items-center justify-center h-48 border border-dashed border-white/10 rounded-xl gap-3">
                  <FileText className="w-8 h-8 text-white/10" />
                  <p className="text-[11px] text-white/30 uppercase tracking-widest font-mono">
                    No grounded evidence in this audit
                  </p>
                  <p className="text-[10px] text-white/20 text-center max-w-xs">
                    Run a full scan to generate target-grounded evidence statements.
                  </p>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </AppPageFrame>
  );
}

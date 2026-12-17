/**
 * AUDIT RESULT PAGE
 *
 * Displays the authenticated user's audit result using the evidence-first ReportCard.
 * Fetches from /api/audits/:id endpoint directly without transformation.
 *
 * URL: /result/:auditId
 */

import React, { useEffect, useMemo, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Loader2,
  Lock,
  RotateCcw,
  Download,
  Share2,
  FileText,
  Code2,
} from 'lucide-react';
import type { AnalysisResponse, AuditResult } from '@aivis/shared-types';

import { API_URL } from '../config.js';
import { usePageMeta } from '../hooks/usePageMeta.js';
import EvidenceFirstReportCard from '../components/EvidenceFirstReportCard.js';
import GraphConflictPanel from '../components/GraphConflictPanel.js';
import { useAuthStore } from '../stores/authStore.js';

interface AuditResponse {
  id: string;
  url: string;
  user_id: string;
  created_at: string;
  updated_at?: string;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  visibility_score?: number;
  result?: AnalysisResponse | AuditResult;
  error?: string;
  [key: string]: unknown;
}

export default function AuditResultPage() {
  const { auditId } = useParams<{ auditId: string }>();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [audit, setAudit] = useState<AuditResponse | null>(null);
  const [reanalyzing, setReanalyzing] = useState(false);
  const [viewMode, setViewMode] = useState<'summary' | 'technical'>('summary');
  const userTier = String(useAuthStore((s) => s.user?.tier || 'observer')).toLowerCase();
  const isPaid = userTier === 'alignment' || userTier === 'signal' || userTier === 'agency';

  const provenance = useMemo(() => {
    if (!audit?.result) return null;

    const result = audit.result as AnalysisResponse & Record<string, unknown>;
    const metadata =
      result.metadata && typeof result.metadata === 'object'
        ? (result.metadata as Record<string, unknown>)
        : {};

    const pickString = (...candidates: unknown[]): string => {
      for (const value of candidates) {
        if (typeof value === 'string' && value.trim().length > 0) return value;
      }
      return 'not emitted';
    };

    const firstEvidenceId = result.recommendations?.find(
      (item) => Array.isArray(item.evidence_ids) && item.evidence_ids.length > 0
    )?.evidence_ids?.[0];

    return {
      crawlSnapshotHash: pickString(
        metadata.crawl_snapshot_hash,
        metadata.snapshot_hash,
        metadata.content_hash,
        result.brag_validation?.root_hash
      ),
      extractionTimestamp: pickString(result.analyzed_at, audit.created_at),
      modelConsensusVersion: pickString(
        metadata.model_consensus_version,
        metadata.consensus_version,
        result.analysis_version,
        result.analysis_integrity?.triple_check_enabled ? 'triple-check-enabled' : undefined
      ),
      scoringEngineRevision: pickString(
        metadata.scoring_engine_revision,
        metadata.scoring_revision,
        result.analysis_version,
        result.brag_validation?.gate_version
      ),
      ledgerRecordId: pickString(
        result.brag_validation?.audit_id,
        result.audit_id,
        result.timeline_scan_id,
        audit.id
      ),
      evidenceId: pickString(firstEvidenceId),
    };
  }, [audit]);

  const javascriptDetection = useMemo(() => {
    if (!audit?.result || typeof audit.result !== 'object') return null;

    const resultRecord = audit.result as unknown as Record<string, unknown>;
    const scrapeRecord =
      resultRecord.scrape && typeof resultRecord.scrape === 'object'
        ? (resultRecord.scrape as Record<string, unknown>)
        : null;

    const candidate =
      (resultRecord.javascript_detection as AnalysisResponse['javascript_detection']) ||
      (resultRecord.javascriptDetection as AnalysisResponse['javascript_detection']) ||
      (scrapeRecord?.javascript_detection as AnalysisResponse['javascript_detection']) ||
      (scrapeRecord?.javascriptDetection as AnalysisResponse['javascript_detection']) ||
      null;

    if (!candidate || typeof candidate !== 'object') return null;
    return candidate;
  }, [audit]);

  const javascriptRemediation = useMemo(() => {
    if (!javascriptDetection) return null;

    const lostPct = Number(javascriptDetection.crawl_simulation_js?.lost_content_percentage || 0);
    const hydrateDelta = Number(
      javascriptDetection.hydration_completion_detection?.hydration_delta || 0
    );

    if (javascriptDetection.classification === 'crawler_invisible_mode') {
      return {
        gap: 'Primary page meaning is not reliably visible to non-JS crawlers.',
        evidence: `Crawl loss is ${lostPct}% and classification is crawler invisible mode.`,
        fix: 'Render core answer blocks in server HTML (title context, definition, FAQ entities) before hydration and keep JS-only content as enhancement.',
      };
    }
    if (javascriptDetection.classification === 'csr_dependent_spa') {
      return {
        gap: 'Core entity claims are loaded after script execution in a CSR-dependent shell.',
        evidence: `Hydration delta is ${Math.round(hydrateDelta * 100)}% with elevated JS dependency score.`,
        fix: 'Move citation-critical copy into SSR/SSG output, keep page-level JSON-LD static, and avoid script-gated first-meaning content.',
      };
    }
    if (javascriptDetection.classification === 'hybrid_rendered') {
      return {
        gap: 'Hybrid rendering still leaves measurable content lag between initial and hydrated states.',
        evidence: `Hydration delta is ${Math.round(hydrateDelta * 100)}% with partial crawl-time content drift.`,
        fix: 'Prioritize entity summary, services, and direct-answer sections in initial HTML; defer non-critical UI fragments to client hydration.',
      };
    }

    return {
      gap: 'No severe JavaScript visibility barrier detected.',
      evidence: `JS risk score is ${javascriptDetection.js_risk_score}/100 with static-indexable classification.`,
      fix: 'Maintain SSR-first structure and monitor for regressions when shipping new client bundles or route transitions.',
    };
  }, [javascriptDetection]);

  // Page meta for SEO
  const pageMeta = useMemo(() => {
    if (audit?.result) {
      const result = audit.result;
      let domain: string;
      try {
        const urlStr = result.url || 'Unknown';
        domain = new URL(urlStr).hostname;
      } catch {
        domain = audit.url || 'Audit';
      }
      const timestamp = new Date(audit.created_at).toLocaleDateString();
      return {
        title: `Audit Result: ${domain}`,
        description: `Evidence-first audit result for ${domain}. Analyzed ${timestamp}.`,
        path: `/result/${auditId}`,
      };
    }
    return {
      title: 'Audit Result',
      description: 'View your evidence-first AI visibility audit result.',
      path: `/result/${auditId}`,
    };
  }, [audit, auditId]);

  usePageMeta(pageMeta);

  // Fetch audit result
  useEffect(() => {
    if (!auditId) {
      setError('Missing audit ID');
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30_000); // 30s timeout

    (async () => {
      try {
        setLoading(true);
        setError(null);

        const endpoint = `${API_URL || ''}/api/audits/${encodeURIComponent(auditId)}`;
        const response = await fetch(endpoint, {
          method: 'GET',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          signal: controller.signal,
        });

        if (!response.ok) {
          if (response.status === 401) {
            setError('Please log in to view this audit');
            return;
          }
          if (response.status === 403) {
            setError('You do not have permission to view this audit');
            return;
          }
          if (response.status === 404) {
            setError('Audit not found');
            return;
          }
          const payload = await response.json().catch(() => ({}));
          throw new Error(payload?.error || `Failed to load audit (HTTP ${response.status})`);
        }

        const data: AuditResponse = await response.json();
        setAudit(data);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to load audit result';
        if (err instanceof DOMException && err.name === 'AbortError') {
          setError('Request timeout. Please try again.');
        } else {
          setError(message);
        }
      } finally {
        clearTimeout(timeout);
        setLoading(false);
      }
    })();

    return () => {
      controller.abort();
      clearTimeout(timeout);
    };
  }, [auditId]);

  // Handle re-analyze
  const handleReanalyze = async () => {
    if (!audit?.url) return;

    try {
      setReanalyzing(true);

      // POST to /api/analyze with the URL
      const response = await fetch(`${API_URL || ''}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          url: audit.url,
          forceRefresh: true,
        }),
      });

      if (!response.ok) {
        throw new Error(`Re-analysis failed (HTTP ${response.status})`);
      }

      // A re-analysis saves a new audit row and keeps the old one. Reloading
      // this page would show the old audit again, so go to the new one when
      // the response names it, or to the report list (newest first) otherwise.
      const body = await response.json().catch(() => null);
      const newAuditId: unknown = body?.audit_id ?? body?.auditId;
      if (typeof newAuditId === 'string' && newAuditId && newAuditId !== auditId) {
        navigate(`/result/${encodeURIComponent(newAuditId)}`);
      } else {
        navigate('/app/reports');
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Re-analysis failed';
      alert(message);
    } finally {
      setReanalyzing(false);
    }
  };

  // Handle view evidence, navigate to evidence registry filtered by this audit
  const handleViewEvidence = () => {
    navigate(`/app/evidence?auditId=${auditId}`);
  };

  // Handle compare, navigate to analytics showing this audit's score in context
  const handleCompare = () => {
    navigate(`/app/analytics?highlight=${auditId}`);
  };

  // Render
  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 text-white">
      {/* Header/Breadcrumb */}
      <header className="border-b border-slate-700/30 sticky top-0 z-40 bg-slate-900/80 backdrop-blur-sm">
        <div className="max-w-4xl mx-auto px-4 py-4 flex items-center gap-4">
          <button
            onClick={() => navigate(-1)}
            className="p-2 rounded-lg hover:bg-slate-700/30 transition-colors"
            title="Go back"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="flex-1">
            <h1 className="font-bold text-lg">Citation Observability Result</h1>
            {audit?.status && <p className="text-xs text-slate-400">Status: {audit.status}</p>}
          </div>
        </div>
      </header>

      {/* Main content */}
      <main className="max-w-4xl mx-auto px-4 py-8">
        {/* Loading state */}
        {loading && (
          <div className="flex flex-col items-center justify-center py-16">
            <Loader2 className="w-8 h-8 animate-spin text-emerald-400 mb-4" />
            <p className="text-slate-300">Loading citation observability result...</p>
          </div>
        )}

        {/* Error state */}
        {error && !loading && (
          <div className="bg-rose-500/10 border border-rose-500/20 rounded-lg p-6 flex gap-3">
            <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-rose-300 mb-1">Error loading result</p>
              <p className="text-sm text-rose-200">{error}</p>
              {error.includes('Please log in') && (
                <button
                  onClick={() => navigate('/login')}
                  className="mt-3 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 rounded-lg font-medium transition-colors"
                >
                  Go to login
                </button>
              )}
            </div>
          </div>
        )}

        {/* Audit result - NOT YET COMPLETE state */}
        {audit && audit.status !== 'completed' && !loading && (
          <div className="bg-amber-500/10 border border-amber-500/20 rounded-lg p-6 flex gap-3">
            <AlertCircle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-amber-300 mb-1">Audit still processing</p>
              <p className="text-sm text-amber-200">
                {audit.status === 'pending' && 'Analysis is queued and will start shortly.'}
                {audit.status === 'processing' &&
                  'Analysis is running. Refresh the page to check for updates.'}
                {audit.status === 'failed' && `Analysis failed: ${audit.error || 'Unknown error'}`}
              </p>
              <button
                onClick={() => window.location.reload()}
                className="mt-3 px-4 py-2 bg-amber-600 hover:bg-amber-700 rounded-lg font-medium transition-colors flex items-center gap-2"
              >
                <RotateCcw className="w-4 h-4" /> Refresh
              </button>
            </div>
          </div>
        )}

        {/* Audit result - COMPLETED */}
        {audit && audit.status === 'completed' && audit.result && (
          <>
            {/* View mode toggle */}
            <div className="mb-6 flex items-center gap-1 rounded-xl border border-white/10 bg-slate-900/50 p-1 w-fit">
              <button
                onClick={() => setViewMode('summary')}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                  viewMode === 'summary'
                    ? 'bg-[#22ff6e]/15 text-[#22ff6e]'
                    : 'text-white/50 hover:text-white/80'
                }`}
              >
                <FileText className="h-3.5 w-3.5" /> Summary
              </button>
              <button
                onClick={() => setViewMode('technical')}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                  viewMode === 'technical'
                    ? 'bg-cyan-500/15 text-cyan-300'
                    : 'text-white/50 hover:text-white/80'
                }`}
              >
                <Code2 className="h-3.5 w-3.5" /> Technical
                {!isPaid && <Lock className="h-3 w-3 ml-0.5 opacity-70" />}
              </button>
            </div>

            {/* Evidence-first report card (always visible, tier-gated internally) */}
            <EvidenceFirstReportCard
              result={audit.result}
              auditId={audit.id}
              onReanalyze={handleReanalyze}
              onViewEvidence={handleViewEvidence}
              onCompare={handleCompare}
              className="mb-8"
              hideActions={reanalyzing}
              userTier={userTier}
            />

            {/* Technical breakdown — alignment+ only */}
            {viewMode === 'technical' && !isPaid && (
              <div className="mb-8 rounded-xl border border-amber-400/25 bg-gradient-to-br from-amber-500/[0.08] to-orange-500/[0.04] p-6 text-center">
                <Lock className="mx-auto mb-3 h-8 w-8 text-amber-400/80" />
                <p className="text-base font-semibold text-white">
                  Technical breakdown is an Alignment feature
                </p>
                <p className="mt-1.5 text-sm text-white/60">
                  Get full provenance chains, JavaScript detection details, claim conflict panels,
                  and specific fix implementations.
                </p>
                <div className="mt-4 flex flex-col sm:flex-row gap-3 justify-center">
                  <Link
                    to="/pricing"
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-amber-500 px-5 py-2.5 text-sm font-bold text-black hover:bg-amber-400 transition-colors"
                  >
                    Upgrade to Alignment
                  </Link>
                  <button
                    onClick={() => setViewMode('summary')}
                    className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/15 px-5 py-2.5 text-sm font-medium text-white/70 hover:text-white hover:border-white/30 transition-colors"
                  >
                    Back to Summary
                  </button>
                </div>
              </div>
            )}

            {viewMode === 'technical' && isPaid && (
              <>
                <section className="mb-8 rounded-xl border border-emerald-400/20 bg-emerald-500/[0.06] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-[10px] uppercase tracking-[0.16em] text-emerald-300/80">
                        AiVIS Cite Ledger v0.1
                      </p>
                      <p className="text-sm font-semibold text-emerald-100/90">
                        Verification chain for bot input, processing, and output attribution
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
                    <div className="rounded-lg border border-white/10 bg-slate-900/45 p-3">
                      <p className="uppercase tracking-wide text-slate-400">Input</p>
                      <p className="mt-1 text-slate-200">
                        Render fingerprint from audited URL and timestamped crawl context.
                      </p>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-slate-900/45 p-3">
                      <p className="uppercase tracking-wide text-slate-400">Processing</p>
                      <p className="mt-1 text-slate-200">
                        Extraction graph and interpretation pass with evidence-linked issue
                        modeling.
                      </p>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-slate-900/45 p-3">
                      <p className="uppercase tracking-wide text-slate-400">Output</p>
                      <p className="mt-1 text-slate-200">
                        Citation probability profile, competitor displacement map, and deterministic
                        fix path.
                      </p>
                    </div>
                  </div>
                </section>

                {javascriptDetection && javascriptRemediation && (
                  <section className="mb-8 rounded-xl border border-cyan-400/20 bg-cyan-500/[0.05] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-[10px] uppercase tracking-[0.16em] text-cyan-300/80">
                          JavaScript Detection Layer
                        </p>
                        <p className="text-sm font-semibold text-cyan-100/90">
                          {javascriptDetection.classification.replace(/_/g, ' ')} • risk{' '}
                          {javascriptDetection.js_risk_score}/100
                        </p>
                        <p className="mt-1 max-w-2xl text-xs text-cyan-100/75">
                          This score is not a quality grade. It measures one thing only: how likely
                          AI crawlers are to miss your real content because it depends on JavaScript
                          execution.
                        </p>
                      </div>
                      <div className="rounded-lg border border-white/15 bg-slate-900/45 px-3 py-2 text-xs text-slate-200">
                        Crawl loss:{' '}
                        {javascriptDetection.crawl_simulation_js.lost_content_percentage}%
                      </div>
                    </div>

                    <div className="mt-3 rounded-lg border border-white/10 bg-slate-900/45 p-3 text-xs text-slate-200">
                      <p className="font-semibold text-slate-100">Why this is on every audit</p>
                      <p className="mt-1 text-slate-300">
                        Every audit can look good on surface SEO but still fail AI retrieval if key
                        answers load too late. We include this check every time so scores are
                        comparable across scans and so invisible rendering blockers are caught
                        early.
                      </p>
                    </div>

                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
                      <div className="rounded-lg border border-white/10 bg-slate-900/45 p-3">
                        <p className="uppercase tracking-wide text-slate-400">Gap</p>
                        <p className="mt-1 text-slate-200">{javascriptRemediation.gap}</p>
                      </div>
                      <div className="rounded-lg border border-white/10 bg-slate-900/45 p-3">
                        <p className="uppercase tracking-wide text-slate-400">Evidence</p>
                        <p className="mt-1 text-slate-200">{javascriptRemediation.evidence}</p>
                      </div>
                      <div className="rounded-lg border border-white/10 bg-slate-900/45 p-3">
                        <p className="uppercase tracking-wide text-slate-400">Fix</p>
                        <p className="mt-1 text-slate-200">{javascriptRemediation.fix}</p>
                      </div>
                    </div>
                  </section>
                )}

                {/* Claim conflict panel */}
                {'visibility_score' in audit.result && (
                  <GraphConflictPanel
                    result={audit.result as import('@aivis/shared-types').AnalysisResponse}
                    className="mb-8"
                  />
                )}
              </>
            )}

            {/* Additional actions */}
            <div className="flex flex-col gap-3 sm:flex-row sm:gap-4">
              <button
                disabled={reanalyzing}
                onClick={handleReanalyze}
                className="flex-1 px-4 py-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium transition-colors flex items-center justify-center gap-2"
              >
                <RotateCcw className="w-4 h-4" /> Re-analyze
              </button>

              <button
                onClick={() => {
                  if (!audit) return;
                  const exportPayload = {
                    id: audit.id,
                    url: audit.url,
                    analyzed_at: audit.created_at,
                    visibility_score: audit.visibility_score,
                    result: audit.result,
                  };
                  const blob = new Blob([JSON.stringify(exportPayload, null, 2)], {
                    type: 'application/json',
                  });
                  const link = document.createElement('a');
                  link.href = URL.createObjectURL(blob);
                  const domain = (() => {
                    try {
                      return new URL(audit.url || '').hostname;
                    } catch {
                      return 'audit';
                    }
                  })();
                  link.download = `aivis-audit-${domain}-${audit.id.slice(0, 8)}.json`;
                  link.click();
                  URL.revokeObjectURL(link.href);
                }}
                className="flex-1 px-4 py-3 rounded-lg bg-slate-700 hover:bg-slate-600 text-white font-medium transition-colors flex items-center justify-center gap-2"
              >
                <Download className="w-4 h-4" /> Export
              </button>

              <button
                onClick={async () => {
                  // Generate a shareable link, use the public report path if one exists,
                  // otherwise fall back to copying the current URL
                  const base = window.location.origin;
                  const shareUrl = `${base}/report/${audit?.id ?? auditId}`;
                  try {
                    await navigator.clipboard.writeText(shareUrl);
                    // Show transient feedback without a full alert
                    const btn = document.activeElement as HTMLButtonElement;
                    const orig = btn.textContent;
                    btn.textContent = '✓ Copied!';
                    setTimeout(() => {
                      if (btn.textContent === '✓ Copied!') btn.textContent = orig;
                    }, 1800);
                  } catch {
                    window.prompt('Copy this share link:', shareUrl);
                  }
                }}
                className="flex-1 px-4 py-3 rounded-lg bg-slate-700 hover:bg-slate-600 text-white font-medium transition-colors flex items-center justify-center gap-2"
              >
                <Share2 className="w-4 h-4" /> Share
              </button>
            </div>

            {/* Evidence provenance */}
            {provenance && (
              <div className="mt-6 rounded-lg border border-slate-700/40 bg-slate-900/50 p-4">
                <h3 className="text-sm font-semibold text-slate-200 mb-3">Evidence Provenance</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="rounded-md bg-slate-800/60 p-3">
                    <p className="text-slate-400 uppercase tracking-wide">Crawl snapshot hash</p>
                    <p className="font-mono text-slate-200 mt-1 break-all">
                      {provenance.crawlSnapshotHash}
                    </p>
                  </div>
                  <div className="rounded-md bg-slate-800/60 p-3">
                    <p className="text-slate-400 uppercase tracking-wide">Extraction timestamp</p>
                    <p className="font-mono text-slate-200 mt-1 break-all">
                      {provenance.extractionTimestamp}
                    </p>
                  </div>
                  <div className="rounded-md bg-slate-800/60 p-3">
                    <p className="text-slate-400 uppercase tracking-wide">
                      Model consensus version
                    </p>
                    <p className="font-mono text-slate-200 mt-1 break-all">
                      {provenance.modelConsensusVersion}
                    </p>
                  </div>
                  <div className="rounded-md bg-slate-800/60 p-3">
                    <p className="text-slate-400 uppercase tracking-wide">
                      Scoring engine revision
                    </p>
                    <p className="font-mono text-slate-200 mt-1 break-all">
                      {provenance.scoringEngineRevision}
                    </p>
                  </div>
                  <div className="rounded-md bg-slate-800/60 p-3">
                    <p className="text-slate-400 uppercase tracking-wide">Ledger record ID</p>
                    <p className="font-mono text-slate-200 mt-1 break-all">
                      {provenance.ledgerRecordId}
                    </p>
                  </div>
                  <div className="rounded-md bg-slate-800/60 p-3">
                    <p className="text-slate-400 uppercase tracking-wide">Evidence ID</p>
                    <p className="font-mono text-slate-200 mt-1 break-all">
                      {provenance.evidenceId}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Metadata footer */}
            <div className="mt-8 pt-6 border-t border-slate-700/30 text-xs text-slate-500">
              <p>
                Audit ID: <span className="font-mono">{audit.id}</span>
              </p>
              <p>
                Created:{' '}
                {new Date(audit.created_at).toLocaleString(undefined, {
                  year: 'numeric',
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </p>
            </div>
          </>
        )}
      </main>
    </div>
  );
}

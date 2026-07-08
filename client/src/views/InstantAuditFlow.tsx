/**
 * InstantAuditFlow.tsx
 *
 * Zero-friction AI visibility detection workflow:
 * - URL input with smart defaults
 * - Real-time execution theater
 * - Evidence dashboard with BRAG scores and findings
 * - Hardening action planner with projected impact
 *
 * Evidence-first design: every insight links to citation ledger or is explicitly marked as missing evidence.
 */

import React, { useState, useCallback } from 'react';
import { AlertCircle, CheckCircle2, Zap, TrendingUp } from 'lucide-react';
import { CANONICAL_DIMENSION_META, type CanonicalDimensionMeta } from '@aivis/shared-types';
import toast from 'react-hot-toast';
import InstantAuditInput from '../components/audit/InstantAuditInput.js';
import LiveAuditTheater from '../components/audit/LiveAuditTheater.js';
import EvidenceDashboard from '../components/audit/EvidenceDashboard.js';
import HardeningPlanner from '../components/audit/HardeningPlanner.js';
import CompetitorBenchmarkPanel, {
  type BenchmarkAttributionInsights,
  type BenchmarkHeatmapCell,
  type BenchmarkSummaryRow,
} from '../components/audit/CompetitorBenchmarkPanel.js';

export interface AuditState {
  stage: 'input' | 'executing' | 'complete' | 'error';
  url?: string;
  scanId?: string;
  executionProgress: number;
  currentStage?: string;
  braScore?: number;
  findings: Finding[];
  hardeningActions: HardeningAction[];
  benchmarkScanId?: string;
  benchmarkSummaryRows: BenchmarkSummaryRow[];
  benchmarkHeatmapCells: BenchmarkHeatmapCell[];
  benchmarkAttributionInsights?: BenchmarkAttributionInsights | null;
  error?: string;
}

export interface Finding {
  id: string;
  title: string;
  severity: 'critical' | 'high' | 'medium' | 'low';
  dimension: BRAGDimension;
  evidence: EvidenceSnippet[];
  explanation: string;
  missingSince?: number; // timestamp
}

export interface EvidenceSnippet {
  source: string;
  excerpt: string;
  confidence: number;
  modelFamily?: string;
}

export interface HardeningAction {
  id: string;
  title: string;
  category: 'schema' | 'content' | 'structure' | 'entity' | 'citation';
  effort: 'quick' | 'medium' | 'complex';
  projectedImpact: number; // 0-100
  confidence: number; // 0-100
  description: string;
  autoFixAvailable: boolean;
  dependsOn?: string[];
}

export type BRAGDimension = CanonicalDimensionMeta['key'];

const InstantAuditFlow: React.FC = () => {
  const [auditState, setAuditState] = useState<AuditState>({
    stage: 'input',
    executionProgress: 0,
    findings: [],
    hardeningActions: [],
    benchmarkSummaryRows: [],
    benchmarkHeatmapCells: [],
    benchmarkAttributionInsights: null,
  });

  const handleAuditStart = useCallback(async (url: string) => {
    setAuditState((prev) => ({
      ...prev,
      stage: 'executing',
      url,
      executionProgress: 0,
    }));

    try {
      // Call the instant audit API
      const response = await fetch('/api/v1/audit/instant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });

      if (!response.ok) {
        throw new Error(`Audit failed: ${response.statusText}`);
      }

      const data = await response.json();

      // Stream progress via SSE or poll for results
      const progressResult = await pollAuditProgress(data.scanId);

      const benchmarkResult = await loadBenchmark(url);

      setAuditState((prev) => ({
        ...prev,
        stage: 'complete',
        scanId: data.scanId,
        braScore: progressResult.braScore,
        findings: progressResult.findings,
        hardeningActions: progressResult.hardeningActions,
        benchmarkScanId: benchmarkResult.scanId,
        benchmarkSummaryRows: benchmarkResult.summaryRows,
        benchmarkHeatmapCells: benchmarkResult.heatmapCells,
        benchmarkAttributionInsights: benchmarkResult.attributionInsights,
        executionProgress: 100,
      }));

      toast.success('Audit complete! Evidence loaded.');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      setAuditState((prev) => ({
        ...prev,
        stage: 'error',
        error: message,
      }));
      toast.error(message);
    }
  }, []);

  const pollAuditProgress = async (
    scanId: string
  ): Promise<{ braScore: number; findings: Finding[]; hardeningActions: HardeningAction[] }> => {
    let complete = false;
    let lastData: any = null;
    while (!complete) {
      const res = await fetch(`/api/v1/audit/${scanId}/progress`);
      const data = await res.json();
      lastData = data;
      setAuditState((prev) => ({
        ...prev,
        executionProgress: data.progress || 0,
        currentStage: data.currentStage,
      }));
      complete = data.complete || false;
      if (!complete) {
        await new Promise((r) => setTimeout(r, 1000));
      }
    }

    return {
      braScore: Number(lastData?.braScore || 0),
      findings: Array.isArray(lastData?.findings) ? lastData.findings : [],
      hardeningActions: Array.isArray(lastData?.hardeningActions) ? lastData.hardeningActions : [],
    };
  };

  const loadBenchmark = async (
    targetUrl: string
  ): Promise<{
    scanId: string;
    summaryRows: BenchmarkSummaryRow[];
    heatmapCells: BenchmarkHeatmapCell[];
    attributionInsights: BenchmarkAttributionInsights | null;
  }> => {
    try {
      const initRes = await fetch('/api/v1/benchmark/init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetUrl, includeAutoDiscovery: true }),
      });
      if (!initRes.ok) {
        throw new Error('Benchmark init failed');
      }

      const initData = await initRes.json();
      const scanId = String(initData?.scanId || '');
      if (!scanId) {
        throw new Error('Benchmark scan id missing');
      }

      const [summaryRes, heatmapRes, attributionRes] = await Promise.all([
        fetch(`/api/v1/benchmark/${scanId}/summary`),
        fetch(`/api/v1/benchmark/${scanId}/platform-heatmap`),
        fetch(`/api/v1/benchmark/${scanId}/attribution-insights`),
      ]);

      if (!summaryRes.ok || !heatmapRes.ok || !attributionRes.ok) {
        throw new Error('Benchmark fetch failed');
      }

      const summaryData = await summaryRes.json();
      const heatmapData = await heatmapRes.json();
      const attributionData = await attributionRes.json();

      return {
        scanId,
        summaryRows: Array.isArray(summaryData?.rows) ? summaryData.rows : [],
        heatmapCells: Array.isArray(heatmapData?.cells) ? heatmapData.cells : [],
        attributionInsights: attributionData || null,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Benchmark loading failed';
      toast.error(message);
      return {
        scanId: '',
        summaryRows: [],
        heatmapCells: [],
        attributionInsights: null,
      };
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 text-white">
      {/* Header */}
      <div className="border-b border-slate-700 bg-slate-900/50 backdrop-blur">
        <div className="max-w-6xl mx-auto px-6 py-6">
          <div className="flex items-center gap-3 mb-2">
            <Zap className="w-6 h-6 text-blue-400" />
            <h1 className="text-2xl font-bold">AI Visibility Audit</h1>
          </div>
          <p className="text-slate-400">
            Evidence-backed detection of why AI models cite or don't cite your content
          </p>
        </div>
      </div>

      {/* Main content */}
      <div className="max-w-6xl mx-auto px-6 py-12">
        {auditState.stage === 'input' && <InstantAuditInput onStart={handleAuditStart} />}

        {auditState.stage === 'executing' && (
          <LiveAuditTheater
            url={auditState.url!}
            progress={auditState.executionProgress}
            currentStage={auditState.currentStage}
          />
        )}

        {auditState.stage === 'complete' && (
          <>
            {/* Success banner */}
            <div className="mb-8 bg-green-900/30 border border-green-500/30 rounded-lg p-4 flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-green-400 flex-shrink-0 mt-0.5" />
              <div>
                <h3 className="font-semibold text-green-300">Audit Complete</h3>
                <p className="text-sm text-green-300/70">
                  Scan ID: {auditState.scanId} • All evidence committed to immutable ledger
                </p>
              </div>
            </div>

            {/* BRAG Score and Evidence Dashboard */}
            <EvidenceDashboard
              braScore={auditState.braScore || 0}
              findings={auditState.findings}
              url={auditState.url!}
            />

            {auditState.benchmarkSummaryRows.length > 0 && (
              <div className="mt-12">
                <CompetitorBenchmarkPanel
                  summaryRows={auditState.benchmarkSummaryRows}
                  heatmapCells={auditState.benchmarkHeatmapCells}
                  attributionInsights={auditState.benchmarkAttributionInsights}
                />
              </div>
            )}

            {/* Hardening Action Planner */}
            <div className="mt-12">
              <div className="flex items-center gap-2 mb-6">
                <TrendingUp className="w-5 h-5 text-amber-400" />
                <h2 className="text-xl font-semibold">Hardening Roadmap</h2>
              </div>
              <HardeningPlanner actions={auditState.hardeningActions} />
            </div>

            {/* Restart button */}
            <div className="mt-12 flex justify-center">
              <button
                onClick={() =>
                  setAuditState({
                    stage: 'input',
                    executionProgress: 0,
                    findings: [],
                    hardeningActions: [],
                    benchmarkSummaryRows: [],
                    benchmarkHeatmapCells: [],
                    benchmarkAttributionInsights: null,
                  })
                }
                className="px-6 py-3 bg-blue-600 hover:bg-blue-700 rounded-lg font-medium transition"
              >
                Run Another Audit
              </button>
            </div>
          </>
        )}

        {auditState.stage === 'error' && (
          <div className="bg-red-900/30 border border-red-500/30 rounded-lg p-6 flex items-start gap-4">
            <AlertCircle className="w-5 h-5 text-red-400 flex-shrink-0 mt-0.5" />
            <div className="flex-1">
              <h3 className="font-semibold text-red-300">Audit Failed</h3>
              <p className="text-sm text-red-300/70 mt-1">{auditState.error}</p>
              <button
                onClick={() =>
                  setAuditState({
                    stage: 'input',
                    executionProgress: 0,
                    findings: [],
                    hardeningActions: [],
                    benchmarkSummaryRows: [],
                    benchmarkHeatmapCells: [],
                    benchmarkAttributionInsights: null,
                  })
                }
                className="mt-4 px-4 py-2 bg-red-600 hover:bg-red-700 rounded font-medium transition"
              >
                Try Again
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default InstantAuditFlow;

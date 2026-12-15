import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, ArrowRight, Eye, Loader2, Network, Plus, Trash2, Zap } from 'lucide-react';
import { PolarAngleAxis, PolarGrid, Radar, RadarChart, ResponsiveContainer } from 'recharts';
import { type SimulationRunResult } from '@aivis/shared-types';

import UpgradeWall from '../components/UpgradeWall.js';
import ForgeGraphView from '../components/forge/ForgeGraphView.js';
import {
  extractForgeEntityGraph,
  getAnswerSimulationHistory,
  runAnswerSimulation,
  type ForgeGraphData,
  type SimulationRunHistoryRow,
} from '../api.js';
import { useAuthStore } from '../stores/authStore.js';
import { useAnalysisStore } from '../stores/analysisStore.js';
import { normalizePublicUrlInput } from '../utils/targetKey.js';
import { hasPlanAccess } from '../utils/planAccess.js';

interface SourcePage {
  id: string;
  title: string;
  content: string;
}

interface ForgeScores {
  citation: number;
  authority: number;
  readiness: number;
  coherence: number;
  uniqueness: number;
  overall: number;
}

function computeForgeScores(simulation: SimulationRunResult, nodeCount: number): ForgeScores {
  const citation = Math.round(Math.min(1, Math.max(0, simulation.aggregate_avp)) * 100);
  const coherence = Math.round(Math.min(1, Math.max(0, simulation.average_overlap)) * 100);

  const reliability = simulation.attempted_model_calls
    ? simulation.successful_model_calls / simulation.attempted_model_calls
    : 0;
  const readiness = Math.round(reliability * 100);

  const avgVisibility = simulation.queries.length
    ? simulation.queries.reduce((sum, query) => sum + query.visibility_score, 0) /
      simulation.queries.length
    : 0;
  const authority = Math.round(Math.max(0, Math.min(100, avgVisibility)));

  const uniqueness = Math.round(Math.min(100, 28 + nodeCount * 1.8));

  const overall = Math.round(
    citation * 0.34 + coherence * 0.2 + readiness * 0.2 + authority * 0.16 + uniqueness * 0.1
  );

  return {
    citation,
    authority,
    readiness,
    coherence,
    uniqueness,
    overall,
  };
}

function buildSimulationQueries(primaryEntity: string, pages: SourcePage[]): string[] {
  const trimmedEntity = primaryEntity.trim();
  const titles = pages
    .map((page) => page.title.trim())
    .filter(Boolean)
    .slice(0, 3);

  const querySet = new Set<string>([
    `What is ${trimmedEntity} and how is it used?`,
    `${trimmedEntity} alternatives for teams`,
    `${trimmedEntity} credibility and trust signals`,
    `Best practices to improve ${trimmedEntity} citation probability`,
  ]);

  for (const title of titles) {
    querySet.add(`${trimmedEntity} ${title} summary`);
  }

  return Array.from(querySet).slice(0, 6);
}

export default function CrossPageVisibilityForgePage() {
  const userTier = useAuthStore((state) => state.user?.tier || 'observer');
  const latestResult = useAnalysisStore((state) => state.result);

  const hasAccess = hasPlanAccess(userTier, 'alignment');

  const [targetUrl, setTargetUrl] = useState(latestResult?.url || '');
  const [primaryEntity, setPrimaryEntity] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [pipelineLog, setPipelineLog] = useState<string[]>([]);
  const [simulation, setSimulation] = useState<SimulationRunResult | null>(null);
  const [graphData, setGraphData] = useState<ForgeGraphData>({ nodes: [], links: [] });
  const [historyRows, setHistoryRows] = useState<SimulationRunHistoryRow[]>([]);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const [pages, setPages] = useState<SourcePage[]>([
    {
      id: '1',
      title: 'Cross-page source fragment 1',
      content:
        'AiVIS Cite Ledger computes citation likelihood from machine extractable structure, entity clarity, and deterministic verification logs.',
    },
    {
      id: '2',
      title: 'Cross-page source fragment 2',
      content:
        'The forge maps entities across pages, identifies missing semantic links, and converts gaps into evidence-backed actions.',
    },
  ]);

  const scores = useMemo(
    () => (simulation ? computeForgeScores(simulation, graphData.nodes.length) : null),
    [simulation, graphData.nodes.length]
  );

  const normalizedTargetUrl = useMemo(() => normalizePublicUrlInput(targetUrl.trim()), [targetUrl]);

  useEffect(() => {
    const loadHistory = async () => {
      if (!normalizedTargetUrl) {
        setHistoryRows([]);
        setHistoryError(null);
        return;
      }

      try {
        const response = await getAnswerSimulationHistory(normalizedTargetUrl, 12);
        setHistoryRows(response.data || []);
        setHistoryError(null);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Unable to load simulation history';
        setHistoryError(message);
      }
    };

    void loadHistory();
  }, [normalizedTargetUrl]);

  const addPage = () => {
    setPages((previous) => [
      ...previous,
      {
        id: String(Date.now()),
        title: `Cross-page source fragment ${previous.length + 1}`,
        content: '',
      },
    ]);
  };

  const removePage = (id: string) => {
    setPages((previous) => previous.filter((page) => page.id !== id));
  };

  const updatePage = (id: string, field: 'title' | 'content', value: string) => {
    setPages((previous) =>
      previous.map((page) => (page.id === id ? { ...page, [field]: value } : page))
    );
  };

  const runForge = async () => {
    const normalizedUrl = normalizedTargetUrl;
    const fallbackEntity =
      primaryEntity.trim() ||
      (normalizedUrl
        ? (() => {
            try {
              return new URL(normalizedUrl).hostname.replace(/^www\./i, '');
            } catch {
              return '';
            }
          })()
        : '');

    if (!normalizedUrl || !fallbackEntity) {
      setPipelineLog(['ERROR: target URL and primary entity are required.']);
      return;
    }

    const querySet = buildSimulationQueries(fallbackEntity, pages);

    setIsProcessing(true);
    setPipelineLog([
      'Booting Cross-Page Visibility Forge',
      'Requesting backend-authoritative entity extraction graph',
      'Dispatching AI answer simulation via /api/simulate',
    ]);

    try {
      const graphResponse = await extractForgeEntityGraph(
        pages.map((page) => ({ id: page.id, title: page.title, content: page.content }))
      );
      setGraphData(graphResponse.data);

      setPipelineLog((previous) => [
        ...previous,
        `Graph nodes=${graphResponse.data.nodes.length} links=${graphResponse.data.links.length}`,
      ]);

      const response = await runAnswerSimulation({
        url: normalizedUrl,
        primaryEntity: fallbackEntity,
        queries: querySet,
        aliases: [],
        scanId: latestResult?.audit_id || null,
      });

      setSimulation(response.data);
      setPipelineLog((previous) => [
        ...previous,
        `Simulation status=${response.data.execution_status}`,
        `Model calls success=${response.data.successful_model_calls}/${response.data.attempted_model_calls}`,
        `Aggregate AVP=${(response.data.aggregate_avp * 100).toFixed(1)}%`,
      ]);

      if (normalizedUrl) {
        const historyResponse = await getAnswerSimulationHistory(normalizedUrl, 12);
        setHistoryRows(historyResponse.data || []);
        setHistoryError(null);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Simulation request failed';
      setPipelineLog((previous) => [...previous, `ERROR: ${message}`]);
    } finally {
      setIsProcessing(false);
    }
  };

  if (!hasAccess) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-semibold text-white">Cross-Page Visibility Forge</h1>
          <p className="mt-1 text-sm text-white/60">
            Simulate multi-page entity coherence and citation probability before you ship content.
          </p>
        </div>
        <UpgradeWall
          feature="Cross-Page Visibility Forge"
          description="Run deterministic cross-page simulations, then route weak visibility surfaces directly into remediation."
          requiredTier="alignment"
          featurePreview={[
            'Cross-page entity graph extraction from your content fragments',
            'Live AI simulation via platform-native /api/simulate pipeline',
            'Score outputs tied to citation probability and extractability quality',
          ]}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <header className="rounded-2xl border border-white/10 bg-charcoal-deep p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="flex items-center gap-2 text-xl font-semibold text-white">
              <Network className="h-5 w-5 text-orange-400" />
              Cross-Page Visibility Forge
            </h1>
            <p className="mt-1 text-sm text-white/60">
              Evidence-first simulation for entity coherence, citation probability, and cross-page
              extractability.
            </p>
          </div>
          <button
            type="button"
            onClick={runForge}
            disabled={isProcessing}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-orange-400/40 bg-orange-500/10 px-4 py-2 text-sm font-medium text-orange-200 transition hover:bg-orange-500/20 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isProcessing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Zap className="h-4 w-4" />
            )}
            {isProcessing ? 'Processing Forge' : 'Run Forge'}
          </button>
        </div>

        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          <label className="text-xs uppercase tracking-wide text-white/45">
            Target URL
            <input
              value={targetUrl}
              onChange={(event) => setTargetUrl(event.target.value)}
              placeholder="https://example.com"
              className="mt-1 w-full rounded-lg border border-white/12 bg-charcoal px-3 py-2 text-sm text-white placeholder:text-white/35"
            />
          </label>
          <label className="text-xs uppercase tracking-wide text-white/45">
            Primary Entity
            <input
              value={primaryEntity}
              onChange={(event) => setPrimaryEntity(event.target.value)}
              placeholder="Brand or product entity"
              className="mt-1 w-full rounded-lg border border-white/12 bg-charcoal px-3 py-2 text-sm text-white placeholder:text-white/35"
            />
          </label>
        </div>
      </header>

      <section className="grid gap-4 xl:grid-cols-12">
        <aside className="xl:col-span-4 rounded-2xl border border-white/10 bg-charcoal-deep p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Source Fragments</h2>
            <button
              type="button"
              onClick={addPage}
              className="inline-flex items-center gap-1 rounded-md border border-white/10 px-2 py-1 text-xs text-white/70 hover:border-orange-300/40 hover:text-orange-200"
            >
              <Plus className="h-3 w-3" /> Add
            </button>
          </div>
          <div className="max-h-[560px] space-y-3 overflow-y-auto pr-1">
            {pages.map((page) => (
              <div key={page.id} className="rounded-lg border border-white/10 bg-charcoal p-3">
                <div className="mb-2 flex items-center gap-2">
                  <input
                    value={page.title}
                    onChange={(event) => updatePage(page.id, 'title', event.target.value)}
                    className="w-full rounded-md border border-white/10 bg-black/20 px-2 py-1.5 text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={() => removePage(page.id)}
                    className="rounded-md border border-white/10 p-1 text-white/50 hover:border-red-300/40 hover:text-red-200"
                    aria-label="Delete fragment"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
                <textarea
                  value={page.content}
                  onChange={(event) => updatePage(page.id, 'content', event.target.value)}
                  className="h-24 w-full resize-none rounded-md border border-white/10 bg-black/20 px-2 py-1.5 text-xs text-white"
                  placeholder="Paste or draft cross-page content"
                />
              </div>
            ))}
          </div>
        </aside>

        <div className="xl:col-span-8 space-y-4">
          <div className="rounded-2xl border border-white/10 bg-charcoal-deep p-4">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-white">
              <Activity className="h-4 w-4 text-orange-300" />
              MPEGS Entity Graph
            </h2>
            <div className="h-[380px] rounded-xl border border-white/10 bg-black/30">
              <ForgeGraphView nodes={graphData.nodes} links={graphData.links} />
            </div>
            <div className="mt-3 grid grid-cols-3 gap-3 text-xs text-white/70">
              <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2">
                Nodes: <span className="font-semibold text-white">{graphData.nodes.length}</span>
              </div>
              <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2">
                Links: <span className="font-semibold text-white">{graphData.links.length}</span>
              </div>
              <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2">
                Pages: <span className="font-semibold text-white">{pages.length}</span>
              </div>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-2xl border border-white/10 bg-charcoal-deep p-4">
              <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-white">
                <Eye className="h-4 w-4 text-orange-300" />
                AVSM Score Surface
              </h2>

              {scores ? (
                <>
                  <div className="mb-3 text-3xl font-light text-white">{scores.overall}</div>
                  <div className="h-[220px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <RadarChart
                        data={[
                          { metric: 'Citation', value: scores.citation },
                          { metric: 'Authority', value: scores.authority },
                          { metric: 'Readiness', value: scores.readiness },
                          { metric: 'Coherence', value: scores.coherence },
                          { metric: 'Uniqueness', value: scores.uniqueness },
                        ]}
                      >
                        <PolarGrid stroke="#334155" />
                        <PolarAngleAxis dataKey="metric" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                        <Radar dataKey="value" stroke="#f97316" fill="#f97316" fillOpacity={0.2} />
                      </RadarChart>
                    </ResponsiveContainer>
                  </div>
                </>
              ) : (
                <p className="text-sm text-white/55">
                  Run the forge to compute citation and coherence scores from live simulation data.
                </p>
              )}
            </div>

            <div className="rounded-2xl border border-white/10 bg-charcoal-deep p-4">
              <h2 className="mb-2 text-sm font-semibold text-white">Pipeline Trace</h2>
              <div className="h-[220px] overflow-y-auto rounded-lg border border-white/10 bg-black/30 p-3 text-xs font-mono text-white/70">
                {pipelineLog.length === 0 && <div>No run yet.</div>}
                {pipelineLog.map((line, index) => (
                  <div
                    key={`${line}-${index}`}
                    className={line.startsWith('ERROR') ? 'text-red-300' : ''}
                  >
                    {String(index + 1).padStart(2, '0')} · {line}
                  </div>
                ))}
              </div>
              <div className="mt-3 text-xs text-white/60">
                CPVF is wired to <code>/api/simulate</code> so simulation quality tracks your
                authenticated tier and workspace constraints.
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-charcoal-deep p-4">
            <h2 className="mb-2 text-sm font-semibold text-white">Forge Run History</h2>
            <p className="mb-3 text-xs text-white/55">
              Persisted simulation runs from the platform ledger for run-over-run AVP comparison.
            </p>

            {historyError && (
              <div className="mb-3 rounded-lg border border-red-300/20 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                {historyError}
              </div>
            )}

            <div className="max-h-[260px] overflow-auto rounded-lg border border-white/10 bg-black/20">
              <table className="min-w-full text-xs text-white/75">
                <thead className="bg-white/5 text-white/60">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium">Run At</th>
                    <th className="px-3 py-2 text-left font-medium">AVP</th>
                    <th className="px-3 py-2 text-left font-medium">Delta</th>
                    <th className="px-3 py-2 text-left font-medium">Overlap</th>
                    <th className="px-3 py-2 text-left font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {historyRows.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-3 py-3 text-white/50">
                        No persisted forge runs yet for this URL.
                      </td>
                    </tr>
                  )}
                  {historyRows.map((row, index) => (
                    <tr key={`${row.run_at}-${index}`} className="border-t border-white/5">
                      <td className="px-3 py-2">{new Date(row.run_at).toLocaleString()}</td>
                      <td className="px-3 py-2">{(row.aggregate_avp * 100).toFixed(1)}%</td>
                      <td
                        className={`px-3 py-2 ${
                          (row.avp_delta ?? 0) >= 0 ? 'text-emerald-300' : 'text-red-300'
                        }`}
                      >
                        {row.avp_delta == null ? 'n/a' : `${(row.avp_delta * 100).toFixed(1)}%`}
                      </td>
                      <td className="px-3 py-2">{(row.average_overlap * 100).toFixed(1)}%</td>
                      <td className="px-3 py-2">{row.execution_status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-white/10 bg-charcoal-deep p-4">
        <h2 className="text-sm font-semibold text-white">Next Action Routing</h2>
        <p className="mt-1 text-sm text-white/60">
          Use simulation output as pre-remediation evidence. Route weak surfaces into Score Fix for
          executable changes.
        </p>
        <div className="mt-3 flex flex-wrap gap-3">
          <Link
            to={
              targetUrl ? `/app/score-fix?url=${encodeURIComponent(targetUrl)}` : '/app/score-fix'
            }
            className="inline-flex items-center gap-2 rounded-lg border border-white/12 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
          >
            Route to Score Fix <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            to="/app/reports"
            className="inline-flex items-center gap-2 rounded-lg border border-white/12 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
          >
            Open Reports <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </section>
    </div>
  );
}

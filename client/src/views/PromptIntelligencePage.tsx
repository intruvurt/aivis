import React, { useCallback, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Brain,
  CheckCircle2,
  Eye,
  FileSearch,
  Gauge,
  Globe,
  Link2,
  ListChecks,
  Loader2,
  Search,
  Sparkles,
  WandSparkles,
  Workflow,
  XCircle,
} from 'lucide-react';
import { meetsMinimumTier } from '@shared/types';
import { useAuthStore } from '../stores/authStore';
import { useEffectiveTheme } from '../stores/settingsStore';
import { useAnalysisStore } from '../stores/analysisStore';
import { usePageMeta } from '../hooks/usePageMeta';
import UpgradeWall from '../components/UpgradeWall';
import PlatformProofLoopCard from '../components/PlatformProofLoopCard';
import PromptIntelCompactMonitor from '../components/PromptIntelCompactMonitor';
import PageQASection from '../components/PageQASection';
import { normalizePublicUrlInput } from '../utils/targetKey';
import apiFetch from '../utils/api';
import { API_URL } from '../config';
import { buildFaqSchema, buildWebPageSchema } from '../lib/seoSchema';
import SemanticQueryPanel from '../components/SemanticQueryPanel';
import { EmptyStatePromptIntelligence } from '../components/EmptyState';

interface PromptMappingHint {
  prompt: string;
  intent: string;
  recommended_block: string;
  recommended_schema: string;
  reason: string;
}

interface PromptCoverageDiagnostics {
  coverage_score: number;
  reasons: string[];
  strengths: string[];
  content_gaps: string[];
}

interface PromptAnswerPack {
  query: string;
  definition: { text: string };
  quick_summary: { bullets: string[] } | Array<{ pillar: string; description: string }>;
  table: { headers: string[]; rows: string[][] };
  sections: Array<{ heading: string; content: string }>;
  context_boundaries: {
    use_when: string[];
    avoid_when: string[];
    related: string[];
  };
  title: string;
  definition_block: string;
  how_ai_citation_works_table: Array<{
    metric: string;
    traditional_seo: string;
    ai_visibility: string;
  }>;
  optimization_steps: string[];
  why_this_structure_succeeds: string[];
  faq: Array<{ question: string; answer: string }>;
  schema: Record<string, unknown>;
  implementation_notes: string[];
  confidence: number;
}

interface PromptIntelligenceReport {
  mode: 'fast' | 'deep';
  summary: string;
  intent_decomposition: string[];
  output_structure_analysis: string[];
  citation_likelihood_signals: {
    score: number;
    positives: string[];
    risks: string[];
  };
  pattern_signature_extraction: string[];
  prompt_output_causality: string[];
  optimized_prompt_rewrite: string;
  content_blueprint_generation: {
    opening_block: string;
    sections: string[];
    faq: Array<{ question: string; answer: string }>;
    schema_targets: string[];
    evidence_requirements: string[];
  };
  action_graph: Array<{
    action: string;
    owner: 'content' | 'schema' | 'technical';
    impact: 'high' | 'medium' | 'low';
  }>;
  confidence: number;
}

interface PromptIntelligenceReportResponse {
  success: boolean;
  report: PromptIntelligenceReport | null;
  origin?: 'ai' | 'deterministic';
  originDetail?: string;
  fallback_mode?: string;
  generatedAt?: string;
}

function normalizePromptValue(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function queryEvidenceId(query: string): string {
  // Deterministic short hash for evidence traceability
  let h = 0x811c9dc5;
  for (let i = 0; i < query.length; i++) {
    h ^= query.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `pi-${h.toString(16).padStart(8, '0').slice(0, 7)}`;
}

const INTENT_COLORS: Record<string, { bg: string; text: string; border: string }> = {
  recommendation:     { bg: 'bg-violet-500/10', text: 'text-violet-300', border: 'border-violet-500/30' },
  comparison:         { bg: 'bg-blue-500/10',   text: 'text-blue-300',   border: 'border-blue-500/30'   },
  buyer_intent:       { bg: 'bg-emerald-500/10',text: 'text-emerald-300',border: 'border-emerald-500/30'},
  category_leadership:{ bg: 'bg-amber-500/10',  text: 'text-amber-300',  border: 'border-amber-500/30'  },
  authority:          { bg: 'bg-orange-500/10', text: 'text-orange-300', border: 'border-orange-500/30' },
  definition:         { bg: 'bg-sky-500/10',    text: 'text-sky-300',    border: 'border-sky-500/30'    },
  competitor:         { bg: 'bg-rose-500/10',   text: 'text-rose-300',   border: 'border-rose-500/30'   },
  research:           { bg: 'bg-teal-500/10',   text: 'text-teal-300',   border: 'border-teal-500/30'   },
  product:            { bg: 'bg-indigo-500/10', text: 'text-indigo-300', border: 'border-indigo-500/30' },
  local:              { bg: 'bg-lime-500/10',   text: 'text-lime-300',   border: 'border-lime-500/30'   },
  calibration:        { bg: 'bg-slate-500/10',  text: 'text-slate-300',  border: 'border-slate-500/30'  },
};

function IntentChip({ intent }: { intent: string }) {
  const normalized = intent.toLowerCase().replace(/[\s-]/g, '_');
  const colors = INTENT_COLORS[normalized] ?? { bg: 'bg-slate-700/40', text: 'text-slate-300', border: 'border-slate-600/40' };
  const label = intent.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  return (
    <span className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[9px] font-bold uppercase tracking-widest ${colors.bg} ${colors.text} ${colors.border}`}>
      {label}
    </span>
  );
}

type EvidenceOrigin = 'ai' | 'deterministic';

function EvidenceOriginBadge({ origin, detail }: { origin: EvidenceOrigin; detail?: string }) {
  const tone =
    origin === 'deterministic'
      ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
      : 'ui-accent-border-soft ui-accent-bg-soft ui-accent-text';
  const label = origin === 'deterministic' ? 'Template fallback' : 'AI model output';

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${tone}`}
      title={detail || label}
    >
      {detail || label}
    </span>
  );
}

const PROMPT_INTELLIGENCE_FAQ = [
  {
    question: 'What is Prompt Intelligence?',
    answer:
      'Prompt Intelligence tests how AI models respond to different query phrasings about your brand. It maps which prompt types trigger inclusion, exclusion, or competitor displacement in AI-generated answers.',
  },
  {
    question: 'Which AI platforms are analyzed?',
    answer:
      'Prompt Intelligence models citation behavior across ChatGPT, Perplexity, Claude, and Google AI response patterns by running query variants through multi-source retrieval simulations and answer-engine prompt modeling. No public citation APIs exist for these platforms, results represent evidence-backed citation probability estimates, not direct platform telemetry.',
  },
  {
    question: 'What tier do I need to access Prompt Intelligence?',
    answer:
      'Prompt Intelligence is available on the Alignment plan and above. It generates realistic prompt variants from your page content and runs them across AI platforms to detect coverage gaps.',
  },
  {
    question: 'How do I close prompt coverage gaps?',
    answer:
      'Review the query types where your brand is absent or displaced, then build content that addresses those intent patterns through answer-ready definitions, step blocks, and FAQ schema.',
  },
];

export default function PromptIntelligencePage() {
  const navigate = useNavigate();
  const { token, isAuthenticated, user } = useAuthStore();
  const effectiveTheme = useEffectiveTheme();
  const isLightTheme = effectiveTheme === 'light';
  const latestResult = useAnalysisStore(
    (s: ReturnType<typeof useAnalysisStore.getState>) => s.result
  );

  usePageMeta({
    title: 'Prompt Intelligence - AI Query Analysis',
    description:
      'Understand how AI models interpret queries about your brand. Map prompt patterns to inclusion, exclusion, and competitor displacement outcomes.',
    path: '/prompt-intelligence',
    structuredData: [
      buildWebPageSchema({
        path: '/prompt-intelligence',
        name: 'Prompt Intelligence, AI Query Pattern Analysis | Workspace',
        description:
          'Test how AI models respond to different query phrasings about your brand. Map prompt variant patterns to citation inclusion, exclusion, and competitor displacement outcomes.',
      }),
      buildFaqSchema(PROMPT_INTELLIGENCE_FAQ, { path: '/prompt-intelligence' }),
    ],
  });

  React.useEffect(() => {
    if (!isAuthenticated) navigate('/auth?mode=signin');
  }, [isAuthenticated, navigate]);

  const userTier = (user?.tier as any) || 'observer';
  const hasAccess = meetsMinimumTier(userTier, 'alignment');

  const [urlInput, setUrlInput] = useState(latestResult?.url || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isFallback, setIsFallback] = useState(false);

  const [queryResults, setQueryResults] = useState<any[] | null>(null);
  const [queriesWithIntent, setQueriesWithIntent] = useState<Array<{ query: string; intent: string }> | null>(null);
  const [generatingModel, setGeneratingModel] = useState<string | null>(null);
  const [promptMapping, setPromptMapping] = useState<PromptMappingHint[]>([]);
  const [coverageDiagnostics, setCoverageDiagnostics] = useState<PromptCoverageDiagnostics | null>(
    null
  );
  const [identity, setIdentity] = useState<{ business_name?: string } | null>(null);
  const [promptLedger, setPromptLedger] = useState<Array<{ query?: string; mentioned?: boolean }>>(
    []
  );

  const [selectedPrompt, setSelectedPrompt] = useState('');
  const [generatingPack, setGeneratingPack] = useState(false);
  const [answerPack, setAnswerPack] = useState<PromptAnswerPack | null>(null);
  const [answerSample, setAnswerSample] = useState('');
  const [runningFastPass, setRunningFastPass] = useState(false);
  const [runningDeepPass, setRunningDeepPass] = useState(false);
  const [promptReport, setPromptReport] = useState<PromptIntelligenceReport | null>(null);
  const [promptReportOrigin, setPromptReportOrigin] = useState<EvidenceOrigin>('ai');
  const [promptReportOriginDetail, setPromptReportOriginDetail] = useState<string | undefined>();
  const [hasFastPassReport, setHasFastPassReport] = useState(false);

  const [userCompetitors, setUserCompetitors] = useState<Array<{ id: string; domain: string; label?: string; latest_score?: number }>>([]);
  React.useEffect(() => {
    if (!token) return;
    apiFetch(`${API_URL}/api/competitors`)
      .then(r => r.json())
      .then(d => { if (d?.competitors) setUserCompetitors(d.competitors); })
      .catch(() => undefined);
  }, [token]);

  const promptEvidenceOrigin: EvidenceOrigin = isFallback ? 'deterministic' : 'ai';
  const reportEvidenceOrigin: EvidenceOrigin = promptReportOrigin;

  const visiblePrompts = useMemo(() => {
    if (!Array.isArray(queryResults)) return [] as string[];
    return queryResults
      .map((item) => {
        if (typeof item === 'string') return item;
        if (typeof item?.query === 'string') return item.query;
        if (typeof item?.text === 'string') return item.text;
        return '';
      })
      .filter(Boolean)
      .slice(0, 12);
  }, [queryResults]);

  const runPromptExtraction = useCallback(
    async (
      mode: 'fast' | 'deep',
      options?: { promptOverride?: string; normalizedUrl?: string; silent?: boolean }
    ) => {
      const normalized = options?.normalizedUrl || normalizePublicUrlInput(urlInput.trim());
      if (!normalized || !token) return false;

      const activePrompt =
        options?.promptOverride ||
        selectedPrompt ||
        promptMapping[0]?.prompt ||
        visiblePrompts[0] ||
        (typeof queryResults?.[0] === 'string' ? queryResults[0] : '');

      if (!activePrompt) {
        if (!options?.silent) {
          setError('Run prompt analysis first so we have a prompt to evaluate.');
        }
        return false;
      }

      if (mode === 'deep' && !hasFastPassReport) {
        if (!options?.silent) {
          setError('Run fast pass first before deep optimization.');
        }
        return false;
      }

      if (mode === 'fast') setRunningFastPass(true);
      else setRunningDeepPass(true);

      if (!options?.silent) setError(null);

      try {
        const response = await apiFetch(`${API_URL}/api/content/prompt-intelligence-report`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            url: normalized,
            prompt: activePrompt,
            answer: answerSample.trim() || undefined,
            mode,
          }),
        });

        if (!response.ok) {
          throw new Error(`Failed to run ${mode} pass analysis`);
        }

        const payload = (await response.json()) as PromptIntelligenceReportResponse;
        setPromptReport(payload?.report || null);
        setPromptReportOrigin(payload?.origin === 'deterministic' ? 'deterministic' : 'ai');
        setPromptReportOriginDetail(payload?.originDetail);
        if (mode === 'fast') setHasFastPassReport(true);
        return true;
      } catch (err: any) {
        if (!options?.silent) {
          setError(err?.message || `Failed to run ${mode} pass analysis`);
        }
        return false;
      } finally {
        if (mode === 'fast') setRunningFastPass(false);
        else setRunningDeepPass(false);
      }
    },
    [
      urlInput,
      token,
      selectedPrompt,
      promptMapping,
      visiblePrompts,
      queryResults,
      answerSample,
      hasFastPassReport,
    ]
  );

  const handleAnalyze = useCallback(
    async (event?: React.FormEvent) => {
      event?.preventDefault();
      const normalized = normalizePublicUrlInput(urlInput.trim());
      if (!normalized || !token) return;

      setLoading(true);
      setError(null);
      setAnswerPack(null);
      setPromptReport(null);
      setHasFastPassReport(false);
      try {
        const response = await apiFetch(`${API_URL}/api/citations/generate-queries`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ url: normalized }),
        });

        if (!response.ok) {
          throw new Error('Failed to generate prompt variants');
        }

        const data = await response.json();
        const queries = Array.isArray(data.queries) ? data.queries : [];
        const mapping = Array.isArray(data.prompt_mapping) ? data.prompt_mapping : [];

        setQueryResults(queries);
        setQueriesWithIntent(Array.isArray(data.queries_with_intent) ? data.queries_with_intent : null);
        setGeneratingModel(typeof data.generating_model === 'string' ? data.generating_model : null);
        setPromptMapping(mapping);
        setCoverageDiagnostics(data.coverage_diagnostics || null);
        setIdentity(data.identity || null);
        setIsFallback(data.fallback === true);

        const firstPrompt =
          (mapping[0] && typeof mapping[0].prompt === 'string' ? mapping[0].prompt : '') ||
          (typeof queries[0] === 'string'
            ? queries[0]
            : queries[0]?.query || queries[0]?.text || '');
        const resolvedPrompt = typeof firstPrompt === 'string' ? firstPrompt : '';
        setSelectedPrompt(resolvedPrompt);

        if (resolvedPrompt) {
          await runPromptExtraction('fast', {
            promptOverride: resolvedPrompt,
            normalizedUrl: normalized,
            silent: true,
          });
        }

        if (meetsMinimumTier(userTier, 'signal')) {
          const ledgerResponse = await apiFetch(
            `${API_URL}/api/citations/prompt-ledger?url=${encodeURIComponent(normalized)}&limit=200`,
            { method: 'GET', headers: { Authorization: `Bearer ${token}` } }
          );
          if (ledgerResponse.ok) {
            const ledgerPayload = await ledgerResponse.json().catch(() => null);
            setPromptLedger(Array.isArray(ledgerPayload?.prompts) ? ledgerPayload.prompts : []);
          } else {
            setPromptLedger([]);
          }
        } else {
          setPromptLedger([]);
        }
      } catch (err: any) {
        setError(err?.message || 'Something went wrong');
      } finally {
        setLoading(false);
      }
    },
    [urlInput, token, userTier, runPromptExtraction]
  );

  const ledgerState = useMemo(() => {
    const map = new Map<string, 'appearing' | 'missing'>();
    for (const entry of promptLedger) {
      const key = normalizePromptValue(String(entry.query || ''));
      if (!key) continue;
      const next = entry.mentioned ? 'appearing' : 'missing';
      const prev = map.get(key);
      if (prev === 'appearing') continue;
      map.set(key, next);
    }
    return map;
  }, [promptLedger]);

  const coverageSummary = useMemo(() => {
    let appearing = 0;
    let missing = 0;
    let untested = 0;

    for (const prompt of visiblePrompts) {
      const state = ledgerState.get(normalizePromptValue(prompt));
      if (state === 'appearing') appearing += 1;
      else if (state === 'missing') missing += 1;
      else untested += 1;
    }

    return {
      total: visiblePrompts.length,
      appearing,
      missing,
      untested,
    };
  }, [visiblePrompts, ledgerState]);

  const handleGenerateAnswerPack = useCallback(async () => {
    const normalized = normalizePublicUrlInput(urlInput.trim());
    if (!normalized || !token || !selectedPrompt) return;

    const selectedMapping = promptMapping.find((row) => row.prompt === selectedPrompt);

    setGeneratingPack(true);
    setError(null);
    try {
      const response = await apiFetch(`${API_URL}/api/content/prompt-answer-pack`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          url: normalized,
          prompt: selectedPrompt,
          intent: selectedMapping?.intent || 'informational',
          recommended_block: selectedMapping?.recommended_block || 'definition',
          recommended_schema: selectedMapping?.recommended_schema || 'FAQPage',
          brand_name: identity?.business_name || undefined,
        }),
      });

      if (!response.ok) {
        let message = 'Failed to generate answer-ready content';
        try {
          const errPayload = await response.json();
          if (typeof errPayload?.error === 'string' && errPayload.error.trim()) {
            message = errPayload.error.trim();
          }
          if (typeof errPayload?.detail === 'string' && errPayload.detail.trim()) {
            message = `${message}: ${errPayload.detail.trim()}`;
          }
        } catch {
          // Ignore JSON parse failures and keep default message.
        }
        throw new Error(message);
      }

      const payload = await response.json();
      setAnswerPack(payload?.pack || null);
    } catch (err: any) {
      setError(err?.message || 'Failed to generate answer-ready content');
    } finally {
      setGeneratingPack(false);
    }
  }, [urlInput, token, selectedPrompt, promptMapping, identity]);

  const handleRunPromptExtraction = useCallback(
    async (mode: 'fast' | 'deep') => {
      await runPromptExtraction(mode);
    },
    [runPromptExtraction]
  );

  if (!hasAccess) {
    return (
      <div
        className={`prompt-intelligence-page py-16 ${isLightTheme ? 'prompt-intelligence-page--light' : ''}`}
      >
        <h1 className="text-2xl font-semibold text-white mb-4">Prompt Intelligence</h1>
        <p className="text-white/60 text-lg mb-8 max-w-2xl">
          Understand how AI models interpret questions about your brand. See which query phrasings
          trigger mentions, which get skipped, and which hand the answer to competitors.
        </p>
        <UpgradeWall
          feature="Prompt Intelligence"
          description="Map AI query patterns to brand inclusion outcomes."
          requiredTier="alignment"
        />
      </div>
    );
  }

  return (
    <div
      className={`prompt-intelligence-page space-y-6 ${isLightTheme ? 'prompt-intelligence-page--light' : ''}`}
    >
      <div>
        <section className="mb-8 overflow-hidden rounded-[24px] border border-white/10 bg-[linear-gradient(135deg,rgba(244,184,96,0.18),rgba(15,15,15,0.98)_42%,rgba(15,15,15,0.94)_100%)] p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-3 mb-2">
            <h1 className="text-xl font-semibold text-white">Prompt Intelligence Coverage</h1>
            <span className="ml-auto px-2 py-0.5 rounded-full ui-accent-bg-strong border ui-accent-border-soft ui-accent-text text-[10px] font-bold uppercase tracking-widest">
              Alignment+
            </span>
          </div>
          <p className="text-white/70 text-sm max-w-3xl">
            See what people ask AI and why you do not show up. This view highlights coverage gaps,
            links findings to evidence, and points to clear fixes.
          </p>
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl border border-white/10 bg-white/5 p-3">
              <p className="text-[10px] uppercase tracking-[0.18em] text-white/45">
                Prompt coverage
              </p>
              <p className="mt-1 text-lg font-semibold text-white">
                {coverageSummary.appearing}/{coverageSummary.total}
              </p>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/5 p-3">
              <p className="text-[10px] uppercase tracking-[0.18em] text-white/45">Missing</p>
              <p className="mt-1 text-lg font-semibold text-rose-300">{coverageSummary.missing}</p>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/5 p-3">
              <p className="text-[10px] uppercase tracking-[0.18em] text-white/45">Untested</p>
              <p className="mt-1 text-lg font-semibold text-white">{coverageSummary.untested}</p>
            </div>
          </div>
        </section>

        <section className="mb-8 rounded-2xl border border-slate-700 bg-slate-900 p-5">
          <h2 className="text-base font-bold text-white mb-3 flex items-center gap-2">
            <Globe className="w-4 h-4 ui-accent-text" />
            Competitor and prompt map
          </h2>
          <p className="text-sm text-white/55 mb-4">
            Run targeted prompt families against your tracked competitors to expose displacement patterns
            and recover citation share with answer-first content changes.
          </p>
          {userCompetitors.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-700 bg-slate-800/40 px-5 py-8 text-center">
              <p className="text-sm text-white/50 mb-3">No competitors tracked yet.</p>
              <p className="text-xs text-white/35 mb-4">Add your direct competitors to map prompt displacement patterns against your actual competitive landscape — not a generic one.</p>
              <Link to="/app/competitors" className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500/15 border border-cyan-500/30 px-4 py-2 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/25 transition-colors">
                Add competitors →
              </Link>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-xs sm:text-sm text-white/75">
                <thead className="text-left text-white/55 border-b border-slate-700">
                  <tr>
                    <th className="py-2 pr-4">Competitor</th>
                    <th className="py-2 pr-4">Domain</th>
                    <th className="py-2">Citation score</th>
                  </tr>
                </thead>
                <tbody>
                  {userCompetitors.map((c) => (
                    <tr key={c.id} className="border-b border-slate-800">
                      <td className="py-2 pr-4 font-semibold text-white">{c.label || c.domain}</td>
                      <td className="py-2 pr-4 text-white/55">{c.domain}</td>
                      <td className="py-2">
                        {typeof c.latest_score === 'number' ? (
                          <span className={`font-semibold ${c.latest_score >= 70 ? 'text-emerald-400' : c.latest_score >= 45 ? 'text-amber-400' : 'text-rose-400'}`}>
                            {c.latest_score}
                          </span>
                        ) : (
                          <span className="text-white/30 text-xs">Not yet scanned</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-3 text-xs text-white/35">
                <Link to="/app/competitors" className="text-cyan-400 hover:underline">Manage competitors</Link> · Run competitor scans to see citation scores and displacement gaps.
              </p>
            </div>
          )}
        </section>

        {/* Semantic Query Operator Library — compact, entity pre-filled from latest result */}
        <section className="mb-8">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white/85">Semantic Search Operators</h2>
            <a
              href="/app/semantic-queries"
              className="text-xs text-[#f4b860] hover:underline"
            >
              View full library →
            </a>
          </div>
          <SemanticQueryPanel
            entity={urlInput}
            compact
            showInputs={false}
            showRunButton
          />
        </section>

        <form onSubmit={handleAnalyze} className="mb-8">
          <div className="flex gap-3">
            <div className="flex-1 relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/30" />
              <input
                type="text"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                enterKeyHint="go"
                placeholder="Enter URL to analyze prompt patterns..."
                className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-700 bg-slate-950 text-white placeholder-white/30 focus:outline-none focus:border-orange-400 focus:ring-1 focus:ring-orange-400/25 transition"
              />
            </div>
            <button
              type="submit"
              disabled={loading || !urlInput.trim()}
              className="px-6 py-3 rounded-xl bg-gradient-to-r from-[color:var(--accent-primary)] to-[color:var(--accent-primary)] text-white font-semibold hover:from-[color:var(--accent-primary-hover)] hover:to-[color:var(--accent-primary-hover)] disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center gap-2"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Brain className="w-4 h-4" />
              )}
              Analyze Prompt Coverage
            </button>
          </div>
        </form>

        {error && (
          <div className="mb-6 p-4 rounded-xl border border-red-500/30 bg-red-500/10 text-red-300 text-sm flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 flex-shrink-0" />
            {error}
          </div>
        )}

        {!queryResults && !loading && !error && (
          <EmptyStatePromptIntelligence className="mt-2" />
        )}

        {queryResults && queryResults.length > 0 && (
          <div className="space-y-6">
            {isFallback && (
              <div className="p-3 rounded-xl border ui-accent-border-strong ui-accent-bg-soft ui-accent-text text-sm flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 flex-shrink-0" />
                AI query generation is temporarily unavailable, so template prompts are shown.
              </div>
            )}

            <div className="p-3 rounded-xl border border-slate-700 bg-slate-900/70 text-xs text-white/60 flex flex-wrap gap-x-4 gap-y-1">
              <span>
                Source:{' '}
                <span className="font-semibold text-white">
                  {isFallback ? 'Template fallback' : 'AI-generated'}
                </span>
              </span>
              {generatingModel && !isFallback && (
                <span>
                  Model:{' '}
                  <span className="font-mono font-semibold text-emerald-400">{generatingModel}</span>
                </span>
              )}
              <span>
                Fast pass:{' '}
                <span className="font-semibold text-white">
                  {hasFastPassReport ? 'Ready' : 'Pending'}
                </span>
              </span>
              <span>
                Deep pass:{' '}
                <span className="font-semibold text-white">
                  {hasFastPassReport ? 'Unlocked' : 'Locked'}
                </span>
              </span>
            </div>

            <section className="rounded-2xl border border-slate-700 bg-slate-900 p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-bold text-white flex items-center gap-2 uppercase tracking-wider">
                  <ListChecks className="w-4 h-4 ui-accent-text-strong" />
                  Query Coverage Matrix
                </h2>
                <div className="flex items-center gap-3 text-[10px] text-white/40 font-mono">
                  <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-400 inline-block" />CITED</span>
                  <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-rose-400 inline-block" />MISSING</span>
                  <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-slate-600 inline-block" />UNVERIFIED</span>
                </div>
              </div>

              {/* Column headers */}
              <div className="grid grid-cols-[1fr_auto_auto_auto] gap-2 mb-2 px-3 text-[9px] font-bold uppercase tracking-widest text-white/30">
                <span>Query · Intent</span>
                <span className="text-right">Status</span>
                <span className="text-right">Source</span>
                <span className="text-right font-mono">EV.ID</span>
              </div>

              <div className="space-y-1.5">
                {visiblePrompts.map((prompt, index) => {
                  const status = ledgerState.get(normalizePromptValue(prompt));
                  const intentData = queriesWithIntent?.find((q) => q.query === prompt);
                  const intent = intentData?.intent ?? null;
                  const evId = queryEvidenceId(prompt);

                  const isCited   = status === 'appearing';
                  const isMissing = status === 'missing';

                  return (
                    <div
                      key={`${prompt}-${index}`}
                      onClick={() => setSelectedPrompt(prompt)}
                      className={[
                        'grid grid-cols-[1fr_auto_auto_auto] gap-2 items-center rounded-lg border px-3 py-2.5 cursor-pointer transition-colors',
                        isCited   ? 'border-emerald-500/20 bg-emerald-500/5 hover:bg-emerald-500/10'
                          : isMissing ? 'border-rose-500/20 bg-rose-500/5 hover:bg-rose-500/10'
                          : 'border-slate-700/60 bg-slate-950/40 hover:bg-slate-800/40',
                        selectedPrompt === prompt ? 'ring-1 ring-[#c8a96e]/40' : '',
                      ].join(' ')}
                    >
                      {/* Query text + intent chip */}
                      <div className="min-w-0">
                        <p className="text-[13px] text-white/90 leading-snug truncate">{prompt}</p>
                        {intent && (
                          <div className="mt-1">
                            <IntentChip intent={intent} />
                          </div>
                        )}
                      </div>

                      {/* Citation status */}
                      <div className="shrink-0 text-right">
                        {isCited ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-400 uppercase tracking-wider">
                            <CheckCircle2 className="w-3 h-3" /> Cited
                          </span>
                        ) : isMissing ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-400 uppercase tracking-wider">
                            <XCircle className="w-3 h-3" /> Missing
                          </span>
                        ) : (
                          <span className="text-[10px] font-bold text-white/25 uppercase tracking-wider">—</span>
                        )}
                      </div>

                      {/* Evidence origin */}
                      <div className="shrink-0">
                        <EvidenceOriginBadge origin={promptEvidenceOrigin} />
                      </div>

                      {/* Evidence ID */}
                      <div className="shrink-0 text-right">
                        <span className="font-mono text-[9px] text-white/30 select-all">{evId}</span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {visiblePrompts.length === 0 && (
                <p className="text-sm text-white/40 text-center py-8">Enter a URL above to generate query coverage analysis.</p>
              )}
            </section>

            <PromptIntelCompactMonitor url={normalizePublicUrlInput(urlInput)} />

            <section className="rounded-2xl border border-slate-700 bg-slate-900 p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-bold text-white flex items-center gap-2 uppercase tracking-wider">
                  <AlertTriangle className="w-4 h-4 text-rose-400" />
                  Citation Resistance Factors
                </h2>
                {coverageDiagnostics?.coverage_score !== undefined && (
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] text-white/40 uppercase tracking-wider">Coverage</span>
                    <span className={`text-sm font-bold tabular-nums ${
                      coverageDiagnostics.coverage_score >= 70 ? 'text-emerald-400'
                      : coverageDiagnostics.coverage_score >= 40 ? 'text-amber-400'
                      : 'text-rose-400'
                    }`}>
                      {Math.round(coverageDiagnostics.coverage_score)}<span className="text-[10px] text-white/40">/100</span>
                    </span>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                {(coverageDiagnostics?.reasons || []).map((reason, idx) => (
                  <div
                    key={`reason-${idx}`}
                    className="flex items-start gap-2.5 rounded-lg border border-rose-500/20 bg-rose-500/5 p-3"
                  >
                    <XCircle className="w-3.5 h-3.5 text-rose-400 mt-0.5 shrink-0" />
                    <p className="text-[12px] text-rose-200 leading-relaxed">{reason}</p>
                  </div>
                ))}
                {(coverageDiagnostics?.strengths || []).map((strength, idx) => (
                  <div
                    key={`strength-${idx}`}
                    className="flex items-start gap-2.5 rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-3"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 mt-0.5 shrink-0" />
                    <p className="text-[12px] text-emerald-200 leading-relaxed">{strength}</p>
                  </div>
                ))}
                {!coverageDiagnostics?.reasons?.length && !coverageDiagnostics?.strengths?.length && (
                  <p className="text-sm text-white/40 text-center py-6">Resistance factors surface after URL analysis runs.</p>
                )}
              </div>
            </section>

            <section className="rounded-2xl border border-slate-700 bg-slate-900 p-5">
              <h2 className="text-sm font-bold text-white mb-4 flex items-center gap-2 uppercase tracking-wider">
                <Sparkles className="w-4 h-4 ui-accent-text-strong" />
                Query → Content Action Map
              </h2>
              <div className="space-y-2">
                {promptMapping.slice(0, 10).map((row, idx) => (
                  <div
                    key={`${row.prompt}-${idx}`}
                    className="rounded-lg border border-slate-700/60 bg-slate-950/40 p-3 grid grid-cols-1 gap-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[13px] font-medium text-white/90 leading-snug flex-1">{row.prompt}</p>
                      {row.intent && <IntentChip intent={row.intent} />}
                    </div>
                    <div className="flex flex-wrap gap-2 mt-1">
                      <span className="text-[10px] bg-slate-800 border border-slate-700 rounded px-1.5 py-0.5 text-white/50">
                        <span className="text-white/25">Block →</span> {row.recommended_block}
                      </span>
                      <span className="text-[10px] bg-slate-800 border border-slate-700 rounded px-1.5 py-0.5 text-white/50">
                        <span className="text-white/25">Schema →</span> {row.recommended_schema}
                      </span>
                    </div>
                    {row.reason && (
                      <p className="text-[11px] ui-accent-text leading-relaxed border-l-2 border-[#c8a96e]/30 pl-2">
                        {row.reason}
                      </p>
                    )}
                  </div>
                ))}
                {!promptMapping.length && (
                  <p className="text-sm text-white/40 text-center py-6">Content action map generates after query analysis completes.</p>
                )}
              </div>
            </section>

            <section className="rounded-2xl border border-slate-700 bg-slate-900 p-5">
              <h2 className="text-lg font-bold text-white mb-4 flex items-center gap-2">
                <FileSearch className="w-5 h-5 ui-accent-text-strong" />
                4. Prompt Analysis (Fast + Deep)
              </h2>
              <p className="text-sm text-white/60 mb-4">
                Fast pass runs first for a quick read. Deep pass unlocks after fast pass completes.
              </p>

              <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3 mb-4">
                <p className="text-xs uppercase tracking-wider text-white/60 mb-2">
                  Optional AI answer sample
                </p>
                <textarea
                  value={answerSample}
                  onChange={(e) => setAnswerSample(e.target.value)}
                  rows={4}
                  placeholder="Paste an AI-generated answer sample to improve analysis accuracy..."
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 text-white text-sm px-3 py-2.5 focus:outline-none focus:border-[color:var(--accent-border-strong)]"
                />
              </div>

              <div className="flex flex-col md:flex-row gap-3 mb-4">
                <button
                  type="button"
                  onClick={() => handleRunPromptExtraction('fast')}
                  disabled={runningFastPass || runningDeepPass || !visiblePrompts.length}
                  className="px-4 py-2.5 rounded-xl bg-[color:var(--accent-primary)] text-white font-semibold hover:bg-[color:var(--accent-primary-hover)] disabled:opacity-40 disabled:cursor-not-allowed transition inline-flex items-center justify-center gap-2"
                >
                  {runningFastPass ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Workflow className="w-4 h-4" />
                  )}
                  Run Fast Pass
                </button>
                <button
                  type="button"
                  onClick={() => handleRunPromptExtraction('deep')}
                  disabled={runningFastPass || runningDeepPass || !hasFastPassReport}
                  className="px-4 py-2.5 rounded-xl bg-[color:var(--accent-primary)] text-white font-semibold hover:bg-[color:var(--accent-primary-hover)] disabled:opacity-40 disabled:cursor-not-allowed transition inline-flex items-center justify-center gap-2"
                >
                  {runningDeepPass ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                  Run Deep Pass
                </button>
              </div>

              {promptReport && (
                <div className="space-y-3">
                  <div className="rounded-xl border ui-accent-border-soft ui-accent-bg-subtle p-3">
                    <div className="flex items-center justify-between gap-3 mb-1">
                      <p className="text-xs uppercase tracking-wider ui-accent-text">
                        {promptReport.mode.toUpperCase()} PASS REPORT
                      </p>
                      <div className="flex items-center gap-2">
                        <EvidenceOriginBadge
                          origin={reportEvidenceOrigin}
                          detail={promptReportOriginDetail}
                        />
                        <span className="text-xs text-white/70">
                          Confidence {promptReport.confidence}%
                        </span>
                      </div>
                    </div>
                    <p className="text-sm text-white/90">{promptReport.summary}</p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <p className="text-xs uppercase tracking-wider text-white/60">
                          1. Intent breakdown
                        </p>
                        <EvidenceOriginBadge
                          origin={reportEvidenceOrigin}
                          detail={promptReportOriginDetail}
                        />
                      </div>
                      {promptReport.intent_decomposition.map((item, idx) => (
                        <p key={`intent-${idx}`} className="text-sm text-white/85">
                          • {item}
                        </p>
                      ))}
                    </div>
                    <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <p className="text-xs uppercase tracking-wider text-white/60">
                          2. Output structure analysis
                        </p>
                        <EvidenceOriginBadge
                          origin={reportEvidenceOrigin}
                          detail={promptReportOriginDetail}
                        />
                      </div>
                      {promptReport.output_structure_analysis.map((item, idx) => (
                        <p key={`structure-${idx}`} className="text-sm text-white/85">
                          • {item}
                        </p>
                      ))}
                    </div>
                    <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <p className="text-xs uppercase tracking-wider text-white/60 inline-flex items-center gap-1">
                          <Gauge className="w-3.5 h-3.5" /> 3. Citation likelihood signals
                        </p>
                        <EvidenceOriginBadge
                          origin={reportEvidenceOrigin}
                          detail={promptReportOriginDetail}
                        />
                      </div>
                      <p className="text-xl font-bold ui-accent-text mb-2">
                        {promptReport.citation_likelihood_signals.score}/100
                      </p>
                      {promptReport.citation_likelihood_signals.positives.map((item, idx) => (
                        <p key={`positive-${idx}`} className="text-xs ui-accent-text">
                          + {item}
                        </p>
                      ))}
                      {promptReport.citation_likelihood_signals.risks.map((item, idx) => (
                        <p key={`risk-${idx}`} className="text-xs text-rose-300">
                          - {item}
                        </p>
                      ))}
                    </div>
                    <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <p className="text-xs uppercase tracking-wider text-white/60">
                          4. Pattern highlights
                        </p>
                        <EvidenceOriginBadge
                          origin={reportEvidenceOrigin}
                          detail={promptReportOriginDetail}
                        />
                      </div>
                      {promptReport.pattern_signature_extraction.map((item, idx) => (
                        <p key={`pattern-${idx}`} className="text-sm text-white/85">
                          • {item}
                        </p>
                      ))}
                    </div>
                    <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3 md:col-span-2">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <p className="text-xs uppercase tracking-wider text-white/60">
                          5. Prompt-to-answer links
                        </p>
                        <EvidenceOriginBadge
                          origin={reportEvidenceOrigin}
                          detail={promptReportOriginDetail}
                        />
                      </div>
                      {promptReport.prompt_output_causality.map((item, idx) => (
                        <p key={`causality-${idx}`} className="text-sm text-white/85">
                          • {item}
                        </p>
                      ))}
                    </div>
                    <div className="rounded-xl border ui-accent-border-soft ui-accent-bg-subtle p-3 md:col-span-2">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <p className="text-xs uppercase tracking-wider ui-accent-text">
                          6. Optimized prompt rewrite
                        </p>
                        <EvidenceOriginBadge
                          origin={reportEvidenceOrigin}
                          detail={promptReportOriginDetail}
                        />
                      </div>
                      <p className="text-sm text-white/90">
                        {promptReport.optimized_prompt_rewrite}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3 md:col-span-2">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <p className="text-xs uppercase tracking-wider text-white/60">
                          7. Content plan
                        </p>
                        <EvidenceOriginBadge
                          origin={reportEvidenceOrigin}
                          detail={promptReportOriginDetail}
                        />
                      </div>
                      <p className="text-sm text-white/90 mb-2">
                        {promptReport.content_blueprint_generation.opening_block}
                      </p>
                      {promptReport.content_blueprint_generation.sections.map((item, idx) => (
                        <p key={`section-${idx}`} className="text-sm text-white/80">
                          • {item}
                        </p>
                      ))}
                      {!!promptReport.content_blueprint_generation.evidence_requirements.length && (
                        <div className="mt-2">
                          <p className="text-xs text-white/60 mb-1">Evidence requirements</p>
                          {promptReport.content_blueprint_generation.evidence_requirements.map(
                            (item, idx) => (
                              <p key={`ev-${idx}`} className="text-xs ui-accent-text-soft">
                                • {item}
                              </p>
                            )
                          )}
                        </div>
                      )}
                    </div>
                    <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3 md:col-span-2">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <p className="text-xs uppercase tracking-wider text-white/60">
                          Priority action list
                        </p>
                        <EvidenceOriginBadge
                          origin={reportEvidenceOrigin}
                          detail={promptReportOriginDetail}
                        />
                      </div>
                      {promptReport.action_graph.map((row, idx) => (
                        <p key={`action-${idx}`} className="text-sm text-white/85">
                          • [{row.owner} / {row.impact}] {row.action}
                        </p>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-slate-700 bg-slate-900 p-5">
              <h2 className="text-lg font-bold text-white mb-4 flex items-center gap-2">
                <WandSparkles className="w-5 h-5 ui-accent-text-strong" />
                5. Generate Answer-Ready Content
              </h2>
              <div className="flex flex-col md:flex-row gap-3 mb-4">
                <select
                  value={selectedPrompt}
                  onChange={(e) => setSelectedPrompt(e.target.value)}
                  aria-label="Select prompt for answer-ready content generation"
                  title="Select prompt for answer-ready content generation"
                  className="flex-1 rounded-xl border border-slate-700 bg-slate-950 text-white text-sm px-3 py-2.5 focus:outline-none focus:border-[color:var(--accent-border-strong)]"
                >
                  <option value="">Select a prompt</option>
                  {promptMapping.map((row) => (
                    <option key={row.prompt} value={row.prompt}>
                      {row.prompt}
                    </option>
                  ))}
                  {promptMapping.length === 0 &&
                    visiblePrompts.map((prompt) => (
                      <option key={prompt} value={prompt}>
                        {prompt}
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  onClick={handleGenerateAnswerPack}
                  disabled={generatingPack || !selectedPrompt}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[color:var(--accent-primary)] to-[color:var(--accent-primary)] text-white font-semibold hover:from-[color:var(--accent-primary-hover)] hover:to-[color:var(--accent-primary-hover)] disabled:opacity-40 disabled:cursor-not-allowed transition inline-flex items-center gap-2"
                >
                  {generatingPack ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <WandSparkles className="w-4 h-4" />
                  )}
                  Fix My Prompt Coverage
                </button>
              </div>

              {answerPack && (
                <div className="space-y-4">
                  <div className="rounded-xl border ui-accent-border-soft ui-accent-bg-subtle p-3">
                    <p className="text-xs uppercase tracking-wider ui-accent-text">Definition</p>
                    <p className="mt-1 text-sm text-white">{answerPack.definition.text}</p>
                  </div>

                  <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3">
                    <p className="text-xs uppercase tracking-wider text-white/60">Quick Summary</p>
                    <div className="mt-2 space-y-1">
                      {(Array.isArray(answerPack.quick_summary)
                        ? answerPack.quick_summary.map(
                            (item) => `${item.pillar}: ${item.description}`
                          )
                        : answerPack.quick_summary.bullets
                      ).map((bullet, idx) => (
                        <p key={`summary-${idx}`} className="text-sm text-white/85">
                          • {bullet}
                        </p>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl border ui-accent-border-soft ui-accent-bg-subtle p-3">
                    <p className="text-xs uppercase tracking-wider ui-accent-text">Title</p>
                    <p className="mt-1 text-sm text-white font-semibold">{answerPack.title}</p>
                  </div>

                  <div className="rounded-xl border ui-accent-border-soft ui-accent-bg-subtle p-3">
                    <p className="text-xs uppercase tracking-wider ui-accent-text">
                      Definition Block
                    </p>
                    <p className="mt-1 text-sm text-white">{answerPack.definition_block}</p>
                  </div>

                  <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3">
                    <p className="text-xs uppercase tracking-wider text-white/60">
                      Quick Summary: The Three Pillars
                    </p>
                    <div className="mt-2 space-y-1">
                      {Array.isArray(answerPack.quick_summary)
                        ? answerPack.quick_summary.map((item, idx) => (
                            <div
                              key={`pillar-${idx}`}
                              className="rounded-lg border border-slate-700 bg-slate-900/40 p-2"
                            >
                              <p className="text-sm text-white font-medium">{item.pillar}</p>
                              <p className="text-sm text-white/80">{item.description}</p>
                            </div>
                          ))
                        : answerPack.quick_summary.bullets.map((bullet, idx) => (
                            <p key={`pillar-fallback-${idx}`} className="text-sm text-white/85">
                              • {bullet}
                            </p>
                          ))}
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3">
                    <p className="text-xs uppercase tracking-wider text-white/60">
                      How AI Citation Works
                    </p>
                    <div className="mt-2 overflow-x-auto">
                      <table className="min-w-full text-xs sm:text-sm text-white/80">
                        <thead className="text-left text-white/55 border-b border-slate-700">
                          <tr>
                            <th className="py-2 pr-4">Metric</th>
                            <th className="py-2 pr-4">Traditional SEO</th>
                            <th className="py-2">AI Visibility</th>
                          </tr>
                        </thead>
                        <tbody>
                          {answerPack.how_ai_citation_works_table.map((row, idx) => (
                            <tr key={`citation-row-${idx}`} className="border-b border-slate-800">
                              <td className="py-2 pr-4 text-white font-medium">{row.metric}</td>
                              <td className="py-2 pr-4">{row.traditional_seo}</td>
                              <td className="py-2 ui-accent-text">{row.ai_visibility}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3">
                    <p className="text-xs uppercase tracking-wider text-white/60">
                      How To Optimize For AI Citation
                    </p>
                    <div className="mt-2 space-y-1">
                      {answerPack.optimization_steps.map((step, idx) => (
                        <p key={`optimization-step-${idx}`} className="text-sm text-white/85">
                          {idx + 1}. {step}
                        </p>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3">
                    <p className="text-xs uppercase tracking-wider text-white/60">
                      Structured Table
                    </p>
                    <pre className="mt-3 text-xs ui-accent-text-soft bg-black/30 border border-white/10 rounded-lg p-3 overflow-x-auto">
                      {JSON.stringify(answerPack.table, null, 2)}
                    </pre>
                  </div>

                  <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3">
                    <p className="text-xs uppercase tracking-wider text-white/60">Sections</p>
                    <p className="text-xs uppercase tracking-wider text-white/60">
                      Why This Structure Succeeds
                    </p>
                    <div className="mt-2 space-y-1">
                      {answerPack.why_this_structure_succeeds.map((reason, idx) => (
                        <p key={`structure-reason-${idx}`} className="text-sm text-white/85">
                          • {reason}
                        </p>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3">
                    <p className="text-xs uppercase tracking-wider text-white/60">FAQ + Schema</p>
                    <div className="mt-2 space-y-2">
                      {answerPack.sections.map((item, idx) => (
                        <div key={`section-${idx}`}>
                          <p className="text-sm text-white font-medium">{item.heading}</p>
                          <p className="text-sm text-white/75">{item.content}</p>
                        </div>
                      ))}
                    </div>
                  </div>

                  <p className="text-xs text-white/50">
                    Use when: {answerPack.context_boundaries.use_when.join(' • ')}
                  </p>
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-slate-700 bg-slate-900 p-5">
              <h2 className="text-lg font-bold text-white mb-4 flex items-center gap-2">
                <Brain className="w-5 h-5 ui-accent-text-strong" />
                6. Prompt Coverage Score
              </h2>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3">
                  <p className="text-xs text-white/50">Coverage Score</p>
                  <p className="text-2xl font-bold ui-accent-text">
                    {coverageDiagnostics?.coverage_score ?? 0}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3">
                  <p className="text-xs text-white/50">Appearing</p>
                  <p className="text-2xl font-bold ui-accent-text">{coverageSummary.appearing}</p>
                </div>
                <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3">
                  <p className="text-xs text-white/50">Missing</p>
                  <p className="text-2xl font-bold text-rose-300">{coverageSummary.missing}</p>
                </div>
                <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3">
                  <p className="text-xs text-white/50">Untested</p>
                  <p className="text-2xl font-bold text-white">{coverageSummary.untested}</p>
                </div>
              </div>

              {!!coverageDiagnostics?.content_gaps?.length && (
                <div className="mt-4 space-y-2">
                  {coverageDiagnostics.content_gaps.map((gap, idx) => (
                    <p key={`gap-${idx}`} className="text-sm text-white/70">
                      • {gap}
                    </p>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-slate-700 bg-slate-900 p-5">
              <h2 className="text-lg font-bold text-white mb-4 flex items-center gap-2">
                <Link2 className="w-5 h-5 ui-accent-text-strong" />
                7. Next Steps: Reverse Engineer + CITE LEDGER
              </h2>
              <p className="text-sm text-white/60 mb-4">
                Use these results as clear next steps. Move optimized prompts into Reverse Engineer
                and verify outcomes in citation ledger traces.
              </p>
              <div className="flex flex-wrap gap-3">
                <Link
                  to={`/app/reverse-engineer?tool=model-diff&input=${encodeURIComponent(
                    promptReport?.optimized_prompt_rewrite || selectedPrompt || ''
                  )}&secondary=${encodeURIComponent(identity?.business_name || '')}`}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border ui-accent-border-soft ui-accent-bg-soft ui-accent-text text-sm font-medium hover:bg-[color:var(--accent-bg-strong)] transition"
                >
                  <Workflow className="w-4 h-4" /> Send To Reverse Engineer
                </Link>
                <Link
                  to={`/app/citations?section=prompt-ledger&url=${encodeURIComponent(
                    normalizePublicUrlInput(urlInput.trim()) || ''
                  )}`}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border ui-accent-border-soft ui-accent-bg-soft ui-accent-text text-sm font-medium hover:bg-[color:var(--accent-bg-strong)] transition"
                >
                  <Eye className="w-4 h-4" /> Open CITE LEDGER Context
                </Link>
              </div>
            </section>
          </div>
        )}

        {!queryResults && !loading && (
          <div className="text-center py-16">
            <Brain className="w-12 h-12 ui-accent-text-strong mx-auto mb-4" />
            <h3 className="text-white/70 text-lg font-semibold mb-2">
              Enter a URL to map prompt blind spots
            </h3>
            <p className="text-white/40 text-sm max-w-md mx-auto">
              The engine will generate prompt variants, diagnose why you miss citations, and map
              each prompt to a concrete content fix path.
            </p>
          </div>
        )}

        <div className="mt-10">
          <PlatformProofLoopCard />
        </div>

        <div className="mt-8 flex flex-wrap gap-3">
          <Link
            to="/app/citations"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border ui-accent-border-soft ui-accent-bg-soft ui-accent-text text-sm font-medium hover:bg-[color:var(--accent-bg-strong)] transition"
          >
            <Eye className="w-4 h-4" /> Citation Intelligence <ArrowRight className="w-3.5 h-3.5" />
          </Link>
          <Link
            to="/app/answer-presence"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border ui-accent-border-soft ui-accent-bg-soft ui-accent-text text-sm font-medium hover:bg-[color:var(--accent-bg-strong)] transition"
          >
            <Globe className="w-4 h-4" /> Answer Presence <ArrowRight className="w-3.5 h-3.5" />
          </Link>
          <Link
            to="/app/brand-integrity"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border ui-accent-border-soft ui-accent-bg-soft ui-accent-text text-sm font-medium hover:bg-[color:var(--accent-bg-strong)] transition"
          >
            <CheckCircle2 className="w-4 h-4" /> Brand Integrity{' '}
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      <PageQASection
        items={PROMPT_INTELLIGENCE_FAQ}
        heading="Understanding prompt intelligence for AI visibility"
        className="mt-6"
      />
    </div>
  );
}

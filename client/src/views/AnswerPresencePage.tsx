import React, { useState, useCallback, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
const CorpusRunnerPanel = React.lazy(() => import('../components/CorpusRunnerPanel.js'));
import { useAuthStore } from '../stores/authStore.js';
import { useEffectiveTheme } from '../stores/settingsStore.js';
import { useAnalysisStore } from '../stores/analysisStore.js';
import apiFetch from '../utils/api.js';
import {
  Globe,
  Eye,
  Search,
  BarChart3,
  Target,
  TrendingUp,
  ArrowRight,
  Layers3,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  MessageSquare,
  Brain,
  Loader2,
  ExternalLink,
  ChevronUp,
  ChevronDown,
} from 'lucide-react';
import { meetsMinimumTier } from '@aivis/shared-types';
import { usePageMeta } from '../hooks/usePageMeta.js';
import UpgradeWall from '../components/UpgradeWall.js';
import PlatformProofLoopCard from '../components/PlatformProofLoopCard.js';
import { normalizePublicUrlInput } from '../utils/targetKey.js';
import PageQASection from '../components/PageQASection.js';
import { buildFaqSchema, buildWebPageSchema } from '../lib/seoSchema.js';
import {
  CANONICAL_DIMENSIONS,
  CANONICAL_WEIGHTS,
  CANONICAL_DIMENSION_LABELS,
} from '@aivis/shared-types';

/* ── Static data ────────────────────────────────────── */
const AI_PLATFORMS = [
  { name: 'ChatGPT', color: 'ui-accent-text-strong', desc: 'Answer engine source under test' },
  { name: 'Perplexity', color: 'text-cyan-400', desc: 'Search-grounded answer source under test' },
  { name: 'Claude', color: 'text-violet-400', desc: 'Long-form answer source under test' },
  {
    name: 'Google AI',
    color: 'ui-accent-text-strong',
    desc: 'AI Overview and Gemini source under test',
  },
];

const PRESENCE_SIGNALS = [
  {
    icon: Eye,
    label: 'Direct Mention',
    detail: 'Your brand name appears explicitly in the AI-generated answer.',
  },
  {
    icon: ExternalLink,
    label: 'Citation Link',
    detail: 'The AI links to or references your domain as a source.',
  },
  {
    icon: MessageSquare,
    label: 'Contextual Reference',
    detail: 'Your brand is described or paraphrased without direct naming.',
  },
  {
    icon: AlertTriangle,
    label: 'Competitor Displacement',
    detail: 'A competitor appears in the answer space where you should be.',
  },
];

const VALUE_CARDS = [
  {
    icon: Globe,
    title: 'Gap: Missing presence on priority prompts',
    detail:
      'Identify prompts where your entity is absent or displaced when users ask category-defining questions.',
  },
  {
    icon: BarChart3,
    title: 'Evidence: Citation-state by prompt and engine',
    detail:
      'Capture direct mentions, citation links, uncited references, and competitor displacement as auditable records.',
  },
  {
    icon: Target,
    title: 'Fix: Evidence-linked remediation path',
    detail:
      'Map each missing or weak citation state to corrective actions in content structure, schema, and entity clarity.',
  },
  {
    icon: TrendingUp,
    title: 'Verification: Re-scan to prove lift',
    detail:
      'Re-run the same prompts and confirm citation-state movement from absent/uncited toward cited presence.',
  },
];

const WORKFLOW_STEPS = [
  {
    step: 1,
    label: 'Define scope',
    detail:
      'Provide a target URL to anchor entity extraction and prompt generation around your actual public surface.',
  },
  {
    step: 2,
    label: 'Run evidence capture',
    detail:
      'Execute prompts across AI engines and supporting search sources to collect answer-level citation evidence.',
  },
  {
    step: 3,
    label: 'Classify citation state',
    detail:
      'Label each result as cited, uncited, absent, or displaced so evidence can be traced to a concrete state.',
  },
  {
    step: 4,
    label: 'Generate fix graph',
    detail:
      'Attach corrective actions to every failing state so remediation is measurable and repeatable on re-scan.',
  },
];

const TIER_PATH = [
  {
    tier: 'Starter',
    title: 'Diagnostic baseline',
    detail:
      'Measure where citation-state fails and where competitor displacement is currently winning the answer surface.',
  },
  {
    tier: 'Signal',
    title: 'Cross-model validation',
    detail:
      'Strengthen confidence with triple-check verification, trend confidence, and cross-engine consistency checks.',
  },
  {
    tier: 'Score Fix',
    title: 'Remediation execution',
    detail:
      'Deploy evidence-linked fixes that target the exact prompts and states where citation fidelity is currently failing.',
  },
];

const ANSWER_PRESENCE_FAQ = [
  {
    question: 'What is Answer Presence tracking?',
    answer:
      'Answer Presence is a diagnostic layer that classifies your citation state across major answer engines. It records whether your entity is cited, uncited, absent, or displaced so each finding can be tied to a corrective action.',
  },
  {
    question: 'Which AI platforms are scanned?',
    answer:
      'By default, the scan evaluates AI-indexed web citation signals (DuckDuckGo/Bing). Live probing of ChatGPT, Perplexity, Claude, and Google AI surfaces is available on Alignment+ plans with AI probing enabled. Each engine uses the same prompt set for comparable evidence.',
  },
  {
    question: 'What is competitor displacement?',
    answer:
      'Competitor displacement is a failed citation outcome where another entity occupies the answer slot your brand should own. The report identifies the exact prompts, engines, and evidence traces involved.',
  },
  {
    question: 'What tier do I need for Answer Presence?',
    answer:
      'Answer Presence starts at Starter for diagnostic coverage. Alignment adds scheduling and multi-scan history. Signal adds triple-model validation, and Score Fix executes remediation tied to evidence from failed citation states.',
  },
  {
    question: 'How do I improve my answer presence?',
    answer:
      'Use the Gap -> Evidence -> Fix path: identify failing prompts, apply evidence-linked remediation, and rerun the same prompts to verify citation-state improvement.',
  },
];

type CitationState = 'CITED' | 'PARTIAL' | 'UNCITED' | 'BLOCKED' | 'MISATTRIBUTED';
type SeverityLevel = 'critical' | 'warning' | 'info';
type EffortLevel = 'low' | 'medium' | 'high';

type EngineReport = {
  url: string;
  domain: string;
  brandName: string;
  citationState: CitationState;
  citationStateReason: string;
  compositeScore: number;
  dimensions: Array<{
    name: string;
    weight: number;
    score: number;
    evidence: string;
    gap: string;
  }>;
  findings: Array<{
    id: string;
    severity: SeverityLevel;
    dimension: string;
    observation: string;
    evidence: string;
    impact: string;
    fix: string;
  }>;
  externalFootprint: {
    level: 'none' | 'minimal' | 'moderate' | 'strong';
    estimatedMentions: number;
    confirmedSources: string[];
    gaps: string[];
    unlinkedCitations: string[];
  };
  disambiguationRisk: {
    risk: 'none' | 'low' | 'medium' | 'high';
    competingEntities: string[];
    mitigation: string;
  };
  prioritizedFixes: Array<{
    rank: number;
    action: string;
    dimension: string;
    estimatedScoreLift: number;
    effort: EffortLevel;
  }>;
};

const STATE_CONFIG: Record<CitationState, { label: string; color: string; bg: string }> = {
  CITED: {
    label: 'CITED',
    color: 'text-emerald-300',
    bg: 'bg-emerald-500/15 border border-emerald-400/25',
  },
  PARTIAL: {
    label: 'PARTIAL',
    color: 'text-amber-300',
    bg: 'bg-amber-500/15 border border-amber-400/25',
  },
  UNCITED: {
    label: 'UNCITED',
    color: 'text-rose-300',
    bg: 'bg-rose-500/15 border border-rose-400/25',
  },
  BLOCKED: {
    label: 'BLOCKED',
    color: 'text-slate-300',
    bg: 'bg-slate-500/15 border border-slate-400/25',
  },
  MISATTRIBUTED: {
    label: 'MISATTRIBUTED',
    color: 'text-sky-300',
    bg: 'bg-sky-500/15 border border-sky-400/25',
  },
};

const PHASES = [
  { icon: Globe, label: 'Fetching page signals' },
  { icon: Search, label: 'Scanning external footprint' },
  { icon: CheckCircle2, label: 'Classifying citation state' },
  { icon: BarChart3, label: 'Building evidence report' },
] as const;

function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function scoreColor(score: number): string {
  if (score >= 75) return 'text-emerald-300';
  if (score >= 50) return 'text-amber-300';
  return 'text-rose-300';
}

function hostFromUrl(raw: string): string {
  try {
    return new URL(raw).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return raw
      .replace(/^https?:\/\//i, '')
      .split('/')[0]
      .replace(/^www\./i, '')
      .toLowerCase();
  }
}

function mapExistenceToEngineReport(existence: any): EngineReport {
  const url = String(existence?.url || '');
  const domain = hostFromUrl(url);
  const brandName = String(
    existence?.brandName || existence?.primaryEntity?.name || domain || 'Unknown'
  );

  const primaryEntity = existence?.primaryEntity || {};
  const authoritySignals = primaryEntity?.authoritySignals || {};
  const probeResults: any[] = Array.isArray(existence?.probeResults) ? existence.probeResults : [];
  const gaps: any[] = Array.isArray(existence?.gaps) ? existence.gaps : [];
  const actions: any[] = Array.isArray(existence?.actions) ? existence.actions : [];

  const queriesTested = Math.max(1, Number(existence?.queriesTested || probeResults.length || 1));
  const totalMentions = Number(existence?.totalMentions || 0);
  const totalCitations = Number(existence?.totalCitations || 0);

  const contentDepthScore = clampScore(Math.round((totalMentions / queriesTested) * 100));
  const schemaCoverageScore = clampScore(
    (authoritySignals.hasOrgSchema ? 45 : 0) +
      (authoritySignals.hasSameAs ? 25 : 0) +
      (authoritySignals.hasAuthor ? 10 : 0) +
      (Array.isArray(primaryEntity?.schemaTypes)
        ? Math.min(20, primaryEntity.schemaTypes.length * 4)
        : 0)
  );
  const aiReadabilityScore = clampScore(Math.round((totalCitations / queriesTested) * 100));
  const metadataQualityScore = clampScore(
    (authoritySignals.hasOrgSchema ? 40 : 20) +
      (authoritySignals.hasLLMsTxt ? 30 : 0) +
      (authoritySignals.robotsAllowsAICrawlers ? 30 : 0)
  );
  const headingStructureScore = clampScore(
    Array.isArray(primaryEntity?.headings) ? Math.min(100, primaryEntity.headings.length * 20) : 0
  );
  const technicalTrustScore = clampScore(
    (authoritySignals.robotsAllowsAICrawlers ? 55 : 15) +
      (authoritySignals.hasLLMsTxt ? 25 : 0) +
      (authoritySignals.hasOrgSchema ? 20 : 0)
  );

  const sameAsCount = Array.isArray(primaryEntity?.sameAsLinks)
    ? primaryEntity.sameAsLinks.length
    : 0;
  const entityClarityScore = clampScore(
    (authoritySignals.hasOrgSchema ? 40 : 0) +
      (authoritySignals.hasSameAs ? Math.min(40, 20 + sameAsCount * 5) : 0) +
      (authoritySignals.hasAuthor ? 20 : 0)
  );

  const dimensions = CANONICAL_DIMENSIONS.map((dim) => {
    const weight = CANONICAL_WEIGHTS[dim];
    const label = CANONICAL_DIMENSION_LABELS[dim];
    let score = 0;
    let evidence = '';
    let gap = '';

    switch (dim) {
      case 'schema_structured_data':
        score = schemaCoverageScore;
        evidence = `${Array.isArray(primaryEntity?.schemaTypes) ? primaryEntity.schemaTypes.length : 0} schema types and ${Array.isArray(primaryEntity?.sameAsLinks) ? primaryEntity.sameAsLinks.length : 0} sameAs links were detected.`;
        gap =
          schemaCoverageScore >= 70
            ? 'Entity schema is broadly present.'
            : 'Entity and relationship schema coverage is incomplete for disambiguation.';
        break;
      case 'entity_heading_signals':
        score = headingStructureScore;
        evidence = `${Array.isArray(primaryEntity?.headings) ? primaryEntity.headings.length : 0} heading signals were extracted from the audited page.`;
        gap =
          headingStructureScore >= 70
            ? 'Heading hierarchy offers sufficient extraction anchors.'
            : 'Heading hierarchy is too thin for reliable extraction blocks.';
        break;
      case 'authority_eeat':
        score = entityClarityScore;
        evidence = `Entity signals: org schema=${Boolean(authoritySignals.hasOrgSchema)}, sameAs=${sameAsCount}, author=${Boolean(authoritySignals.hasAuthor)}.`;
        gap =
          entityClarityScore >= 70
            ? 'Entity identity is well-defined for AI extraction.'
            : 'Entity identity is ambiguous or missing, reducing citation probability.';
        break;
      case 'meta_tags_open_graph':
        score = metadataQualityScore;
        evidence = `Signals observed: org schema=${Boolean(authoritySignals.hasOrgSchema)}, llms.txt=${Boolean(authoritySignals.hasLLMsTxt)}, crawler access=${Boolean(authoritySignals.robotsAllowsAICrawlers)}.`;
        gap =
          metadataQualityScore >= 70
            ? 'Metadata stack appears coherent.'
            : 'Metadata and machine-context signals are not complete or consistent.';
        break;
      case 'content_depth':
        score = contentDepthScore;
        evidence = `${totalMentions}/${queriesTested} tested prompts returned a brand mention.`;
        gap =
          contentDepthScore >= 70
            ? 'Coverage is broad across prompt classes.'
            : 'Brand remains absent in too many intent-bearing prompts.';
        break;
      case 'crawlability_bot_access':
        score = technicalTrustScore;
        evidence = `Crawler access and machine trust signals were ${technicalTrustScore >= 70 ? 'detected' : 'partially missing'}.`;
        gap =
          technicalTrustScore >= 70
            ? 'Crawlability baseline is healthy.'
            : 'Crawlability posture blocks or weakens AI retrieval confidence.';
        break;
      case 'renderability_page_speed':
        score = technicalTrustScore;
        evidence = `Crawler access and machine trust signals were ${technicalTrustScore >= 70 ? 'detected' : 'partially missing'}.`;
        gap =
          technicalTrustScore >= 70
            ? 'Renderability baseline is healthy.'
            : 'Renderability posture blocks or weakens AI retrieval confidence.';
        break;
      case 'citation_signal_quality':
        score = aiReadabilityScore;
        evidence = `${totalCitations}/${queriesTested} probes produced direct citation outcomes.`;
        gap =
          aiReadabilityScore >= 70
            ? 'Prompt-to-answer extraction is consistent.'
            : 'Content is still under-cited in generated answers.';
        break;
      case 'indexability_link_graph':
        score = headingStructureScore;
        evidence = `${Array.isArray(primaryEntity?.headings) ? primaryEntity.headings.length : 0} heading signals were extracted from the audited page.`;
        gap =
          headingStructureScore >= 70
            ? 'Indexability hierarchy offers sufficient extraction anchors.'
            : 'Indexability hierarchy is too thin for reliable extraction blocks.';
        break;
      case 'security_trust_signals':
        score = technicalTrustScore;
        evidence = `Crawler access and machine trust signals were ${technicalTrustScore >= 70 ? 'detected' : 'partially missing'}.`;
        gap =
          technicalTrustScore >= 70
            ? 'Security & trust baseline is healthy.'
            : 'Security & trust posture blocks or weakens AI retrieval confidence.';
        break;
    }

    return {
      name: CANONICAL_DIMENSION_LABELS[dim],
      weight,
      score,
      evidence,
      gap,
    };
  });

  const weightedComposite = clampScore(
    dimensions.reduce((sum, d) => sum + d.score * (d.weight / 100), 0)
  );

  const hasDisambiguationGap = gaps.some((gap) =>
    String(gap?.type || '').includes('disambiguation')
  );
  const hasEntityGap = gaps.some((gap) => String(gap?.type || '').includes('entity'));
  const blockedByCrawl = !authoritySignals.robotsAllowsAICrawlers;

  let citationState: CitationState = 'UNCITED';
  if (blockedByCrawl) citationState = 'BLOCKED';
  else if ((hasDisambiguationGap || hasEntityGap) && totalCitations <= 1)
    citationState = 'MISATTRIBUTED';
  else if (
    weightedComposite >= 75 &&
    totalCitations >= Math.max(2, Math.round(queriesTested * 0.25))
  )
    citationState = 'CITED';
  else if (weightedComposite >= 50 && totalMentions > 0) citationState = 'PARTIAL';

  const citationStateReason =
    citationState === 'CITED'
      ? 'Signals and external corroboration are strong enough for reliable answer-engine citation.'
      : citationState === 'PARTIAL'
        ? 'Some prompts return mentions, but citation reliability remains inconsistent across the tested query set.'
        : citationState === 'BLOCKED'
          ? 'Crawler and trust barriers limit or prevent answer-engine extraction for this entity.'
          : citationState === 'MISATTRIBUTED'
            ? 'Entity ambiguity and competing identity signals are causing answer systems to misattribute this brand.'
            : 'Current structure and footprint are insufficient for consistent answer-engine citation.';

  const foundExternalHosts = new Set<string>();
  const unlinkedCitations = new Set<string>();
  for (const probe of probeResults) {
    const webResults = Array.isArray(probe?.webResults) ? probe.webResults : [];
    for (const web of webResults) {
      if (!web?.url) continue;
      const host = hostFromUrl(String(web.url));
      if (!host || host === domain) continue;
      if (web?.mentioned) foundExternalHosts.add(host);
      if (web?.mentioned && !probe?.cited) unlinkedCitations.add(host);
    }
  }

  const estimatedMentions = totalMentions;
  const externalLevel: 'none' | 'minimal' | 'moderate' | 'strong' =
    estimatedMentions === 0
      ? 'none'
      : estimatedMentions < 4
        ? 'minimal'
        : estimatedMentions < 10
          ? 'moderate'
          : 'strong';

  const normalizedGap = (gap: any): string => String(gap?.description || '').trim();
  const externalFootprint = {
    level: externalLevel,
    estimatedMentions,
    confirmedSources: Array.from(foundExternalHosts).slice(0, 10),
    gaps: gaps.map(normalizedGap).filter(Boolean).slice(0, 8),
    unlinkedCitations: Array.from(unlinkedCitations).slice(0, 8),
  };

  const competingEntities = Array.isArray(existence?.topCompetitorDomains)
    ? existence.topCompetitorDomains.slice(0, 10)
    : [];

  const disambiguationRisk: EngineReport['disambiguationRisk'] = {
    risk: hasDisambiguationGap
      ? 'high'
      : hasEntityGap
        ? 'medium'
        : competingEntities.length > 0
          ? 'low'
          : 'none',
    competingEntities,
    mitigation:
      'Normalize Organization schema, add sameAs links, and repeat brand+category co-occurrence across high-intent pages and third-party citations.',
  };

  const findings = gaps.slice(0, 12).map((gap, index) => {
    const severityScore = Number(gap?.severity || 0);
    const severity: SeverityLevel =
      severityScore >= 0.75 ? 'critical' : severityScore >= 0.45 ? 'warning' : 'info';
    const dimension =
      String(gap?.type || '').includes('entity') ||
      String(gap?.type || '').includes('disambiguation')
        ? 'Schema Coverage'
        : String(gap?.type || '').includes('competition')
          ? 'Content Depth'
          : String(gap?.type || '').includes('trust')
            ? 'Security & Trust Signals'
            : 'AI Readability';

    return {
      id: `BRAG-${String(index + 1).padStart(3, '0')}`,
      severity,
      dimension,
      observation: normalizedGap(gap) || 'Gap detected in answer presence coverage.',
      evidence: gap?.relatedQuery
        ? `Triggered by query: "${String(gap.relatedQuery)}".`
        : 'Observed in the existence mapping probe and evidence ledger.',
      impact:
        severity === 'critical'
          ? 'Directly suppresses citation probability on high-value prompts.'
          : severity === 'warning'
            ? 'Reduces consistency and trust in answer-engine retrieval.'
            : 'Creates minor friction in extractability and attribution confidence.',
      fix: String(
        gap?.actionSuggestion ||
          'Apply schema, content, and trust remediation, then re-test the same prompt cluster.'
      ),
    };
  });

  const prioritizedFixes = actions.slice(0, 8).map((action, index) => {
    const priority = String(action?.priority || '').toLowerCase();
    const effort: EffortLevel =
      priority === 'critical' ? 'high' : priority === 'high' ? 'medium' : 'low';
    const estimatedScoreLift = priority === 'critical' ? 14 : priority === 'high' ? 9 : 5;
    return {
      rank: index + 1,
      action: String(action?.instruction || 'Implement evidence-linked remediation.'),
      dimension: String(action?.category || 'Security & Trust Signals'),
      estimatedScoreLift,
      effort,
    };
  });

  return {
    url,
    domain,
    brandName,
    citationState,
    citationStateReason,
    compositeScore: weightedComposite,
    dimensions,
    findings,
    externalFootprint,
    disambiguationRisk,
    prioritizedFixes,
  };
}

export default function AnswerPresencePage() {
  const navigate = useNavigate();
  const { isAuthenticated, user } = useAuthStore();
  const effectiveTheme = useEffectiveTheme();
  const isLightTheme = effectiveTheme === 'light';
  const latestResult = useAnalysisStore((s) => s.result);

  usePageMeta({
    title: 'Answer Presence Engine - AI Platform Visibility',
    description:
      'Classify citation state across AI answer engines and map each absence or displacement to evidence-linked remediation.',
    path: '/answer-presence',
    structuredData: [
      buildWebPageSchema({
        path: '/answer-presence',
        name: 'AI Answer Presence Engine | AiVIS Cite Ledger',
        description:
          'Evidence-led answer visibility diagnostics that classify citation state and produce corrective action paths.',
      }),
      buildFaqSchema(ANSWER_PRESENCE_FAQ, { path: '/answer-presence' }),
    ],
  });

  React.useEffect(() => {
    if (!isAuthenticated) navigate('/auth?mode=signin');
  }, [isAuthenticated, navigate]);

  const userTier = (user?.tier as any) || 'observer';
  const hasAccess = meetsMinimumTier(userTier, 'starter');
  // Corpus Probe uses /api/citations/test (Starter+), but the Existence Map
  // calls /api/citations/existence, which the server gates at Alignment+.
  // Starter users used to get a 403 on every Existence Map run.
  const canRunExistence = meetsMinimumTier(userTier, 'alignment');
  const [mode, setMode] = useState<'existence' | 'corpus'>(canRunExistence ? 'existence' : 'corpus');

  const pageTitleClass = isLightTheme ? 'text-slate-900' : 'text-white';
  const bodyTextClass = isLightTheme ? 'text-slate-600' : 'text-white/50';
  const mutedTextClass = isLightTheme ? 'text-slate-500' : 'text-white/45';
  const sectionCardClass = isLightTheme
    ? 'rounded-xl border border-slate-200 bg-white'
    : 'rounded-xl border border-slate-700 bg-slate-900';
  const inputClass = isLightTheme
    ? 'w-full pl-10 pr-4 py-3 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder-slate-400 focus:outline-none focus:border-orange-400 focus:ring-1 focus:ring-orange-400/25 transition'
    : 'w-full pl-10 pr-4 py-3 rounded-xl border border-slate-700 bg-slate-950 text-white placeholder-white/30 focus:outline-none focus:border-orange-400 focus:ring-1 focus:ring-orange-400/25 transition';

  const defaultUrl = latestResult?.url || '';
  const [urlInput, setUrlInput] = useState(defaultUrl);
  const [status, setStatus] = useState<'idle' | 'running' | 'done' | 'error'>('idle');
  const [phase, setPhase] = useState(0);
  const [report, setReport] = useState<EngineReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'overview' | 'findings' | 'fixes'>('overview');
  const [expandedFinding, setExpandedFinding] = useState<number | null>(null);
  const timerRef = useRef<number | null>(null);

  React.useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
      }
    };
  }, []);

  const handleUrlSubmit = useCallback(
    async (e?: React.FormEvent) => {
      e?.preventDefault();
      const normalized = normalizePublicUrlInput(urlInput.trim());
      if (!normalized) return;

      setStatus('running');
      setPhase(0);
      setReport(null);
      setError(null);
      setTab('overview');
      setExpandedFinding(null);

      let localPhase = 0;
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
      }
      timerRef.current = window.setInterval(() => {
        localPhase = Math.min(localPhase + 1, PHASES.length - 1);
        setPhase(localPhase);
      }, 1400);

      try {
        const response = await apiFetch('/api/citations/existence', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: normalized,
            queryCount: meetsMinimumTier(userTier, 'signal') ? 25 : 15,
          }),
          timeoutMs: 180000,
        });

        if (timerRef.current !== null) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }

        if (!response.ok) {
          const payload = await response.json().catch(() => ({}));
          throw new Error(payload?.error || payload?.detail || `Audit failed (${response.status})`);
        }

        const payload = await response.json();
        const mapped = mapExistenceToEngineReport(payload?.report || {});
        setPhase(PHASES.length - 1);
        setReport(mapped);
        setStatus('done');
      } catch (err: any) {
        if (timerRef.current !== null) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        setError(String(err?.message || 'Answer presence audit failed'));
        setStatus('error');
      }
    },
    [urlInput, userTier]
  );

  /* ── Upgrade wall for free plan ── */
  if (!hasAccess) {
    return (
      <div className={`answer-presence-page ${isLightTheme ? 'answer-presence-page--light' : ''}`}>
        <div className="py-16">
          <h1 className={`text-2xl font-semibold mb-4 ${pageTitleClass}`}>
            Answer Presence Engine
          </h1>
          <p
            className={`text-lg mb-8 max-w-2xl ${isLightTheme ? 'text-slate-600' : 'text-white/60'}`}
          >
            Gap: your entity is absent or displaced on high-intent prompts. Evidence: this engine
            records citation-state across major answer systems. Fix: each failing state maps to
            remediation actions you can execute and verify on re-scan.
          </p>
          <UpgradeWall
            feature="Answer Presence Engine"
            description="Unlock evidence-linked citation diagnostics and remediation pathways."
            requiredTier="starter"
          />

          {/* AI Platforms */}
          <div className="mt-12">
            <h2 className={`text-lg font-bold mb-4 ${pageTitleClass}`}>
              Evidence sources monitored
            </h2>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {AI_PLATFORMS.map((platform) => (
                <div key={platform.name} className={`${sectionCardClass} p-4 text-center`}>
                  <p className={`font-bold text-sm ${platform.color}`}>{platform.name}</p>
                  <p
                    className={`text-[11px] mt-1 ${isLightTheme ? 'text-slate-500' : 'text-white/40'}`}
                  >
                    {platform.desc}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Presence signal types */}
          <div className="mt-10">
            <h2 className={`text-lg font-bold mb-4 ${pageTitleClass}`}>Citation-state signals</h2>
            <div className="grid sm:grid-cols-2 gap-4">
              {PRESENCE_SIGNALS.map((signal) => (
                <div key={signal.label} className={`flex gap-3 ${sectionCardClass} p-4`}>
                  <signal.icon className="w-5 h-5 text-cyan-400 flex-shrink-0 mt-0.5" />
                  <div>
                    <p className={`font-semibold text-sm ${pageTitleClass}`}>{signal.label}</p>
                    <p className={`text-xs leading-relaxed ${mutedTextClass}`}>{signal.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Value cards */}
          <div className="mt-10 grid sm:grid-cols-2 gap-6">
            {VALUE_CARDS.map((card) => (
              <div key={card.title} className={`${sectionCardClass} p-6`}>
                <card.icon className="w-8 h-8 text-cyan-400 mb-3" />
                <h3 className={`font-semibold mb-2 ${pageTitleClass}`}>{card.title}</h3>
                <p className={`text-sm leading-relaxed ${bodyTextClass}`}>{card.detail}</p>
              </div>
            ))}
          </div>

          {/* Tier progression */}
          <div className="mt-12">
            <h2 className={`text-xl font-bold mb-6 ${pageTitleClass}`}>Tier progression</h2>
            <div className="space-y-4">
              {TIER_PATH.map((t, i) => (
                <div key={t.tier} className="flex gap-4 items-start">
                  <div className="flex-shrink-0 w-8 h-8 rounded-full bg-cyan-500/20 border border-cyan-400/30 flex items-center justify-center text-cyan-300 text-sm font-bold">
                    {i + 1}
                  </div>
                  <div>
                    <p className={`font-semibold ${pageTitleClass}`}>
                      {t.tier} - {t.title}
                    </p>
                    <p className={`text-sm ${bodyTextClass}`}>{t.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* ── Main page for Starter+ ── */
  return (
    <div
      className={`answer-presence-page space-y-6 ${isLightTheme ? 'answer-presence-page--light' : ''}`}
    >
      <div className="max-w-6xl">
        {/* Header */}
        <div className="flex items-center gap-3 mb-2">
          <h1 className={`text-xl font-semibold ${pageTitleClass}`}>Answer Presence Engine</h1>
          <span className="ml-auto px-2 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/25 text-cyan-300 text-[10px] font-bold uppercase tracking-widest">
            Starter+
          </span>
        </div>
        <p className={`text-sm mb-8 max-w-2xl ${bodyTextClass}`}>
          Gap: detect where your entity fails to appear. Evidence: capture citation-state by prompt
          and engine. Fix: execute corrective actions and verify outcome shifts on re-scan.
        </p>

        {/* Platform overview */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-10">
          {AI_PLATFORMS.map((platform) => (
            <div key={platform.name} className={`${sectionCardClass} p-4`}>
              <p className={`font-bold text-sm ${platform.color}`}>{platform.name}</p>
              <p
                className={`text-[11px] mt-1 ${isLightTheme ? 'text-slate-500' : 'text-white/40'}`}
              >
                {platform.desc}
              </p>
            </div>
          ))}
        </div>

        {/* Mode tabs */}
        <div className="flex gap-1 mb-8 rounded-xl border border-white/10 bg-white/[0.03] p-1 w-fit">
          <button
            type="button"
            onClick={() => setMode('existence')}
            className={`rounded-lg px-4 py-2 text-sm font-medium transition-all ${
              mode === 'existence'
                ? 'bg-white/10 text-white shadow'
                : 'text-white/40 hover:text-white/70'
            }`}
          >
            Existence Map
          </button>
          <button
            type="button"
            onClick={() => setMode('corpus')}
            className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-all ${
              mode === 'corpus'
                ? 'bg-[#c8a96e]/20 text-[#c8a96e] shadow'
                : 'text-white/40 hover:text-white/70'
            }`}
          >
            Corpus Probe
            <span className="rounded bg-[#c8a96e]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#c8a96e]">
              300 queries
            </span>
          </button>
        </div>

        {/* Corpus Probe mode */}
        {mode === 'corpus' && (
          <React.Suspense
            fallback={
              <div className="flex items-center gap-2 text-sm text-white/40 py-12 justify-center">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading corpus runner…
              </div>
            }
          >
            <CorpusRunnerPanel
              defaultEntity={urlInput || latestResult?.url || ''}
              userTier={userTier}
            />
          </React.Suspense>
        )}

        {/* Existence Map mode */}
        {mode === 'existence' && !canRunExistence && (
          <UpgradeWall
            feature="Existence Map"
            description="Map where your entity appears across AI answer engines. Corpus Probe is included in your plan."
            requiredTier="alignment"
          />
        )}
        {
          mode === 'existence' && canRunExistence && (
            <>
              {/* URL input form */}
              <form onSubmit={handleUrlSubmit} className="mb-10">
                <div className="flex gap-3">
                  <div className="flex-1 relative">
                    <Globe
                      className={`absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 ${isLightTheme ? 'text-slate-400' : 'text-white/30'}`}
                    />
                    <input
                      type="text"
                      value={urlInput}
                      onChange={(e) => setUrlInput(e.target.value)}
                      placeholder="Enter URL to generate Gap -> Evidence -> Fix citation diagnostics..."
                      className={inputClass}
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={!urlInput.trim() || status === 'running'}
                    className="px-6 py-3 rounded-xl bg-gradient-to-r from-cyan-600 to-[color:var(--accent-primary)] text-[#06231c] font-semibold hover:from-cyan-500 hover:to-[color:var(--accent-primary-hover)] disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center gap-2"
                  >
                    {status === 'running' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                    {status === 'running' ? 'Running audit...' : 'Run audit'}
                  </button>
                </div>
              </form>

              {status === 'running' && (
                <div className={`${sectionCardClass} p-5 mb-10`}>
                  <div className="space-y-2">
                    {PHASES.map((phaseItem, index) => {
                      const done = index < phase;
                      const active = index === phase;
                      return (
                        <div
                          key={phaseItem.label}
                          className={`flex items-center gap-3 py-1 ${index > phase ? 'opacity-45' : 'opacity-100'}`}
                        >
                          {active ? (
                            <Loader2 className="w-4 h-4 animate-spin text-cyan-300" />
                          ) : done ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-300" />
                          ) : (
                            <phaseItem.icon className="w-4 h-4 text-white/35" />
                          )}
                          <span
                            className={`text-sm ${done ? 'text-white/75' : active ? 'text-white' : 'text-white/45'}`}
                          >
                            {phaseItem.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {status === 'error' && error && (
                <div className="mb-10 rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
                  <AlertTriangle className="w-4 h-4 inline mr-2" />
                  {error}
                </div>
              )}

              {status === 'done' && report && (
                <div className="mb-10 space-y-4">
                  <div className="grid gap-4 md:grid-cols-[1fr,120px]">
                    <div className={`${sectionCardClass} p-4`}>
                      <p className="text-[11px] uppercase tracking-[0.1em] text-white/40 mb-2">
                        Citation state
                      </p>
                      <div className="flex items-center gap-2 mb-2">
                        <span
                          className={`px-2.5 py-1 rounded-md text-xs font-semibold ${STATE_CONFIG[report.citationState].bg} ${STATE_CONFIG[report.citationState].color}`}
                        >
                          {STATE_CONFIG[report.citationState].label}
                        </span>
                        <span className="text-xs text-white/45">{report.domain}</span>
                      </div>
                      <p className={`text-sm leading-relaxed ${bodyTextClass}`}>
                        {report.citationStateReason}
                      </p>
                    </div>

                    <div className={`${sectionCardClass} p-4 text-center`}>
                      <p className="text-[11px] uppercase tracking-[0.1em] text-white/40">Score</p>
                      <p
                        className={`text-4xl font-mono font-semibold ${scoreColor(report.compositeScore)}`}
                      >
                        {report.compositeScore}
                      </p>
                      <p className="text-xs text-white/45">/100</p>
                    </div>
                  </div>

                  <div className={`${sectionCardClass} p-4`}>
                    <p className="text-[11px] uppercase tracking-[0.1em] text-white/40 mb-3">
                      Dimensions
                    </p>
                    <p className="text-xs text-white/50 mb-3">
                      This is the Answer Presence subscore (6 citation-state dimensions). The
                      canonical platform readiness score remains the CITE LEDGER model across ten
                      scoring families on Methodology.
                    </p>
                    <div className="space-y-3">
                      {report.dimensions.map((dimension) => (
                        <div key={dimension.name}>
                          <div className="flex items-center justify-between text-sm mb-1">
                            <span className={pageTitleClass}>{dimension.name}</span>
                            <span className={`font-mono ${scoreColor(dimension.score)}`}>
                              {dimension.score}
                            </span>
                          </div>
                          <div className="h-1.5 rounded bg-white/10 overflow-hidden">
                            <div
                              className={`h-full ${dimension.score >= 75 ? 'bg-emerald-400' : dimension.score >= 50 ? 'bg-amber-400' : 'bg-rose-400'}`}
                              style={{ width: `${dimension.score}%` }}
                            />
                          </div>
                          <p className="text-xs text-white/45 mt-1">{dimension.gap}</p>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 border-b border-white/10">
                    {[
                      { id: 'overview' as const, label: 'External footprint' },
                      { id: 'findings' as const, label: `Findings (${report.findings.length})` },
                      {
                        id: 'fixes' as const,
                        label: `Prioritized fixes (${report.prioritizedFixes.length})`,
                      },
                    ].map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setTab(item.id)}
                        className={`px-3 py-2 text-sm border-b-2 ${tab === item.id ? 'border-cyan-300 text-cyan-200' : 'border-transparent text-white/55'}`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>

                  {tab === 'overview' && (
                    <div className={`${sectionCardClass} p-4 space-y-3`}>
                      <div className="grid sm:grid-cols-3 gap-3">
                        <div className="rounded-lg border border-white/10 bg-charcoal p-3">
                          <p className="text-[10px] uppercase tracking-[0.1em] text-white/45">
                            Estimated mentions
                          </p>
                          <p className="text-2xl font-mono text-white">
                            {report.externalFootprint.estimatedMentions}
                          </p>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-charcoal p-3">
                          <p className="text-[10px] uppercase tracking-[0.1em] text-white/45">
                            Footprint level
                          </p>
                          <p className="text-sm font-mono uppercase text-white/80">
                            {report.externalFootprint.level}
                          </p>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-charcoal p-3">
                          <p className="text-[10px] uppercase tracking-[0.1em] text-white/45">
                            Disambiguation risk
                          </p>
                          <p className="text-sm font-mono uppercase text-white/80">
                            {report.disambiguationRisk.risk}
                          </p>
                        </div>
                      </div>
                      {report.externalFootprint.confirmedSources.length > 0 && (
                        <div>
                          <p className="text-[11px] uppercase tracking-[0.1em] text-white/40 mb-1">
                            Confirmed sources
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {report.externalFootprint.confirmedSources.map((source) => (
                              <span
                                key={source}
                                className="px-2 py-1 rounded bg-charcoal text-xs text-white/75 border border-white/10"
                              >
                                {source}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                      {report.externalFootprint.gaps.length > 0 && (
                        <div>
                          <p className="text-[11px] uppercase tracking-[0.1em] text-white/40 mb-1">
                            Gaps
                          </p>
                          <ul className="space-y-1">
                            {report.externalFootprint.gaps.slice(0, 6).map((gap) => (
                              <li key={gap} className="text-sm text-white/70">
                                {gap}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}

                  {tab === 'findings' && (
                    <div className="space-y-2">
                      {report.findings.map((finding, index) => {
                        const open = expandedFinding === index;
                        return (
                          <div key={finding.id} className={`${sectionCardClass} overflow-hidden`}>
                            <button
                              type="button"
                              onClick={() => setExpandedFinding(open ? null : index)}
                              className="w-full px-4 py-3 flex items-center gap-3 text-left"
                            >
                              <span
                                className={`text-[10px] uppercase px-2 py-0.5 rounded ${finding.severity === 'critical' ? 'bg-rose-500/20 text-rose-300' : finding.severity === 'warning' ? 'bg-amber-500/20 text-amber-300' : 'bg-sky-500/20 text-sky-300'}`}
                              >
                                {finding.severity}
                              </span>
                              <span className="text-xs font-mono text-white/40">{finding.id}</span>
                              <span className="text-sm text-white/80 flex-1">
                                {finding.observation}
                              </span>
                              {open ? (
                                <ChevronUp className="w-4 h-4 text-white/50" />
                              ) : (
                                <ChevronDown className="w-4 h-4 text-white/50" />
                              )}
                            </button>
                            {open && (
                              <div className="border-t border-white/10 px-4 py-3 space-y-2">
                                <p className="text-xs text-white/50">
                                  <strong>Evidence:</strong> {finding.evidence}
                                </p>
                                <p className="text-xs text-white/50">
                                  <strong>Impact:</strong> {finding.impact}
                                </p>
                                <p className="text-xs text-white/50">
                                  <strong>Fix:</strong> {finding.fix}
                                </p>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {tab === 'fixes' && (
                    <div className="space-y-2">
                      {report.prioritizedFixes.map((fix) => (
                        <div
                          key={`${fix.rank}-${fix.action}`}
                          className={`${sectionCardClass} p-4 flex gap-3`}
                        >
                          <div className="w-7 h-7 rounded-full bg-charcoal border border-white/10 text-xs font-mono text-white/70 flex items-center justify-center">
                            {fix.rank}
                          </div>
                          <div className="flex-1">
                            <p className="text-sm text-white/85 mb-1">{fix.action}</p>
                            <p className="text-xs text-white/45">
                              {fix.dimension} · +{fix.estimatedScoreLift} pts · effort {fix.effort}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {status === 'idle' && (
                <div className="text-center py-16">
                  <Globe className="w-12 h-12 text-cyan-400/40 mx-auto mb-4" />
                  <h3
                    className={`text-lg font-semibold mb-2 ${isLightTheme ? 'text-slate-700' : 'text-white/70'}`}
                  >
                    Enter a URL to scan answer presence
                  </h3>
                  <p
                    className={`text-sm max-w-md mx-auto ${isLightTheme ? 'text-slate-500' : 'text-white/40'}`}
                  >
                    The Answer Presence Engine runs your URL through AI platforms and web search
                    engines to classify citation-state and return evidence-linked corrective
                    actions.
                  </p>
                </div>
              )}

              {/* How it works */}
              <div className="mt-12">
                <h2 className={`text-xl font-bold mb-6 flex items-center gap-2 ${pageTitleClass}`}>
                  <Layers3 className="w-5 h-5 text-cyan-400" />
                  Gap → Evidence → Fix execution
                </h2>
                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {WORKFLOW_STEPS.map((step) => (
                    <div key={step.step} className={`${sectionCardClass} p-5`}>
                      <div className="w-8 h-8 rounded-full bg-cyan-500/20 border border-cyan-400/30 flex items-center justify-center text-cyan-300 text-sm font-bold mb-3">
                        {step.step}
                      </div>
                      <h3 className={`font-semibold text-sm mb-1 ${pageTitleClass}`}>
                        {step.label}
                      </h3>
                      <p className={`text-xs leading-relaxed ${mutedTextClass}`}>{step.detail}</p>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) /* end mode === 'existence' */
        }

        {/* Cross-links */}
        <div className="mt-10">
          <PlatformProofLoopCard />
        </div>

        <div className="mt-8 flex flex-wrap gap-3">
          <Link
            to="/app/prompt-intelligence"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-violet-400/20 bg-violet-500/10 text-violet-300 text-sm font-medium hover:bg-violet-500/20 transition"
          >
            <Brain className="w-4 h-4" /> Prompt Intelligence <ArrowRight className="w-3.5 h-3.5" />
          </Link>
          <Link
            to="/app/citations"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-violet-400/20 bg-violet-500/10 text-violet-300 text-sm font-medium hover:bg-violet-500/20 transition"
          >
            <Eye className="w-4 h-4" /> Citation Intelligence <ArrowRight className="w-3.5 h-3.5" />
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
        items={ANSWER_PRESENCE_FAQ}
        heading="Understanding citation-state diagnostics"
        className="mt-6"
      />
    </div>
  );
}

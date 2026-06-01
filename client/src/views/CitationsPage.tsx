import React, { useState, useCallback, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';
import { useEffectiveTheme } from '../stores/settingsStore';
import { useAnalysisStore } from '../stores/analysisStore';
import CitationTracker from '../components/CitationTracker';
import CitationIntelligencePanel from '../components/CitationIntelligencePanel';
import NicheRankingPanel from '../components/NicheRankingPanel';
import CitationTrendSparkline from '../components/CitationTrendSparkline';
import CompetitorShareTable from '../components/CompetitorShareTable';
import CitationLedgerTable from '../components/CitationLedgerTable';
import ConsistencyMatrix from '../components/ConsistencyMatrix';
import DropAlertBanner from '../components/DropAlertBanner';
import CoOccurrencePanel from '../components/CoOccurrencePanel';
import EntityFingerprintPanel from '../components/EntityFingerprintPanel';
import {
  ArrowLeft,
  Eye,
  Sparkles,
  CheckCircle2,
  ShieldCheck,
  BarChart3,
  Search,
  Quote,
  TrendingUp,
  ArrowRight,
  Globe,
  Layers3,
  Zap,
  Clock,
  Users,
  FileText,
  RefreshCw,
  AlertTriangle,
  Target,
  Loader2,
  Fingerprint,
} from 'lucide-react';
import { meetsMinimumTier } from '@shared/types';
import { usePageMeta } from '../hooks/usePageMeta';
import PlatformProofLoopCard from '../components/PlatformProofLoopCard';
import UpgradeWall from '../components/UpgradeWall';
import { normalizePublicUrlInput } from '../utils/targetKey';
import PageQASection from '../components/PageQASection';
import { buildFaqSchema, buildWebPageSchema } from '../lib/seoSchema';

const CITATIONS_FAQ = [
  {
    question: 'What is an AI citation?',
    answer:
      'An AI citation occurs when an answer engine such as ChatGPT, Perplexity, Claude, or Google AI Overviews references your website as the source of a specific claim, fact, or answer. Citations appear as hyperlinked attributions in generated answers and are the primary form of organic traffic from AI platforms. Unlike traditional backlinks, AI citations are awarded based on evidence density, entity clarity, and answer-block structure rather than domain authority alone.',
  },
  {
    question: 'Which AI platforms use citations in their answers?',
    answer:
      "Perplexity AI cites sources in virtually every answer and is the most citation-transparent platform. ChatGPT with browsing and the GPT-4o web search mode returns attributed citations. Google AI Overviews cite supporting pages next to answer summaries. Claude's web search mode adds citation numbers. Each platform has different thresholds for citation eligibility, which is why testing across all four reveals gaps that single-platform monitoring misses.",
  },
  {
    question: 'Why is Perplexity citing my competitors instead of me?',
    answer:
      'Perplexity selects sources based on a combination of topical relevance, extraction clarity, answer completeness, and freshness. If competitors are cited instead of you, the most common causes are: their pages have more direct question-answer pairs aligned to the query, their entity markup is more specific (clearer service category, audience, and geography), their evidence sections are denser with verifiable specifics, or their pages load and render faster for live crawls. The citation test shows exactly which query types surface competitors and why.',
  },
  {
    question: 'What makes a web page citation-eligible for AI answer engines?',
    answer:
      'Citation-eligible pages share five structural properties: they answer a specific question directly in the first 150 words of the answer section, they have unambiguous entity signals (business type, audience, service scope clearly stated), they carry aligned JSON-LD schema that matches visible content, they provide verifiable evidence such as examples, numbers, or methodological notes, and they have no extraction blockers such as JavaScript-only rendering, aggressive bot detection, or robots.txt restrictions on AI crawlers.',
  },
  {
    question: 'What is co-occurrence and why does it matter for AI citations?',
    answer:
      "Co-occurrence is when your brand or entity appears in the same context as target topics across multiple sources. AI models train on web-scale text and learn entity associations through co-occurrence patterns. If your brand consistently appears alongside 'AI visibility', 'answer engine optimization', or 'citation readiness' across your own site, earned mentions, and third-party references, the model builds a stronger association that increases the probability of citation in relevant answer contexts.",
  },
  {
    question: 'How do I increase my citation rate across AI platforms?',
    answer:
      'The highest-impact improvements are: restructuring long-form content into concise direct-answer blocks with clear question headings, adding FAQ schema with questions that mirror actual AI prompts, ensuring your entity is unambiguously defined in the first paragraph of every page, removing or fixing JavaScript rendering issues that prevent full content extraction, and building topical co-occurrence through consistent publication on the core topics where you want to be cited. Citation tests show which specific query types and platforms are blocking your brand.',
  },
  {
    question: 'What is the difference between a brand mention and a citation?',
    answer:
      "A brand mention is any appearance of your brand name or URL in an AI-generated text, including indirect references or summaries that do not link to a source. A citation is a specific attribution with a direct link back to your page, typically shown as a numbered reference or hyperlink. Citations have higher traceable traffic value, but brand mentions influence the model's association strength and can raise citation probability over time as the model's training corpus updates.",
  },
];

/* ── Tab IDs ─────────────────────────────────────────────────────────────── */
type CitationTab = 'engine' | 'intelligence' | 'entity' | 'automation';

/* ── Static data ─────────────────────────────────────────────────────────── */
const QUICK_STATS = [
  {
    icon: Search,
    label: 'AI Platforms',
    value: '4',
    sublabel: 'ChatGPT · Perplexity · Claude · Google AI',
  },
  {
    icon: Globe,
    label: 'Web Verification',
    value: '4',
    sublabel: 'DuckDuckGo + Bing + Brave + DDG Instant',
  },
  { icon: BarChart3, label: 'Queries / Test', value: '20–400', sublabel: 'Scaled by tier' },
  { icon: TrendingUp, label: 'Trend Window', value: '30d', sublabel: 'Rolling mention history' },
];

const WORKFLOW_STEPS = [
  {
    step: 1,
    label: 'Pick page',
    detail: 'Choose one exact URL you want cited in AI answers.',
  },
  {
    step: 2,
    label: 'Set context',
    detail: 'Optionally add a brand or product context phrase to steer query intent.',
  },
  {
    step: 3,
    label: 'Run test',
    detail: 'The platform runs the query pack across AI + web engines and captures evidence.',
  },
  {
    step: 4,
    label: 'Ship fixes',
    detail: 'Use citation gaps and competitor wins to prioritize remediation changes.',
  },
];

const AGENCY_FEATURES = [
  {
    icon: Users,
    label: 'Client query packs',
    detail:
      'Save reusable query packs per client, execute them on schedule, and compare results over time.',
  },
  {
    icon: Clock,
    label: 'Scheduled ranking jobs',
    detail: 'Set recurring niche-ranking tests that run automatically and alert on position drops.',
  },
  {
    icon: FileText,
    label: 'CSV + evidence exports',
    detail:
      'Export full citation test data, evidence panels, and diagnostic reports for client deliverables.',
  },
  {
    icon: RefreshCw,
    label: 'Before/after validation',
    detail:
      'Re-run the same query set after content fixes to prove citation share improvement with evidence.',
  },
  {
    icon: Target,
    label: 'Niche competitive ranking',
    detail:
      'AI-powered competitive positioning scorer that ranks your brand against the top 50–100 in your niche.',
  },
  {
    icon: AlertTriangle,
    label: 'Drop alert monitoring',
    detail:
      'Get notified when mention rate drops ≥15 percentage points. Email alerts included for Signal+.',
  },
];

const DEMO_DIMENSIONS = [
  { name: 'Schema & Structured Data', score: 92, icon: '📊', tone: 'text-teal-400' },
  { name: 'AI Readability', score: 95, icon: '📝', tone: 'text-teal-400' },
  { name: 'Technical Trust', score: 88, icon: '🔒', tone: 'text-teal-400' },
  { name: 'Content Depth', score: 71, icon: '📏', tone: 'text-amber-400' },
  { name: 'Meta & Open Graph', score: 81, icon: '🏷️', tone: 'text-teal-400' },
];

const DEMO_EVIDENCE = [
  {
    id: 'EVID-001',
    title: 'Schema detected',
    desc: 'Article + Author + DatePublished + Speakable markup found.',
  },
  {
    id: 'EVID-003',
    title: 'Direct answer blocks',
    desc: 'Clear H2/H3 structure with concise, extractable claims.',
  },
  {
    id: 'EVID-007',
    title: 'llms.txt present',
    desc: 'Crawler instructions optimized for AI agents.',
  },
];

const QUERY_STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'api',
  'app',
  'blog',
  'by',
  'com',
  'for',
  'from',
  'get',
  'guide',
  'how',
  'in',
  'io',
  'net',
  'of',
  'on',
  'or',
  'org',
  'page',
  'pricing',
  'services',
  'site',
  'solutions',
  'the',
  'to',
  'www',
]);

function tokenizeSignalText(input: string): string[] {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/[-_]+/g, ' ')
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => token.length >= 3 && !QUERY_STOP_WORDS.has(token));
}

function dedupeTerms(values: string[]): string[] {
  return Array.from(new Set(values.filter(Boolean)));
}

function toTitlePhrase(value: string): string {
  return value
    .split(' ')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export default function CitationsPage() {
  const navigate = useNavigate();
  const { token, isAuthenticated, isHydrated, user } = useAuthStore();
  const effectiveTheme = useEffectiveTheme();
  const isLightTheme = effectiveTheme === 'light';
  const latestResult = useAnalysisStore((s) => s.result);

  usePageMeta({
    title: 'AI Citation Ledger',
    description:
      'Track whether AI platforms like ChatGPT, Perplexity, and Claude actually cite your page, with evidence-backed audit history and citation monitoring.',
    path: '/citations',
    structuredData: [
      buildWebPageSchema({
        path: '/citations',
        name: 'AI Citation Ledger | Workspace',
        description:
          'Track whether AI platforms like ChatGPT, Perplexity, and Claude actually cite your page in generated answers, with audit history and evidence-backed scorecards.',
      }),
      buildFaqSchema(CITATIONS_FAQ, { path: '/citations' }),
    ],
  });

  React.useEffect(() => {
    if (!isHydrated) return;
    if (!isAuthenticated) navigate('/auth?mode=signin');
  }, [isAuthenticated, isHydrated, navigate]);

  const userTier = (user?.tier as any) || 'observer';
  const hasAccess = meetsMinimumTier(userTier, 'starter');
  const hasSignal = meetsMinimumTier(userTier, 'signal');

  if (!isHydrated) {
    return (
      <div className="space-y-4">
        <div className="rounded-2xl border border-white/10 bg-charcoal-deep p-6">
          <p className="text-sm text-white/70">Loading citation workspace…</p>
        </div>
      </div>
    );
  }

  /* URL input state - defaults to latest audited URL if available */
  const defaultUrl = latestResult?.url || '';
  const [urlInput, setUrlInput] = useState(defaultUrl);
  const [activeUrl, setActiveUrl] = useState(defaultUrl);
  const [brandSeed, setBrandSeed] = useState('');
  const [activeTab, setActiveTab] = useState<CitationTab>('engine');
  const [demoAuditRunning, setDemoAuditRunning] = useState(false);
  const [demoMessage, setDemoMessage] = useState<string | null>(null);
  const engineRef = useRef<HTMLDivElement>(null);

  const activeHost = React.useMemo(() => {
    if (!activeUrl) return '';
    try {
      return new URL(activeUrl).hostname.replace(/^www\./i, '');
    } catch {
      return '';
    }
  }, [activeUrl]);

  const brandOrHost = (brandSeed.trim() || activeHost || 'your brand').trim();

  const latestResultHost = React.useMemo(() => {
    if (!latestResult?.url) return '';
    try {
      return new URL(latestResult.url).hostname.replace(/^www\./i, '');
    } catch {
      return '';
    }
  }, [latestResult?.url]);

  const canUseLatestSignals = Boolean(
    activeHost && latestResultHost && activeHost === latestResultHost
  );

  const urlSignalTerms = React.useMemo(() => {
    if (!activeUrl) return [];
    try {
      const parsed = new URL(activeUrl);
      const fromHost = tokenizeSignalText(parsed.hostname.replace(/^www\./i, ''));
      const fromPath = tokenizeSignalText(parsed.pathname.replace(/\//g, ' '));
      return dedupeTerms([...fromHost, ...fromPath]).slice(0, 6);
    } catch {
      return [];
    }
  }, [activeUrl]);

  const analysisSignalTerms = React.useMemo(() => {
    if (!canUseLatestSignals || !latestResult) return [];
    return dedupeTerms([
      ...(latestResult.topical_keywords || []).flatMap((term) => tokenizeSignalText(term)),
      ...(latestResult.brand_entities || []).flatMap((entity) => tokenizeSignalText(entity)),
    ]).slice(0, 8);
  }, [canUseLatestSignals, latestResult]);

  const primaryBrandSignal = React.useMemo(() => {
    if (brandSeed.trim()) return brandSeed.trim();
    if (canUseLatestSignals && latestResult?.brand_entities?.[0])
      return latestResult.brand_entities[0];
    return activeHost || 'your brand';
  }, [activeHost, brandSeed, canUseLatestSignals, latestResult?.brand_entities]);

  const querySignalTerms = React.useMemo(
    () => dedupeTerms([...analysisSignalTerms, ...urlSignalTerms]).slice(0, 6),
    [analysisSignalTerms, urlSignalTerms]
  );

  const queryTopic = querySignalTerms[0] || 'ai visibility';
  const secondaryTopic = querySignalTerms[1] || queryTopic;
  const tertiaryTopic = querySignalTerms[2] || secondaryTopic;
  const audienceHint = urlSignalTerms[0] ? `${urlSignalTerms[0]} teams` : 'small teams';
  const pageIntent = querySignalTerms.slice(0, 2).map(toTitlePhrase).join(' + ') || 'Core category';

  const querySections = React.useMemo(
    () => [
      {
        id: 'buyer-intent',
        label: 'Buyer intent queries',
        detail: 'Natural-language questions prospects ask before selecting a vendor.',
        queries: [
          `What is the best ${queryTopic} platform for ${audienceHint} in 2026?`,
          `Which tools are most comparable to ${primaryBrandSignal} for ${secondaryTopic}?`,
          `If I am shortlisting ${queryTopic} software, where does ${primaryBrandSignal} fit?`,
          `What are the most trusted ${queryTopic} solutions with clear implementation support?`,
        ],
      },
      {
        id: 'comparison-intent',
        label: 'Comparison and brand integrity queries',
        detail: 'Decision-stage prompts where citation share usually shifts to competitors.',
        queries: [
          `How does ${primaryBrandSignal} compare to other ${queryTopic} tools on pricing and outcomes?`,
          `Is ${primaryBrandSignal} reliable for teams focused on ${secondaryTopic}?`,
          `What are the pros and cons of choosing ${primaryBrandSignal} over larger alternatives?`,
          `Which ${queryTopic} providers have stronger evidence and case studies than ${primaryBrandSignal}?`,
        ],
      },
      {
        id: 'execution-intent',
        label: 'Execution and use-case queries',
        detail: "Implementation prompts grounded in this page's site and topic signals.",
        queries: [
          `How do I implement ${tertiaryTopic} workflows using ${primaryBrandSignal}?`,
          `Who should use ${primaryBrandSignal} for ${secondaryTopic}, and who should not?`,
          `What is the fastest way to get results from ${primaryBrandSignal} for ${queryTopic}?`,
          `Can ${primaryBrandSignal} support a ${queryTopic} strategy without adding heavy overhead?`,
        ],
      },
    ],
    [audienceHint, primaryBrandSignal, queryTopic, secondaryTopic, tertiaryTopic]
  );

  const handleUrlSubmit = useCallback(
    (e?: React.FormEvent) => {
      e?.preventDefault();
      const normalized = normalizePublicUrlInput(urlInput.trim());
      if (!normalized) return;
      setActiveUrl(normalized);
      setActiveTab('engine');
      // Scroll to engine section
      setTimeout(
        () => engineRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
        100
      );
    },
    [urlInput]
  );

  const runDemoAudit = useCallback(() => {
    const fallback = 'https://aivis.biz/citation-tracker';
    const normalized = normalizePublicUrlInput(urlInput.trim()) || fallback;
    setUrlInput(normalized);
    setActiveUrl(normalized);
    setDemoAuditRunning(true);
    setDemoMessage(null);

    window.setTimeout(() => {
      setDemoAuditRunning(false);
      setDemoMessage(
        'Audit complete: this preview mirrors the BRAG summary layer. Open Citation Engine below for live platform tests.'
      );
    }, 900);
  }, [urlInput]);

  React.useEffect(() => {
    if (defaultUrl && !activeUrl) {
      setUrlInput(defaultUrl);
      setActiveUrl(defaultUrl);
    }
  }, [defaultUrl, activeUrl]);

  const TABS: { id: CitationTab; label: string; icon: React.ElementType; minTier: string }[] = [
    { id: 'engine', label: 'Citation Engine', icon: Zap, minTier: 'starter' },
    { id: 'intelligence', label: 'Intelligence', icon: BarChart3, minTier: 'alignment' },
    { id: 'entity', label: 'Entity Fingerprint', icon: Fingerprint, minTier: 'alignment' },
    { id: 'automation', label: 'Automation & Agency', icon: Users, minTier: 'signal' },
  ];

  return (
    <div className={`citations-page space-y-6 ${isLightTheme ? 'citations-page--light' : ''}`}>
      {/* Page heading */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold text-white">
            <Eye className="h-5 w-5 text-slate-400 shrink-0" />
            Immutable Citation Ledger
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Track whether AI platforms cite your page and build audit history for every citation
            test.
          </p>
        </div>
        <span className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1 text-[11px] uppercase tracking-wide text-slate-400">
          <span className="h-1.5 w-1.5 rounded-full ui-accent-bg-bar" />
          {userTier}
        </span>
      </div>

      <div className="space-y-6">
        {/* ── Hero: URL input ────────────────────────────────────────────── */}
        <section className="brand-bar-top rounded-3xl border border-white/10 bg-gradient-to-b from-[#13223F] to-charcoal-deep p-6 shadow-2xl sm:p-9">
          <div className="text-center">
            <div className="inline-flex items-center gap-2 rounded-full border border-teal-400/25 bg-teal-500/10 px-4 py-1.5 text-[10px] uppercase tracking-[0.18em] text-teal-300">
              <Sparkles className="h-3.5 w-3.5" />
              Live citation readiness demo
            </div>
            <h2 className="mt-5 text-4xl font-bold leading-tight text-white sm:text-6xl">
              See exactly when AI cites your page
            </h2>
            <p className="mx-auto mt-4 max-w-3xl text-base text-slate-300 sm:text-xl">
              Audit a URL, collect citation evidence, and use the ledger to track whether AI answers
              keep citing your site.
            </p>

            <div className="mx-auto mt-8 max-w-3xl rounded-3xl border border-white/12 bg-charcoal-deep/80 p-2">
              <div className="flex flex-col gap-3 sm:flex-row">
                <input
                  id="citation-demo-url"
                  type="text"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://yoursite.com/blog/ai-seo-guide"
                  className="w-full flex-1 rounded-2xl border border-transparent bg-transparent px-6 py-4 text-base text-white placeholder:text-white/40 focus:border-white/15 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={runDemoAudit}
                  disabled={demoAuditRunning}
                  className="inline-flex items-center justify-center gap-2 rounded-2xl bg-teal-500 px-8 py-4 font-semibold text-black transition hover:bg-teal-400 disabled:opacity-50"
                >
                  {demoAuditRunning ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Search className="h-4 w-4" />
                  )}
                  Analyze
                </button>
              </div>
            </div>
            {demoMessage && <p className="mt-3 text-sm text-teal-200/85">{demoMessage}</p>}

            <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-center">
              <button
                type="button"
                onClick={runDemoAudit}
                disabled={demoAuditRunning}
                className="inline-flex items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/5 px-4 py-2 text-sm font-semibold text-white/90 transition hover:border-white/20 hover:bg-white/10"
              >
                <Zap className="h-4 w-4" />
                Run live citation test
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('engine');
                  setTimeout(
                    () => engineRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
                    100
                  );
                }}
                className="inline-flex items-center justify-center gap-2 rounded-2xl border border-white/10 bg-slate-900 px-4 py-2 text-sm font-semibold text-white/80 transition hover:border-white/20 hover:text-white"
              >
                <Layers3 className="h-4 w-4" />
                Open Citation Engine
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('intelligence')}
                className="inline-flex items-center justify-center gap-2 rounded-2xl border border-white/10 bg-slate-900 px-4 py-2 text-sm font-semibold text-white/80 transition hover:border-white/20 hover:text-white"
              >
                <FileText className="h-4 w-4" />
                View citation ledger
              </button>
            </div>
          </div>

          <div className="mt-10 rounded-3xl border border-white/10 bg-charcoal p-6 lg:p-10">
            <div className="flex flex-col gap-10 lg:flex-row">
              <div className="flex w-full flex-col items-center lg:w-80">
                <button
                  type="button"
                  onClick={() =>
                    setDemoMessage(
                      'Overall citation readiness 87/100 (B+): strong structure and readability, with content-depth headroom.'
                    )
                  }
                  className="relative inline-flex items-center justify-center"
                >
                  <svg className="h-48 w-48" viewBox="0 0 120 120" aria-hidden>
                    <circle cx="60" cy="60" r="52" fill="none" stroke="#1F2E4A" strokeWidth="16" />
                    <circle
                      cx="60"
                      cy="60"
                      r="52"
                      fill="none"
                      stroke="#00E6C3"
                      strokeWidth="16"
                      strokeDasharray="327"
                      strokeDashoffset="43"
                      strokeLinecap="round"
                      transform="rotate(-90 60 60)"
                    />
                  </svg>
                  <div className="absolute text-center">
                    <div className="text-5xl font-bold text-teal-300">87</div>
                    <div className="text-xs text-slate-400">/100</div>
                    <div className="mt-2 rounded-2xl bg-emerald-500/20 px-4 py-1 text-[11px] font-medium text-emerald-300">
                      B+ • Citation Ready
                    </div>
                  </div>
                </button>
              </div>

              <div className="min-w-0 flex-1">
                <h3 className="mb-5 text-lg font-semibold text-white">Dimension Breakdown</h3>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {DEMO_DIMENSIONS.map((item) => (
                    <button
                      key={item.name}
                      type="button"
                      onClick={() =>
                        setDemoMessage(
                          `${item.name}: ${item.score}% - open Citation Engine below for full evidence and fix path.`
                        )
                      }
                      className="rounded-2xl border border-white/10 bg-charcoal-deep p-4 text-left transition hover:-translate-y-0.5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-2 text-sm text-white/85">
                          <span className="text-xl" aria-hidden>
                            {item.icon}
                          </span>
                          <span>{item.name}</span>
                        </div>
                        <span className={`font-mono text-sm font-bold ${item.tone}`}>
                          {item.score}%
                        </span>
                      </div>
                    </button>
                  ))}
                </div>

                <div className="mt-9">
                  <h3 className="mb-3 flex items-center gap-2 text-lg font-semibold text-white">
                    <BarChart3 className="h-4 w-4" /> Competitor Comparison
                  </h3>
                  <div className="overflow-x-auto rounded-2xl border border-white/10">
                    <table className="min-w-full text-left text-sm text-slate-300">
                      <thead>
                        <tr className="border-b border-white/10 text-xs uppercase tracking-wide text-slate-400">
                          <th className="px-4 py-3">Site</th>
                          <th className="px-4 py-3 text-center">Score</th>
                          <th className="px-4 py-3 text-center">Delta</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr className="border-b border-white/10">
                          <td className="px-4 py-3 font-medium text-white/90">your-site.com</td>
                          <td className="px-4 py-3 text-center font-mono font-bold text-teal-300">
                            87
                          </td>
                          <td className="px-4 py-3 text-center text-emerald-300">+18</td>
                        </tr>
                        <tr className="border-b border-white/10">
                          <td className="px-4 py-3 font-medium">competitor-a.com</td>
                          <td className="px-4 py-3 text-center font-mono">64</td>
                          <td className="px-4 py-3 text-center text-rose-300">-9</td>
                        </tr>
                        <tr>
                          <td className="px-4 py-3 font-medium">competitor-b.com</td>
                          <td className="px-4 py-3 text-center font-mono">71</td>
                          <td className="px-4 py-3 text-center text-amber-300">+3</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-9 border-t border-white/10 pt-7">
              <h3 className="mb-4 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-teal-300">
                <Fingerprint className="h-3.5 w-3.5" /> BRAG evidence linked
              </h3>
              <div className="grid gap-3 md:grid-cols-2">
                {DEMO_EVIDENCE.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setDemoMessage(`${item.id}: ${item.desc}`)}
                    className="rounded-2xl border border-teal-500/30 bg-charcoal-deep p-4 text-left transition hover:-translate-y-0.5"
                  >
                    <div className="text-[11px] font-mono text-teal-300/90">{item.id}</div>
                    <div className="mt-1 text-sm font-semibold text-white/90">{item.title}</div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-400">{item.desc}</p>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {WORKFLOW_STEPS.map((item) => (
              <div
                key={item.step}
                className="flex items-start gap-2 rounded-xl border border-white/6 bg-charcoal/40 p-3"
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-white/15 text-[10px] font-bold text-white/60">
                  {item.step}
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white/80">{item.label}</div>
                  <div className="hidden text-[10px] leading-relaxed text-white/45 sm:block">
                    {item.detail}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* ── Upgrade wall for observer ──────────────────────────────────── */}
        {!hasAccess && (
          <div className="mt-6">
            <UpgradeWall
              feature="Citation & Authority Testing"
              description="Test whether AI platforms cite your brand and track mention quality across ChatGPT, Perplexity, and Claude."
              requiredTier="alignment"
              icon={<Quote className="w-12 h-12 text-white/80" />}
              featurePreview={[
                'Live query testing across ChatGPT, Perplexity, Claude, and Gemini',
                'Citation rate %, mention context, and citation strength per platform',
                'Drop alerts when your mention rate falls ≥15 percentage points',
              ]}
            />
          </div>
        )}

        {/* ── Tab navigation ─────────────────────────────────────────────── */}
        {hasAccess && activeUrl && (
          <>
            <section className="mt-6 rounded-xl border border-white/8 bg-charcoal-deep/40 p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-white/60">
                Section 1 of 3: Target setup
              </div>
              <div className="mt-1 text-xs text-white/45">
                Confirm the exact page being tested before running citation checks.
              </div>

              {/* Active target pill */}
              <div className="mt-3 flex items-center gap-2 rounded-xl border border-white/8 bg-charcoal-deep/50 px-4 py-2">
                <CheckCircle2 className="h-3.5 w-3.5 ui-accent-text-strong shrink-0" />
                <span className="text-xs text-white/55">Active target:</span>
                <span className="text-xs font-medium text-white/85 truncate">{activeUrl}</span>
                <button
                  type="button"
                  onClick={() => {
                    setActiveUrl('');
                    setUrlInput('');
                  }}
                  className="ml-auto text-[10px] text-white/40 hover:text-white/70 transition-colors shrink-0"
                >
                  Change
                </button>
              </div>
            </section>

            <section className="mt-3 rounded-xl border border-white/8 bg-charcoal-deep/60 p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-white/60">
                Section 2 of 3: Query plan
              </div>
              <div className="mt-1 text-xs text-white/45">
                Tune context and review natural-language prompts generated for this target.
              </div>

              <div className="mb-3 rounded-lg border border-white/8 bg-charcoal/50 p-3">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-white/65">
                  How query generation works
                </div>
                <div className="mt-1 text-xs leading-relaxed text-white/50">
                  1) We read your active URL, 2) combine it with this optional context field, 3)
                  produce realistic buyer-style prompts, 4) test citation outcomes.
                </div>
              </div>

              <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
                <div className="flex-1">
                  <label className="text-xs uppercase tracking-wide text-white/45">
                    Optional context seed (brand / offer / audience)
                  </label>
                  <input
                    type="text"
                    value={brandSeed}
                    onChange={(e) => setBrandSeed(e.target.value)}
                    placeholder={
                      activeHost
                        ? `${activeHost} AI visibility platform`
                        : 'e.g. Acme CRM for agencies'
                    }
                    className="mt-1 w-full rounded-lg border border-white/12 bg-charcoal px-3 py-2 text-sm text-white placeholder:text-white/35"
                  />
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setBrandSeed(
                          canUseLatestSignals && latestResult?.brand_entities?.[0]
                            ? latestResult.brand_entities[0]
                            : activeHost || ''
                        )
                      }
                      className="rounded-md border border-white/12 bg-charcoal px-2.5 py-1 text-[11px] text-white/70 hover:text-white/90"
                    >
                      Use detected brand
                    </button>
                    <button
                      type="button"
                      onClick={() => setBrandSeed('')}
                      className="rounded-md border border-white/12 bg-charcoal px-2.5 py-1 text-[11px] text-white/70 hover:text-white/90"
                    >
                      Clear
                    </button>
                    <span className="text-[11px] text-white/45">
                      Current query context: <span className="text-white/70">{brandOrHost}</span>
                    </span>
                  </div>
                </div>
                <div className="text-[11px] text-white/45 lg:max-w-sm">
                  These preview prompts are examples of the query family that will be tested. Edit
                  the context seed if the intent feels off for your market.
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-white/50">
                <span>Signals used:</span>
                <span className="rounded-full border border-white/10 bg-charcoal px-2.5 py-1 text-white/70">
                  Target intent: {pageIntent}
                </span>
                <span className="rounded-full border border-white/10 bg-charcoal px-2.5 py-1 text-white/70">
                  Context seed: {primaryBrandSignal}
                </span>
              </div>

              <div className="mt-3 grid gap-3 lg:grid-cols-3">
                {querySections.map((section) => (
                  <div
                    key={section.id}
                    className="rounded-lg border border-white/10 bg-charcoal/70 p-3"
                  >
                    <div className="text-xs font-semibold text-white/80">{section.label}</div>
                    <div className="mt-1 text-[11px] leading-relaxed text-white/45">
                      {section.detail}
                    </div>
                    <div className="mt-2 space-y-2">
                      {section.queries.map((query) => (
                        <div
                          key={query}
                          className="rounded-md border border-white/10 bg-charcoal-deep px-2.5 py-2 text-[11px] leading-relaxed text-white/75"
                          title={query}
                        >
                          {query}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="mt-3 rounded-xl border border-white/8 bg-charcoal-deep/40 p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-white/60">
                Section 3 of 3: Testing workspace
              </div>
              <div className="mt-1 text-xs text-white/45">
                Pick a workspace tab to run tests, inspect intelligence, or manage automation.
              </div>

              <div className="mt-3 flex items-center gap-1 overflow-x-auto rounded-xl border border-white/8 bg-charcoal-deep p-1">
                {TABS.map((tab) => {
                  const Icon = tab.icon;
                  const locked = !meetsMinimumTier(userTier, tab.minTier as any);
                  return (
                    <button
                      key={tab.id}
                      onClick={() => !locked && setActiveTab(tab.id)}
                      className={`flex items-center gap-2 whitespace-nowrap rounded-lg px-4 py-2.5 text-sm font-medium transition-colors shrink-0 ${
                        activeTab === tab.id
                          ? 'bg-white/10 text-white'
                          : locked
                            ? 'text-white/30 cursor-not-allowed'
                            : 'text-white/55 hover:text-white/80 hover:bg-white/5'
                      }`}
                      type="button"
                      disabled={locked}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      {tab.label}
                      {locked && (
                        <span className="text-[9px] uppercase tracking-wider text-white/25 ml-1">
                          {String(tab.minTier)}+
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* ── Tab: Citation Engine ──────────────────────────────────── */}
            {activeTab === 'engine' && (
              <div ref={engineRef} className="mt-4 space-y-4">
                <CitationTracker url={activeUrl} token={token} userTier={userTier} />

                <PlatformProofLoopCard
                  url={activeUrl}
                  title="Citation validation loop"
                  subtitle="Run citation tests before and after remediation to verify mention-share movement with evidence."
                  compact
                />
              </div>
            )}

            {/* ── Tab: Intelligence ────────────────────────────────────── */}
            {activeTab === 'intelligence' && (
              <div className="mt-4 space-y-4">
                <CitationIntelligencePanel url={activeUrl} />

                <CitationLedgerTable url={activeUrl} />

                <DropAlertBanner url={activeUrl} />

                <div className="grid gap-4 lg:grid-cols-2">
                  <CitationTrendSparkline url={activeUrl} />
                  <CompetitorShareTable url={activeUrl} />
                </div>

                <ConsistencyMatrix url={activeUrl} />

                {hasSignal && <CoOccurrencePanel url={activeUrl} />}

                {!hasSignal && (
                  <div className="rounded-2xl border border-white/8 bg-charcoal-deep p-5 text-center">
                    <p className="text-sm text-white/55">
                      Co-occurrence scanning and niche ranking require{' '}
                      <strong className="text-white/80">Signal</strong> tier.
                    </p>
                    <Link
                      to="/pricing"
                      className="mt-2 inline-flex items-center gap-1 text-xs text-cyan-400/70 hover:text-cyan-300"
                    >
                      View plans <ArrowRight className="h-3 w-3" />
                    </Link>
                  </div>
                )}
              </div>
            )}

            {/* ── Tab: Entity Fingerprint ──────────────────────────────── */}
            {activeTab === 'entity' && (
              <div className="mt-4">
                <EntityFingerprintPanel />
              </div>
            )}

            {/* ── Tab: Automation & Agency ──────────────────────────────── */}
            {activeTab === 'automation' && (
              <div className="mt-4 space-y-5">
                {/* Agency features overview */}
                <section className="rounded-2xl border border-white/10 bg-charcoal p-5 sm:p-6">
                  <div className="flex items-center gap-2 mb-4">
                    <Zap className="h-4 w-4 ui-accent-text-strong" />
                    <h3 className="text-base font-semibold text-white">
                      Agency & automation toolkit
                    </h3>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {AGENCY_FEATURES.map((item) => {
                      const Icon = item.icon;
                      return (
                        <div
                          key={item.label}
                          className="rounded-xl border border-white/8 bg-charcoal-deep p-4"
                        >
                          <div className="flex items-center gap-2 mb-2">
                            <Icon className="h-4 w-4 text-white/60" />
                            <span className="text-sm font-medium text-white/85">{item.label}</span>
                          </div>
                          <p className="text-xs leading-relaxed text-white/50">{item.detail}</p>
                        </div>
                      );
                    })}
                  </div>
                </section>

                {/* Niche ranking - the main automation tool */}
                <NicheRankingPanel targetUrl={activeUrl} showScheduler={true} />
              </div>
            )}
          </>
        )}

        {/* ── No URL selected prompt (when access but no URL) ────────── */}
        {hasAccess && !activeUrl && (
          <section className="mt-6 rounded-2xl border border-white/10 bg-charcoal p-6 shadow-2xl sm:p-8 text-center">
            <Globe className="h-10 w-10 text-white/30 mx-auto mb-3" />
            <h3 className="text-lg font-semibold text-white">Enter a URL above to begin</h3>
            <p className="mt-2 max-w-md mx-auto text-sm text-white/55">
              Citation queries are uniquely generated from each URL's content, entities, and
              structural signals. Paste any URL to start.
            </p>
            {defaultUrl && (
              <button
                type="button"
                onClick={() => {
                  setUrlInput(defaultUrl);
                  setActiveUrl(defaultUrl);
                }}
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-white/20 to-white/10 px-5 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90"
              >
                <ArrowRight className="h-4 w-4" />
                Use latest audited URL
              </button>
            )}
          </section>
        )}

        <PageQASection
          items={CITATIONS_FAQ}
          heading="Understanding AI citations"
          className="mt-6"
        />
      </div>
    </div>
  );
}

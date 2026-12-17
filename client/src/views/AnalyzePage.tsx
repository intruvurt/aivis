import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import Spinner from '../components/Spinner.js';
import {
  Zap,
  Globe,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  Sparkles,
  Clock3,
  Workflow,
  RefreshCcw,
  Wand2,
  Lock,
  X,
  ClipboardPaste,
  Info,
} from 'lucide-react';
import {
  AiVisibilityIcon,
  AnswerDecompilerIcon,
  ScoreFixIcon,
  AuditEngineIcon,
} from '../components/icons/index.js';
import { useAuthStore } from '../stores/authStore.js';
import { useAuthSessionRestore } from '../hooks/useAuthSessionRestore.js';
import { API_URL } from '../config.js';
import type {
  AnalysisResponse,
  PipelineScanStage,
  ScanEvent,
  TextSummary,
} from '@aivis/shared-types';
import apiFetch from '../utils/api.js';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { PLATFORM_NARRATIVE } from '../constants/platformNarrative.js';
import PlatformShiftBanner from '../components/PlatformShiftBanner.js';
import FeatureInstruction from '../components/FeatureInstruction.js';
import AeoContextPanel from '../components/AeoContextPanel.js';
import ConversionCTA from '../components/ConversionCTA.js';
import LiveAuditProgress from '../components/LiveAuditProgress.js';
import { isRecoverableChunkError, recoverFromChunkError } from '../lib/chunkRecovery.js';
import { isLikelyPublicUrl, normalizePublicUrlInput } from '../utils/targetKey.js';
import { hasValidAnalysisResult } from '../utils/analysisResult.js';
import { describeWorkerStage, normalizeAuditStage } from '../utils/auditStageMap.js';
import PageQASection from '../components/PageQASection.js';
import { buildFaqSchema, buildWebPageSchema } from '../lib/seoSchema.js';
import {
  dismissOnboarding,
  getOnboardingStep,
  setOnboardingStep,
} from '../utils/onboardingTour.js';
import { emitGrowthBrainEvent } from '../services/growthBrainService.js';
import { CITE_LEDGER_WEIGHT_SUMMARY } from '../config/citeLedgerDimensions.js';
import SyntheticResultBanner from '../components/SyntheticResultBanner.js';

const AnalyzeCognitionView = React.lazy(() => import('./AnalyzeCognitionView.js'));
const ScanResultScreen = React.lazy(() => import('../components/ScanResultScreen.js'));
const ShareButtons = React.lazy(() => import('../components/ShareButtons.js'));
const COGNITION_FALLBACK_COPY =
  'Live crawl visualization is temporarily unavailable. You can still submit a URL and view audit results.';

class SafePanel extends React.Component<
  React.PropsWithChildren<{ fallback: React.ReactNode }>,
  { hasError: boolean }
> {
  constructor(props: React.PropsWithChildren<{ fallback: React.ReactNode }>) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch(error: unknown) {
    // A tab opened before a deploy asks for a chunk hash that no longer exists
    // (Pages answers 404 HTML). Reload onto the new build instead of showing
    // "temporarily unavailable" for the rest of the session.
    if (isRecoverableChunkError(error) && recoverFromChunkError()) return;
    console.error('[AnalyzePage] visualization panel crashed:', error);
  }
  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

// ---------------------------------------------------------------------------
// Design tokens (amber palette, no green)
//
//   --accent        #c8a96e   warm amber, primary interactive colour
//   --accent-light  #f0e4c8   pale amber, text on dark surfaces
//   --accent-dark   #1a1208   near-black warm, text on amber buttons
//   --accent-hover  #2e2415   very dark amber, hover border
//
// Inline utility shorthands used throughout this file:
//   accent-border   border-[#c8a96e]/25
//   accent-bg       bg-[#c8a96e]/10
//   accent-text     text-[#f0e4c8]
//   accent-strong   text-[#c8a96e]
// ---------------------------------------------------------------------------

const normalizeUrl = normalizePublicUrlInput;

const PROGRESS_SSE_RETRY_LIMIT = 6;
const PROGRESS_SSE_RETRY_BASE_MS = 400;

const SCORE_SOURCE_LABELS: Record<string, string> = {
  preview: 'Preview Score',
  cache_hit: 'Cached Score',
  evidence: 'Live Evidence Score',
  ai_fallback: 'AI Fallback Score',
  deterministic: 'Deterministic Score',
  deterministic_fallback: 'Deterministic Fallback',
  hard_guard_zero: 'Hard Guard Score',
};

function resolveScoreSource(result: AnalysisResponse): string {
  const direct = (result as any)?.score_source;
  if (typeof direct === 'string' && direct.trim().length > 0) return direct;

  const integrityMode = (result as any)?.analysis_integrity?.mode;
  if (integrityMode === 'deterministic-fallback') return 'deterministic_fallback';
  if (integrityMode === 'scrape-only') return 'deterministic';

  return 'evidence';
}

function scoreSourceLabel(result: AnalysisResponse): string {
  const source = resolveScoreSource(result);
  return SCORE_SOURCE_LABELS[source] || 'Live Evidence Score';
}

function createRequestId(): string {
  return `req_${new Date().getTime()}_${globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 8)}`;
}

const ANALYZE_FAQ = [
  {
    question: 'What is an AI visibility audit?',
    answer:
      'An AI visibility audit measures how well a website can be read, extracted, and cited by AI answer engines such as ChatGPT, Perplexity, Claude, and Google AI Overviews. It tests whether your content is structured, entity-clear, and evidence-dense enough for AI systems to trust and quote. Unlike traditional SEO audits that focus on keyword ranking, an AI visibility audit scores citation readiness, extraction clarity, trust signals, and machine-readable structure.',
  },
  {
    question: "Why isn't my site showing up in AI-generated answers?",
    answer:
      'Most websites fail AI visibility checks for one or more of these reasons: weak entity clarity (AI cannot resolve what the business is or who it serves), missing FAQ and answer blocks (questions are buried in long prose instead of concise extractable sections), incomplete or mismatched JSON-LD schema (machine-readable signals contradict visible content), thin evidence (claims without proof, examples, or citations), and no trust language such as methodology disclosures or verifiable credentials. The audit engine identifies exactly which blockers apply to your site and ranks them by impact.',
  },
  {
    question: 'What do the audit scores mean?',
    answer: `The overall visibility score is a composite out of 100 that combines ten evidence-backed scoring families: ${CITE_LEDGER_WEIGHT_SUMMARY}. Scores below 20 indicate critical extractability blockers (grade F). Scores 20-39 are Poor (grade D) - significant structural barriers. Scores 40-59 are Fair (grade C) - parseable but deprioritized. Scores 60-79 are Good (grade B) - citation-ready with minor gaps. Scores 80 and above are Excellent (grade A) - consistently citable across major AI engines.`,
  },
  {
    question: 'Which AI platforms does this audit check against?',
    answer:
      'These audits evaluate citation readiness across the four major AI answer surfaces: ChatGPT (OpenAI), Perplexity AI, Claude (Anthropic), and Google AI Overviews (formerly SGE). Each platform has different extraction thresholds, citation criteria, and entity resolution preferences. The audit scores are calibrated against observable citation behavior across all four platforms so improvements transfer across the ecosystem rather than optimizing for a single engine.',
  },
  {
    question: 'How long does an audit take?',
    answer:
      'Most audits complete in 30-60 seconds. The pipeline fetches the live page, extracts visible content and structured data, runs multi-signal technical checks, and sends the evidence package through an AI analysis chain that scores each dimension and generates prioritized recommendations. Observer (free) tier uses a single AI model. Signal tier runs a Triple-Check Pipeline with three independent models for higher scoring confidence.',
  },
  {
    question: 'What is the difference between AI visibility and traditional SEO?',
    answer:
      'Traditional SEO optimizes for keyword-match ranking algorithms that score pages on backlinks, anchor text, and keyword density. AI visibility optimization prepares content for probabilistic extraction: answering specific questions concisely, structuring content with clear entity-subject-predicate relationships, aligning JSON-LD schema to visible claims, and providing evidence that answer engines can surface as cited facts. A page can rank on page one of Google and score near zero for AI visibility if its content is not structured for machine extraction.',
  },
  {
    question: 'How often should I re-audit?',
    answer:
      'After any significant content update, template redesign, schema change, or navigation restructure, re-auditing within 48 hours lets you confirm whether the changes improved extraction clarity. For competitive markets, monthly re-audits track drift versus competitors being cited in your category. The platform stores audit history so you can compare scores over time and measure whether implemented fixes actually moved the needle.',
  },
  {
    question: 'Is the audit score tied to my server technology or CMS?',
    answer:
      'No. The audit evaluates the rendered HTML that AI crawlers actually see, not the technology stack behind it. Scores reflect content structure, semantic markup, entity clarity, and evidence density, factors that apply equally to WordPress, Webflow, Next.js, custom builds, and static sites. The only technical factors scored are those visible to an HTTP client: headers, schema markup, canonical tags, robots directives, and rendering fidelity.',
  },
];

const validateUrl = (input: string): boolean => isLikelyPublicUrl(input);

type ProgressState = {
  requestId: string | null;
  step: string;
  percent: number;
  /** Raw worker stage name from the queue SSE, used for the live "now doing" label. */
  workerStage?: string;
  artifacts?: {
    title?: string;
    metaDescription?: string | null;
    canonical?: string | null;
    lang?: string | null;
    robots?: {
      fetched: boolean;
      present: boolean;
      userAgents: string[];
      disallow: string[];
      allow: string[];
      sitemapUrls: string[];
      aiBotsAllowed: string[];
    };
    sitemap?: {
      fetched: boolean;
      present: boolean;
      candidateCount: number;
      selectedCount: number;
      selectedPaths: string[];
    };
    llmsTxt?: {
      fetched: boolean;
      present: boolean;
      title?: string;
      description?: string;
      sectionCount: number;
      hasEntityInfo: boolean;
      hasCanonicalPages: boolean;
      hasQA: boolean;
      sections: string[];
    };
    structuredData?: {
      itemCount: number;
      schemaTypes: string[];
      hasOrganization: boolean;
      hasWebSite: boolean;
      hasWebPage: boolean;
      hasFAQPage: boolean;
    };
    evidence?: {
      count: number;
      contradictions: number;
      topItems: Array<{
        key: string;
        label: string;
        status: string;
        confidence: number;
      }>;
    };
    pageChecks?: Array<{
      path: string;
      status: string;
      score?: number;
      reason?: string;
    }>;
    security?: {
      ok: boolean;
      checks: Record<string, unknown>;
    };
    artifactEvents?: Array<{
      artifact: string;
      value: string;
      source: string;
      confidence: number;
      assessment: string;
    }>;
    retrievalState?: {
      discovery: number;
      extraction: number;
      trust: number;
      entity: number;
      citation: number;
      conflict: number;
      crawlerAccessibility: number;
      llmInterpretability: number;
      citationProbability: number;
    };
    summary?: string[];
    score?: number;
  };
};
type ProgressEventPayload = {
  step?: string;
  stage?: string;
  percent?: number;
  progress?: number;
  artifacts?: ProgressState['artifacts'];
};

type AsyncAnalyzeAckResponse = {
  success?: boolean;
  mode?: string;
  request_id?: string;
  session_id?: string;
  job_id?: string;
  status?: string;
  stream?: {
    session_timeline?: string;
    queue_progress?: string;
  };
};

function isAsyncAnalyzeAckResponse(value: unknown): value is AsyncAnalyzeAckResponse {
  if (!value || typeof value !== 'object') return false;
  const payload = value as Record<string, unknown>;
  const mode = String(payload.mode || '').toLowerCase();
  const status = String(payload.status || '').toLowerCase();
  return mode === 'async' && status === 'queued';
}
type TimelineEvent = { id: string; seq: number; timestamp: number; event: ScanEvent };
type TimelineResponse = {
  success: boolean;
  scanId: string;
  count: number;
  events: TimelineEvent[];
};

const TRANSIENT_ANALYZE_STATUSES = new Set([408, 429, 502, 503, 504, 522, 524]);
const NO_RETRY_ANALYZE_ERRORS = new Set(['audit_worker_unavailable']);

function findLatestTimelineStage(events: TimelineEvent[]): PipelineScanStage | null {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const entry = events[index];
    if (entry?.event?.type === 'PIPELINE_STAGE') return entry.event.stage;
  }
  return null;
}

function isTimelineEventLike(value: unknown): value is TimelineEvent {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<TimelineEvent> & { event?: { type?: unknown } };
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.seq === 'number' &&
    typeof candidate.timestamp === 'number' &&
    !!candidate.event &&
    typeof candidate.event.type === 'string'
  );
}
type ApiFetchOptions = Parameters<typeof apiFetch>[1];
type AnalyzeSubmitInput = { kind: 'url'; url: string } | { kind: 'upload'; files: File[] };
type AuditExpectation = { icon: React.ElementType; label: string; detail: string };
type ToolLauncher = { title: string; description: string; to: string; icon: React.ElementType };
type DemoBaselineSnapshot = {
  url: string;
  visibility_score: number;
  analyzed_at: string;
  category_grades?: Array<{ label: string; score: number }>;
};

const DEMO_BASELINE_STORAGE_KEY = 'aivis.demo.beforeBaseline.v1';

const AUDIT_EXPECTATIONS: AuditExpectation[] = [
  {
    icon: AuditEngineIcon,
    label: 'Visibility Score',
    detail:
      'A 0–100 composite across 10 weighted AEO families — Schema, Entity, Authority, Content, Technical, and more.',
  },
  {
    icon: AnswerDecompilerIcon,
    label: 'Blocker-level findings',
    detail:
      'Hard blockers cap your score and suppress AI citations. The audit surfaces exactly which ones apply and why.',
  },
  {
    icon: ScoreFixIcon,
    label: 'Prioritized fix roadmap',
    detail:
      'Each finding maps to a concrete AEO fix — content block, schema type, or technical change — ordered by score impact.',
  },
  {
    icon: AiVisibilityIcon,
    label: 'Pre-citation readiness',
    detail:
      'AEO (Answer Engine Optimization) readiness score calibrated against ChatGPT, Perplexity, Claude, and Google AI Overviews.',
  },
];

const QUICK_EXAMPLES = ['notion.so', 'openai.com', 'stripe.com', 'hubspot.com'];

const TOOL_LAUNCHERS: ToolLauncher[] = [
  {
    title: 'Audit Reports',
    description:
      'Full CITE LEDGER evidence chain, score history, and BRAG-stamped findings per run.',
    to: '/app/reports',
    icon: Workflow,
  },
  {
    title: 'Score Fix',
    description:
      'Prioritized AEO fix roadmap — each blocker mapped to the exact content, schema, or technical change needed.',
    to: '/app/score-fix',
    icon: Wand2,
  },
  {
    title: 'Reverse Engineer',
    description:
      'See how AI answer engines parse and reinterpret your page — surface meaning drift and extraction gaps.',
    to: '/app/reverse-engineer',
    icon: Info,
  },
  {
    title: 'Site Crawl',
    description:
      'AEO extractability scan across your full site — catch citation blockers that single-URL audits miss.',
    to: '/app/site-crawl',
    icon: Globe,
  },
  {
    title: 'AI Visibility Crawl',
    description:
      'Multi-page AEO readiness analysis with NIST AI RMF trust profiles, entity graph, and cross-page citation signals.',
    to: '/app/ai-site-crawl',
    icon: Globe,
  },
];

const PROGRESS_LABELS: Record<string, string> = {
  idle: 'Idle',
  starting: 'Starting your brand scan',
  initializing: 'Starting your brand scan',
  dns: 'Checking your website',
  crawl: 'Reading your page',
  extract: 'Understanding your brand message',
  schema: 'Checking brand clarity',
  technical: 'Checking trust signals',
  security: 'Checking risk signals',
  ai1: 'Comparing against live AI conversations',
  ai2: 'Double-checking competitor overlap',
  ai3: 'Locking evidence confidence',
  compile: 'Preparing your findings',
  finalize: 'Building your fix plan',
  complete: 'Complete',
  timeout: 'Timed out',
};

const PIPELINE_STEPS = [
  { key: 'dns', label: 'Checking website' },
  { key: 'crawl', label: 'Reading your page' },
  { key: 'extract', label: 'Understanding your message' },
  { key: 'schema', label: 'Checking brand clarity' },
  { key: 'technical', label: 'Checking brand integrity signals' },
  { key: 'security', label: 'Checking risk signals' },
  { key: 'ai1', label: 'Finding where AI sees you' },
  { key: 'ai2', label: 'Checking who appears instead' },
  { key: 'ai3', label: 'Verifying the evidence' },
  { key: 'compile', label: 'Preparing findings' },
  { key: 'finalize', label: 'Building fix plan' },
] as const;

const PIPELINE_KEYS = PIPELINE_STEPS.map((s) => s.key);

function toProgressLabel(step: string): string {
  return PROGRESS_LABELS[step] || step.replace(/_/g, ' ');
}

function getProgressTone(percent: number): 'neutral' | 'good' {
  return percent >= 100 ? 'good' : 'neutral';
}

function getProgressNarrative(percent: number): string {
  if (percent >= 75) return 'Finishing your exact gap and first fix.';
  if (percent >= 40) return 'Showing where your brand is missing in AI answers.';
  if (percent > 0) return 'Building your AI description and verification checks.';
  return 'Ready to run';
}

function getAhaPreviewSequence(
  percent: number,
  domainHint: string
): Array<{ key: string; text: string }> {
  const target = domainHint || 'your brand';
  const sequence = [
    { key: 'recognition', text: `AI currently understands ${target} as...` },
    { key: 'gap', text: 'You are missing from key AI conversations.' },
    { key: 'proof', text: 'You can verify this with one search query.' },
    { key: 'fix', text: 'You will get a copy-ready statement to fix this fast.' },
  ];

  const unlockedCount = percent >= 82 ? 4 : percent >= 58 ? 3 : percent >= 32 ? 2 : 1;
  return sequence.slice(0, unlockedCount);
}

function getStageMicrocopy(step: string): string[] {
  const normalized = (step || 'starting').toLowerCase();
  if (normalized.includes('dns'))
    return ['Resolving domain', 'Checking reachability', 'Starting the audit context'];
  if (normalized.includes('crawl') || normalized.includes('fetch'))
    return ['Fetching page content', 'Checking visible structure', 'Capturing raw page signals'];
  if (normalized.includes('extract'))
    return [
      'Extracting visible signals',
      'Reading headings and metadata',
      'Linking evidence to findings',
    ];
  if (normalized.includes('schema'))
    return ['Validating JSON-LD', 'Checking entity graph', 'Comparing markup to visible content'];
  if (normalized.includes('technical'))
    return [
      'Checking canonicals and HTTPS',
      'Reviewing crawl and answer-engine access',
      'Scoring security & trust signals',
    ];
  if (normalized.includes('security'))
    return [
      'Scanning threat indicators',
      'Reviewing exposure risk',
      'Adding security findings to the audit',
    ];
  if (normalized.includes('ai1'))
    return ['Running primary AI analysis', 'Scoring citation readiness', 'Ranking blocker impact'];
  if (normalized.includes('ai2'))
    return ['Running peer critique', 'Checking for missed blockers', 'Adjusting score confidence'];
  if (normalized.includes('ai3'))
    return ['Running validation gate', 'Confirming critical findings', 'Locking the final verdict'];
  if (normalized.includes('compile'))
    return ['Compiling score', 'Calculating category grades', 'Preparing issue priority order'];
  if (normalized.includes('recommend') || normalized.includes('report'))
    return ['Building report', 'Prioritizing fixes', 'Preparing evidence view'];
  if (normalized.includes('complete'))
    return ['Audit complete', 'Verdict ready', 'Open report below'];
  return ['Preparing audit', 'Checking structure', 'Collecting evidence'];
}

function mapTimelineStageToProgress(stage: PipelineScanStage): { step: string; percent: number } {
  switch (stage) {
    case 'ingesting':
      return { step: 'crawl', percent: 12 };
    case 'chunking':
      return { step: 'extract', percent: 26 };
    case 'chunked':
      return { step: 'extract', percent: 34 };
    case 'entity_resolving':
      return { step: 'schema', percent: 42 };
    case 'entity_resolved':
      return { step: 'schema', percent: 50 };
    case 'edge_building':
      return { step: 'technical', percent: 58 };
    case 'edge_generation':
      return { step: 'security', percent: 66 };
    case 'embedding':
      return { step: 'ai1', percent: 74 };
    case 'claim_writing':
      return { step: 'ai2', percent: 82 };
    case 'scoring':
      return { step: 'compile', percent: 90 };
    case 'ingestion_complete':
      return { step: 'finalize', percent: 96 };
    case 'complete':
      return { step: 'complete', percent: 100 };
    case 'ingestion_failed':
    case 'error':
      return { step: 'timeout', percent: 96 };
    default:
      return { step: 'starting', percent: 0 };
  }
}

function toValidAnalysisResultOrNull(payload: unknown): AnalysisResponse | null {
  return hasValidAnalysisResult(payload as AnalysisResponse) ? (payload as AnalysisResponse) : null;
}

function sanitizeResponseJson<T>(response: Response): Promise<T> {
  return response.text().then((text) => {
    if (!text) throw new Error('Empty response from server. Please try again.');
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new Error('Invalid response from server. Please try again.');
    }
  });
}

const AnalyzePage: React.FC = () => {
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  // When true, the full-screen live overlay is hidden so the user can keep using
  // the page while the audit runs in the background; a floating pill stays visible.
  const [auditMinimized, setAuditMinimized] = useState(false);
  // Which scan the live overlay describes: a URL audit or an uploaded file.
  const [progressSource, setProgressSource] = useState<{ mode: 'url' | 'upload'; label: string }>({
    mode: 'url',
    label: '',
  });
  const [progress, setProgress] = useState<ProgressState>({
    requestId: null,
    step: 'idle',
    percent: 0,
  });
  const [animatedProgressPercent, setAnimatedProgressPercent] = useState(0);
  // Ref tracking the SSE target percent so the smooth animation interval
  // always reads the latest value without being in its dependency array.
  const animTargetRef = useRef(0);
  const [error, setError] = useState<string | null>(null);
  const [scanLimitReached, setScanLimitReached] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [result, setResult] = useState<AnalysisResponse | null>(null);
  const [shareSlug, setShareSlug] = useState<string | undefined>();
  const [shareMessage, setShareMessage] = useState<string | undefined>();
  const [resultTabView, setResultTabView] = useState<'results' | 'replay'>(() => {
    try {
      const stored = window.localStorage.getItem('aivis.resultView.preference');
      if (stored === 'replay') return 'replay';
    } catch {
      /* no-op */
    }
    return 'results';
  });
  const [hasSeenResults, setHasSeenResults] = useState(false);
  const [resultView, setResultView] = useState<'summary' | 'technical'>('summary');
  const [lastAnalyzedUrl, setLastAnalyzedUrl] = useState<string | null>(null);
  const [demoBaseline, setDemoBaseline] = useState<DemoBaselineSnapshot | null>(null);
  const [browsingPromptVisible, setBrowsingPromptVisible] = useState(false);
  const [timelineEvents, setTimelineEvents] = useState<TimelineEvent[]>([]);
  const [activeTimelineScanId, setActiveTimelineScanId] = useState<string | null>(null);
  // Incremental counters — updated during event insertion, never derived from full array.
  const liveCitesRef = useRef(0);
  const liveIssuesRef = useRef(0);
  const liveScoreByLayerRef = useRef<Record<string, number>>({});
  const [liveCounts, setLiveCounts] = useState({ cites: 0, issues: 0 });
  const [liveScore, setLiveScore] = useState<number | null>(null);
  const [showReplay, setShowReplay] = useState(false);
  const browsingPromptRef = useRef<HTMLDivElement>(null);
  const [onboardingStep, setLocalOnboardingStep] = useState(() => getOnboardingStep());

  usePageMeta({
    title: 'Run an AI Visibility Audit',
    description:
      'See how AI sees any website. Run an evidence-backed audit for a 0-100 visibility score, ten family scores, and prioritized fixes for what AI misses.',
    path: '/analyze',
    structuredData: [
      buildWebPageSchema({
        path: '/analyze',
        name: 'AI Visibility Audit Tool | Workspace',
        description:
          'Run an evidence-backed AI visibility audit on any website. Score citation readiness, extraction clarity, entity signals, and trust markers across ChatGPT, Perplexity, Claude, and Google AI Overviews.',
      }),
      buildFaqSchema(ANALYZE_FAQ, { path: '/analyze' }),
    ],
  });

  const abortControllerRef = useRef<AbortController | null>(null);
  const progressSourceRef = useRef<EventSource | null>(null);
  const progressRetryTimeoutRef = useRef<number | null>(null);
  const progressRetryCountRef = useRef(0);
  const timelineSourceRef = useRef<EventSource | null>(null);
  const timelineStreamAliveRef = useRef(false);
  const timelinePollInFlightRef = useRef(false);
  const timelinePayloadQueueRef = useRef<string[]>([]);
  const timelineDrainScheduledRef = useRef(false);
  const latestTimelineSeqRef = useRef<number>(-1);
  const [didAutostart, setDidAutostart] = useState(false);
  const autostartFiredRef = useRef(false);
  const sseAliveRef = useRef(false);
  const pendingProgressRef = useRef<ProgressState | null>(null);
  const progressRafRef = useRef<number | null>(null);

  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { token, isAuthenticated, logout, user } = useAuthStore();
  const hasResult = hasValidAnalysisResult(result);

  const scannedUrl =
    (hasResult ? result.url?.trim() : '') ||
    progress?.artifacts?.canonical?.trim() ||
    url?.trim() ||
    searchParams.get('url')?.trim() ||
    '';

  const { isHydrated, isRestoring } = useAuthSessionRestore({ enabled: true, autoRun: true });

  // Keep the rendered percent strictly tied to backend progress values.
  // This avoids synthetic drift from client-side smoothing.
  useEffect(() => {
    const target = Math.max(0, Math.min(100, progress.percent));
    animTargetRef.current = target;
    setAnimatedProgressPercent(target);
  }, [progress.percent]);

  useEffect(() => {
    if (!isHydrated || isRestoring || loading) return;
    if (!isAuthenticated) {
      logout();
      navigate('/auth?mode=signin');
    }
  }, [isAuthenticated, isHydrated, isRestoring, loading, logout, navigate]);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem('aivis.lastAnalyzedUrl');
      if (stored) setLastAnalyzedUrl(stored);
    } catch {
      /* no-op */
    }
  }, []);

  useEffect(() => {
    void emitGrowthBrainEvent({
      eventType: 'page_land',
      source: 'analyze_page',
      tier: String(user?.tier || 'observer').toLowerCase(),
      dedupeSessionKey: 'page_land:analyze_page',
      metadata: {
        path: '/app/analyze',
      },
    });
  }, [user?.tier]);

  const shouldAutostart = useMemo(() => {
    const requestedUrl = searchParams.get('url') || '';
    return searchParams.get('autostart') === '1' || requestedUrl.trim().length > 0;
  }, [searchParams]);

  // A new autostart request (BIX "audit x.com" while this page is already
  // open) must run again; the one-shot guard otherwise ignored it.
  const lastAutostartKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const requestedUrl = searchParams.get('url');
    if (!requestedUrl) return;
    const key = searchParams.toString();
    if (lastAutostartKeyRef.current !== null && lastAutostartKeyRef.current !== key) {
      autostartFiredRef.current = false;
      setDidAutostart(false);
    }
    lastAutostartKeyRef.current = key;
    setUrl(requestedUrl);
  }, [searchParams]);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(DEMO_BASELINE_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as DemoBaselineSnapshot;
      if (!parsed || typeof parsed !== 'object') return;
      if (typeof parsed.url !== 'string') return;
      if (typeof parsed.visibility_score !== 'number') return;
      if (typeof parsed.analyzed_at !== 'string') return;
      setDemoBaseline(parsed);
    } catch {
      /* no-op */
    }
  }, []);

  useEffect(() => {
    // Clear any previous API error when the user changes the input.
    if (url.trim()) setError(null);
    if (!url.trim()) {
      setValidationError(null);
      return;
    }
    const timer = window.setTimeout(() => {
      if (!validateUrl(url)) {
        setValidationError('Enter a public website URL like example.com or https://example.com');
      } else {
        setValidationError(null);
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [url]);

  useEffect(() => {
    return () => {
      try {
        abortControllerRef.current?.abort();
      } catch {
        /* no-op */
      }
      try {
        progressSourceRef.current?.close();
      } catch {
        /* no-op */
      }
      try {
        timelineSourceRef.current?.close();
      } catch {
        /* no-op */
      }
    };
  }, []);

  useEffect(() => {
    const scanId = result?.timeline_scan_id || activeTimelineScanId;
    if (!loading || !scanId) {
      closeTimelineStream();
      return;
    }

    openTimelineStream(scanId);
    return () => {
      closeTimelineStream();
    };
  }, [loading, activeTimelineScanId, result?.timeline_scan_id]);

  useEffect(() => {
    const scanId = result?.timeline_scan_id || activeTimelineScanId;
    if (!scanId) return;
    if (!loading && !result) return;
    let cancelled = false;
    let timeoutId: number | null = null;
    const syncTimeline = async (): Promise<number> => {
      try {
        if (timelinePollInFlightRef.current) return 1800;
        timelinePollInFlightRef.current = true;
        // Skip poll entirely while SSE stream is alive — both updating simultaneously
        // causes event explosion and O(n²) re-render churn.
        if (timelineStreamAliveRef.current) return 3000;
        const response = await apiFetch(
          `${API_URL}/api/analyze/timeline/${encodeURIComponent(scanId)}?limit=50`
        );
        if (!response.ok) {
          if (response.status === 429) return document.hidden ? 10000 : 6000;
          if (response.status === 401 || response.status === 403) return 12000;
          return document.hidden ? 5000 : 3000;
        }
        const payload = await sanitizeResponseJson<TimelineResponse>(response);
        if (cancelled || !Array.isArray(payload.events)) return 1800;
        applyTimelineEvents(payload.events, payload.scanId || scanId);
        return document.hidden ? 4000 : 1800;
      } catch {
        return document.hidden ? 5000 : 3000;
      } finally {
        timelinePollInFlightRef.current = false;
      }
    };
    const schedulePoll = (delayMs: number) => {
      if (cancelled) return;
      timeoutId = window.setTimeout(async () => {
        const nextDelay = await syncTimeline();
        schedulePoll(nextDelay);
      }, delayMs);
    };

    void syncTimeline();
    if (!loading)
      return () => {
        cancelled = true;
        if (timeoutId !== null) window.clearTimeout(timeoutId);
      };
    schedulePoll(1800);
    return () => {
      cancelled = true;
      if (timeoutId !== null) window.clearTimeout(timeoutId);
    };
  }, [loading, activeTimelineScanId, result]);

  useEffect(() => {
    if (!loading) return;
    if (timelineEvents.length > 0) return;
    // Intentionally no client-side fallback progression.
    // Progress must only move from backend SSE/timeline/status signals.
  }, [loading, timelineEvents.length]);

  useEffect(() => {
    if (!loading) {
      setBrowsingPromptVisible(false);
      return;
    }
    const showTimer = window.setTimeout(() => setBrowsingPromptVisible(true), 2000);
    const hideTimer = window.setTimeout(() => setBrowsingPromptVisible(false), 10000);
    return () => {
      window.clearTimeout(showTimer);
      window.clearTimeout(hideTimer);
    };
  }, [loading]);

  useEffect(() => {
    if (!browsingPromptVisible) return;
    function handleClick(e: MouseEvent) {
      if (browsingPromptRef.current && !browsingPromptRef.current.contains(e.target as Node))
        setBrowsingPromptVisible(false);
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [browsingPromptVisible]);

  function closeProgressStream() {
    if (progressRetryTimeoutRef.current !== null) {
      window.clearTimeout(progressRetryTimeoutRef.current);
      progressRetryTimeoutRef.current = null;
    }
    progressRetryCountRef.current = 0;
    sseAliveRef.current = false;
    try {
      progressSourceRef.current?.close();
    } catch {
      /* no-op */
    }
    progressSourceRef.current = null;
  }

  function scheduleProgressStreamRetry(requestId: string) {
    if (progressRetryCountRef.current >= PROGRESS_SSE_RETRY_LIMIT) {
      return;
    }

    if (progressRetryTimeoutRef.current !== null) {
      window.clearTimeout(progressRetryTimeoutRef.current);
    }

    progressRetryCountRef.current += 1;
    const retryDelayMs = Math.min(2400, PROGRESS_SSE_RETRY_BASE_MS * progressRetryCountRef.current);

    progressRetryTimeoutRef.current = window.setTimeout(() => {
      progressRetryTimeoutRef.current = null;
      openProgressStream(requestId, true);
    }, retryDelayMs);
  }

  function closeTimelineStream() {
    timelineStreamAliveRef.current = false;
    try {
      timelineSourceRef.current?.close();
    } catch {
      /* no-op */
    }
    timelineSourceRef.current = null;
    timelinePayloadQueueRef.current = [];
    timelineDrainScheduledRef.current = false;
  }

  function drainTimelinePayloadQueue() {
    timelineDrainScheduledRef.current = false;
    const queue = timelinePayloadQueueRef.current;
    const start = performance.now();

    while (queue.length > 0) {
      const raw = queue.shift();
      if (!raw) continue;
      try {
        const payload = JSON.parse(raw) as TimelineResponse;
        timelineStreamAliveRef.current = true;
        applyTimelineEvents(payload.events ?? [], payload.scanId);
      } catch {
        /* ignore malformed frames */
      }

      if (performance.now() - start > 8) break;
    }

    if (queue.length > 0 && !timelineDrainScheduledRef.current) {
      timelineDrainScheduledRef.current = true;
      window.requestAnimationFrame(drainTimelinePayloadQueue);
    }
  }

  function applyTimelineEvents(events: TimelineEvent[], scanId?: string | null) {
    if (!Array.isArray(events) || events.length === 0) return;

    const validEvents = events.filter((event): event is TimelineEvent =>
      isTimelineEventLike(event)
    );
    if (validEvents.length === 0) return;

    setTimelineEvents((prev) => {
      const merged = [...prev];
      const seenIds = new Set(prev.map((event) => event.id));
      const seenSeqs = new Set(prev.map((event) => event.seq));
      let changed = false;
      let requiresSort = false;
      let lastSeq = merged[merged.length - 1]?.seq ?? -1;

      let countsChanged = false;
      for (const event of validEvents) {
        if (seenIds.has(event.id) || seenSeqs.has(event.seq)) continue;
        seenIds.add(event.id);
        seenSeqs.add(event.seq);
        if (event.seq < lastSeq) requiresSort = true;
        lastSeq = Math.max(lastSeq, event.seq);
        merged.push(event);
        changed = true;
        // Maintain incremental counters so useMemo full-array scans aren't needed.
        const t = event?.event?.type;
        if (t === 'cite:add') {
          liveCitesRef.current += 1;
          countsChanged = true;
        } else if (t === 'issue:add') {
          liveIssuesRef.current += 1;
          countsChanged = true;
        } else if (t === 'score:update') {
          const e = event.event as { layer?: string; value?: number };
          if (typeof e.value === 'number' && e.layer) {
            liveScoreByLayerRef.current[e.layer] = e.value;
            countsChanged = true;
          }
        }
      }
      if (countsChanged) {
        setLiveCounts({ cites: liveCitesRef.current, issues: liveIssuesRef.current });
        const vals = Object.values(liveScoreByLayerRef.current);
        setLiveScore(
          vals.length > 0 ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null
        );
      }

      if (!changed) return prev;

      if (requiresSort) {
        merged.sort((left, right) => left.seq - right.seq);
      }
      const MAX_TIMELINE_EVENTS = 300;
      if (merged.length > MAX_TIMELINE_EVENTS) {
        merged.splice(0, merged.length - MAX_TIMELINE_EVENTS);
      }
      const latestSeq = merged[merged.length - 1]?.seq ?? -1;
      if (latestSeq > latestTimelineSeqRef.current) latestTimelineSeqRef.current = latestSeq;
      return merged;
    });

    const latestStageEvent = [...validEvents]
      .reverse()
      .find((event) => event.event.type === 'PIPELINE_STAGE');

    if (loading && latestStageEvent?.event.type === 'PIPELINE_STAGE') {
      const mapped = mapTimelineStageToProgress(latestStageEvent.event.stage);
      const rawStageProgress = Number((latestStageEvent.event as { progress?: unknown }).progress);
      const percentFromEvent = Number.isFinite(rawStageProgress)
        ? Math.max(
            0,
            Math.min(
              100,
              Math.round(rawStageProgress <= 1 ? rawStageProgress * 100 : rawStageProgress)
            )
          )
        : null;
      sseAliveRef.current = true;
      setProgress((prev) => ({
        requestId: prev.requestId || scanId || null,
        step: chooseMonotonicStep(prev.step, mapped.step),
        percent:
          typeof percentFromEvent === 'number'
            ? Math.max(prev.percent, percentFromEvent)
            : prev.percent,
      }));
    }
  }

  function openTimelineStream(scanId: string) {
    if (typeof window === 'undefined' || typeof EventSource === 'undefined') return;

    closeTimelineStream();
    let timelineUrl: URL;
    try {
      timelineUrl = new URL(
        `${API_URL}/api/analyze/timeline/${encodeURIComponent(scanId)}/stream`,
        window.location.origin
      );
    } catch (urlErr) {
      console.warn(
        '[openTimelineStream] Could not construct SSE URL, skipping timeline stream:',
        urlErr
      );
      return;
    }
    timelineUrl.searchParams.set('limit', '50');
    timelineUrl.searchParams.set('fromSeq', String(Math.max(-1, latestTimelineSeqRef.current)));
    const es = new EventSource(timelineUrl.toString(), { withCredentials: true });
    timelineSourceRef.current = es;

    es.addEventListener('connected', () => {
      timelineStreamAliveRef.current = true;
    });

    es.addEventListener('timeline', (evt) => {
      timelinePayloadQueueRef.current.push((evt as MessageEvent).data);
      if (!timelineDrainScheduledRef.current) {
        timelineDrainScheduledRef.current = true;
        window.requestAnimationFrame(drainTimelinePayloadQueue);
      }
    });

    es.addEventListener('complete', () => {
      closeTimelineStream();
    });

    es.onerror = () => {
      closeTimelineStream();
    };
  }

  function openProgressStream(requestId: string, isRetry = false) {
    if (progressRetryTimeoutRef.current !== null) {
      window.clearTimeout(progressRetryTimeoutRef.current);
      progressRetryTimeoutRef.current = null;
    }
    if (!isRetry) {
      progressRetryCountRef.current = 0;
      sseAliveRef.current = false;
    }
    try {
      progressSourceRef.current?.close();
    } catch {
      /* no-op */
    }
    let sseUrl: URL;
    try {
      sseUrl = new URL(
        `${API_URL}/api/audit/progress/${encodeURIComponent(requestId)}`,
        window.location.origin
      );
    } catch (urlErr) {
      // API_URL is malformed (e.g. env var with embedded newline). Progress stream
      // is non-critical, skip it silently rather than surfacing a confusing error.
      console.warn(
        '[openProgressStream] Could not construct SSE URL, skipping progress stream:',
        urlErr
      );
      return;
    }
    const es = new EventSource(sseUrl.toString(), { withCredentials: true });
    progressSourceRef.current = es;
    es.onopen = () => {
      progressRetryCountRef.current = 0;
    };
    es.onmessage = (evt) => {
      try {
        const data = JSON.parse(evt.data) as ProgressEventPayload;
        const nextStep = data.step || data.stage;
        const nextPercent = typeof data.percent === 'number' ? data.percent : data.progress;
        if (typeof nextPercent === 'number' && typeof nextStep === 'string') {
          sseAliveRef.current = true;
          progressRetryCountRef.current = 0;
          // Queue progress update to batch multiple events into one render
          pendingProgressRef.current = {
            requestId,
            step: normalizeAuditStage(nextStep) || nextStep,
            workerStage: nextStep,
            percent: Math.max(0, Math.min(100, Math.round(nextPercent))),
            artifacts: data.artifacts,
          };
          if (progressRafRef.current === null) {
            progressRafRef.current = requestAnimationFrame(() => {
              progressRafRef.current = null;
              if (pendingProgressRef.current) {
                setProgress(pendingProgressRef.current);
                pendingProgressRef.current = null;
              }
            });
          }
        }
      } catch {
        /* ignore */
      }
    };
    es.onerror = () => {
      try {
        es.close();
      } catch {
        /* no-op */
      }
      if (progressSourceRef.current === es) {
        progressSourceRef.current = null;
      }
      scheduleProgressStreamRetry(requestId);
    };
  }

  async function waitForAsyncAnalyzeCompletion(
    ack: AsyncAnalyzeAckResponse,
    fallbackUrl: string,
    abortSignal: AbortSignal
  ): Promise<AnalysisResponse> {
    const queueProgressPath = String(ack.stream?.queue_progress || '').trim();
    if (!queueProgressPath) {
      throw new Error('Analysis was queued, but no queue progress stream was provided.');
    }

    // Queue progress is served by the API service, not the frontend host.
    // Using window.location.origin makes production open https://aivis.biz/api/queue/...
    // instead of https://api.aivis.biz/api/queue/..., so async audits can complete while
    // the UI never receives the terminal result payload.
    const queueProgressUrl = new URL(queueProgressPath, API_URL);
    const queueStatusPath = queueProgressPath.replace('/progress/', '/status/');
    const queueStatusUrl = new URL(queueStatusPath, API_URL);

    const normalizeAsyncResult = (resultPayload: Record<string, unknown>): AnalysisResponse => {
      const rawAnalysis =
        resultPayload && typeof resultPayload.analysis_result === 'object'
          ? (resultPayload.analysis_result as Record<string, unknown>)
          : resultPayload;

      if (!rawAnalysis || typeof rawAnalysis !== 'object') {
        throw new Error('Analysis completed, but no result payload was returned.');
      }

      // audit_id is set at the TOP level of the queue completion payload
      // (worker: completeAuditJob({ audit_id, analysis_result })), not inside
      // analysis_result. Without lifting it here, result.audit_id is undefined
      // and Share/Evidence Graph think the report "isn't saved yet".
      const resolvedAuditId =
        (typeof rawAnalysis.audit_id === 'string' && rawAnalysis.audit_id.trim()) ||
        (typeof resultPayload.audit_id === 'string' && (resultPayload.audit_id as string).trim()) ||
        ack.session_id ||
        undefined;

      return {
        ...(rawAnalysis as unknown as AnalysisResponse),
        url:
          typeof rawAnalysis.url === 'string' && rawAnalysis.url.trim().length > 0
            ? rawAnalysis.url
            : fallbackUrl,
        audit_id: resolvedAuditId,
        timeline_scan_id:
          typeof rawAnalysis.timeline_scan_id === 'string' &&
          rawAnalysis.timeline_scan_id.trim().length > 0
            ? rawAnalysis.timeline_scan_id
            : ack.session_id || undefined,
        request_id:
          typeof rawAnalysis.request_id === 'string' && rawAnalysis.request_id.trim().length > 0
            ? rawAnalysis.request_id
            : ack.request_id || undefined,
      };
    };

    const pollQueuedAnalyzeResult = async (): Promise<AnalysisResponse> => {
      const startedAt = Date.now();
      const maxWaitMs = 8 * 60 * 1000;
      let lastState = 'queued';

      while (!abortSignal.aborted && Date.now() - startedAt < maxWaitMs) {
        const response = await apiFetch(queueStatusUrl.toString(), {
          method: 'GET',
          headers: { Accept: 'application/json' },
          timeoutMs: 20_000,
          signal: abortSignal,
        });
        const payload = await sanitizeResponseJson<{
          state?: string;
          progress?: number;
          percent?: number;
          stage?: string;
          step?: string;
          failedReason?: string | null;
          error?: string | null;
          artifacts?: ProgressState['artifacts'];
          result?: Record<string, unknown> | null;
        }>(response);

        lastState = String(payload.state || lastState);
        const nextPercent =
          typeof payload.percent === 'number' ? payload.percent : payload.progress;
        if (typeof nextPercent === 'number') {
          setProgress((prev) => ({
            requestId: ack.session_id || prev.requestId,
            step: normalizeAuditStage(payload.step || payload.stage) || prev.step || 'processing',
            workerStage: payload.step || payload.stage || prev.workerStage,
            percent: Math.max(prev.percent || 0, Math.min(99, Math.round(nextPercent))),
            artifacts: payload.artifacts || prev.artifacts,
          }));
        }

        if (payload.state === 'failed') {
          throw new Error(
            payload.failedReason || payload.error || 'Analysis failed in background queue.'
          );
        }

        if (payload.state === 'completed') {
          return normalizeAsyncResult(payload.result || {});
        }

        await new Promise<void>((resolve, reject) => {
          const timer = window.setTimeout(resolve, 2000);
          const onAbort = () => {
            window.clearTimeout(timer);
            reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
          };
          abortSignal.addEventListener('abort', onAbort, { once: true });
        });
      }

      throw new Error(
        `Queued analysis did not complete before the client timeout. Last state: ${lastState}.`
      );
    };

    return await new Promise<AnalysisResponse>((resolve, reject) => {
      let settled = false;
      let source: EventSource | null = null;

      const cleanup = () => {
        try {
          source?.close();
        } catch {
          /* no-op */
        }
        source = null;
        abortSignal.removeEventListener('abort', handleAbort);
      };

      const finishResolve = (value: AnalysisResponse) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      };

      const finishReject = (error: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      };

      const handleAbort = () => {
        finishReject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
      };

      if (abortSignal.aborted) {
        handleAbort();
        return;
      }
      abortSignal.addEventListener('abort', handleAbort, { once: true });

      source = new EventSource(queueProgressUrl.toString(), { withCredentials: true });

      source.onmessage = (evt) => {
        if (settled) return;
        try {
          const payload = JSON.parse(evt.data || '{}') as {
            state?: string;
            progress?: number;
            stage?: string;
            step?: string;
            failedReason?: string;
            hints?: string[];
            artifacts?: ProgressState['artifacts'];
            result?: Record<string, unknown>;
          };

          if (typeof payload.progress === 'number') {
            const progressValue = payload.progress;
            setProgress((prev) => ({
              requestId: ack.session_id || prev.requestId,
              step: normalizeAuditStage(payload.step || payload.stage) || prev.step || 'processing',
              workerStage: payload.step || payload.stage || prev.workerStage,
              percent: Math.max(prev.percent || 0, Math.min(99, Math.round(progressValue))),
              artifacts: payload.artifacts || prev.artifacts,
            }));
          }

          if (payload.state === 'failed') {
            finishReject(new Error(payload.failedReason || 'Analysis failed in background queue.'));
            return;
          }

          if (payload.state !== 'completed') return;

          finishResolve(normalizeAsyncResult(payload.result || {}));
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          finishReject(new Error(`Failed to parse async analyze progress payload: ${message}`));
        }
      };

      source.onerror = () => {
        if (settled) return;
        // SSE can be dropped by proxies, Cloudflare, Railway, browser sleep, or auth refresh.
        // Do not fail the audit just because the live stream disconnected. Poll the API
        // until the queued job reaches completed/failed and then hydrate the result panel.
        try {
          source?.close();
        } catch {
          /* no-op */
        }
        source = null;
        void pollQueuedAnalyzeResult().then(finishResolve).catch(finishReject);
      };
    });
  }

  async function fetchWithRetry(
    requestUrl: string,
    options: ApiFetchOptions,
    retries = 2
  ): Promise<Response> {
    const computeDelayMs = (attempt: number, retryAfterSeconds?: number): number => {
      if (Number.isFinite(retryAfterSeconds) && (retryAfterSeconds || 0) > 0) {
        return Math.min(15_000, Math.max(500, Math.round((retryAfterSeconds as number) * 1000)));
      }
      return Math.min(15_000, 800 * Math.pow(2, attempt));
    };

    const waitForDelay = async (delayMs: number) => {
      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(resolve, delayMs);
        const signal = (options as any)?.signal as AbortSignal | undefined;
        if (signal) {
          const onAbort = () => {
            window.clearTimeout(timer);
            reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
          };
          if (signal.aborted) return onAbort();
          signal.addEventListener('abort', onAbort, { once: true });
        }
      });
    };

    for (let i = 0; i <= retries; i += 1) {
      try {
        const response = await apiFetch(requestUrl, options);
        if (response.status === 503 && i < retries) {
          const errorBody = await sanitizeResponseJson<any>(response.clone()).catch(() => ({}));
          const workerUnavailableCode =
            typeof errorBody?.error === 'string' ? errorBody.error.trim() : '';
          if (NO_RETRY_ANALYZE_ERRORS.has(workerUnavailableCode)) {
            return response;
          }
        }
        if (TRANSIENT_ANALYZE_STATUSES.has(response.status) && i < retries) {
          const retryAfterHeader = Number(response.headers.get('Retry-After') || '0');
          await waitForDelay(computeDelayMs(i, retryAfterHeader));
          continue;
        }
        return response;
      } catch (err: any) {
        if (err?.name === 'AbortError') throw err;
        const retriableNetworkError = err?.code === 'API_UNREACHABLE';
        if (!retriableNetworkError && i === retries) throw err;
        if (i === retries) throw err;
        await waitForDelay(computeDelayMs(i));
      }
    }
    throw new Error('Max retries exceeded');
  }

  async function fileToBase64(file: File): Promise<string> {
    const buffer = await file.arrayBuffer();
    let binary = '';
    const bytes = new Uint8Array(buffer);
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const chunk = bytes.subarray(i, i + chunkSize);
      binary += String.fromCharCode(...chunk);
    }
    return window.btoa(binary);
  }

  async function handleUploadAnalyze(files: File[]) {
    if (!files.length) {
      setError('Please select one or more files to analyze.');
      return;
    }
    if (abortControllerRef.current) abortControllerRef.current.abort();
    abortControllerRef.current = new AbortController();
    const abortSignal = abortControllerRef.current.signal;
    const HARD_TIMEOUT_MS = 300_000;
    const timeoutId = window.setTimeout(() => {
      abortControllerRef.current?.abort();
    }, HARD_TIMEOUT_MS);
    try {
      void emitGrowthBrainEvent({
        eventType: 'audit_start',
        source: 'analyze_upload',
        tier: String(user?.tier || 'observer').toLowerCase(),
        value: files.length,
        metadata: { fileCount: files.length },
      });
      setProgressSource({
        mode: 'upload',
        label: files.length === 1 ? files[0].name : `${files.length} files`,
      });
      setLoading(true);
      setShowReplay(true);
      setError(null);
      setScanLimitReached(false);
      setResult(null);
      setShareSlug(undefined);
      setShareMessage(undefined);
      setTimelineEvents([]);
      setActiveTimelineScanId(null);
      latestTimelineSeqRef.current = -1;
      liveCitesRef.current = 0;
      liveIssuesRef.current = 0;
      liveScoreByLayerRef.current = {};
      setLiveCounts({ cites: 0, issues: 0 });
      setLiveScore(null);
      setResultView('summary');
      sseAliveRef.current = false;
      const requestId = createRequestId();
      setProgress({ requestId, step: 'starting', percent: 0 });
      openProgressStream(requestId);
      const encodedFiles = await Promise.all(
        files.map(async (file) => ({
          fileName: file.name,
          mimeType: file.type || 'text/plain',
          encoding: 'base64' as const,
          content: await fileToBase64(file),
        }))
      );
      const response = await apiFetch(`${API_URL}/api/analyze/upload`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ files: encodedFiles, requestId }),
        timeoutMs: HARD_TIMEOUT_MS,
        signal: abortSignal,
      });
      if (response.status === 401) {
        closeProgressStream();
        logout();
        navigate('/auth?mode=signin');
        return;
      }
      if (!response.ok) {
        closeProgressStream();
        const errorData: any = await sanitizeResponseJson<any>(response).catch(() => ({}));
        throw new Error(errorData?.error || `Upload analysis failed (${response.status}).`);
      }
      const data: AnalysisResponse = await sanitizeResponseJson<AnalysisResponse>(response);
      if (!data || typeof data !== 'object') {
        closeProgressStream();
        throw new Error('Invalid response from server. Please try again.');
      }
      if (typeof data.timeline_scan_id === 'string' && data.timeline_scan_id.trim().length > 0) {
        setActiveTimelineScanId(data.timeline_scan_id.trim());
      }
      const resultUrl =
        data.url?.trim() || data.analysis_integrity?.normalized_target_url?.trim() || '';
      const hydratedData: AnalysisResponse = {
        ...data,
        url: resultUrl,
      };
      const validResult = toValidAnalysisResultOrNull(hydratedData);
      if (!validResult) {
        closeProgressStream();
        throw new Error('Analysis completed, but response did not include a valid audited URL.');
      }
      setResult(validResult);
      setShowReplay(false);
      setResultTabView('results');
      setHasSeenResults(true);
      try {
        window.localStorage.setItem('aivis.resultView.preference', 'results');
      } catch {
        /**/
      }
      setProgress((p) => ({ ...p, step: 'complete', percent: 100 }));
      setLastAnalyzedUrl(data.url || 'upload://batch');
      void emitGrowthBrainEvent({
        eventType: 'audit_complete',
        source: 'analyze_upload',
        tier: String(user?.tier || 'observer').toLowerCase(),
        scanId: data.timeline_scan_id || undefined,
        value: Number(data.visibility_score || 0),
        metadata: {
          url: data.url || 'upload://batch',
          visibilityScore: Number(data.visibility_score || 0),
        },
      });
      closeProgressStream();
    } catch (err: any) {
      closeProgressStream();
      if (err?.name === 'AbortError') {
        setError('Upload analysis timed out. Try fewer files or smaller documents.');
        setProgress((p) => ({ ...p, step: 'timeout', percent: Math.min(99, p.percent || 0) }));
        return;
      }
      setError(err?.message || 'Upload analysis failed. Please try again.');
    } finally {
      window.clearTimeout(timeoutId);
      setLoading(false);
    }
  }

  function handleSubmit(input: AnalyzeSubmitInput) {
    if (input.kind === 'upload') {
      void handleUploadAnalyze(input.files);
      return;
    }
    void handleAnalyze(input.url);
  }

  async function handleAnalyze(overrideUrl?: string) {
    if (loading) return;
    const trimmedUrl = (overrideUrl ?? url).trim();
    if (!trimmedUrl) {
      setError('Please enter a valid URL to analyze');
      return;
    }
    if (!validateUrl(trimmedUrl)) {
      setError(
        'Enter a public website URL like example.com or https://example.com. Private, local, and non-web URLs cannot be scanned.'
      );
      return;
    }
    setValidationError(null);
    const normalizedUrl = normalizeUrl(trimmedUrl);
    if (abortControllerRef.current) abortControllerRef.current.abort();
    abortControllerRef.current = new AbortController();
    const abortSignal = abortControllerRef.current.signal;
    const HARD_TIMEOUT_MS = 300_000;
    const timeoutId = window.setTimeout(() => {
      abortControllerRef.current?.abort();
    }, HARD_TIMEOUT_MS);
    try {
      void emitGrowthBrainEvent({
        eventType: 'audit_start',
        source: 'analyze_url',
        tier: String(user?.tier || 'observer').toLowerCase(),
        metadata: { url: normalizedUrl },
      });
      setProgressSource({ mode: 'url', label: '' });
      setLoading(true);
      setAuditMinimized(false);
      setShowReplay(true);
      setError(null);
      setScanLimitReached(false);
      setResult(null);
      setShareSlug(undefined);
      setShareMessage(undefined);
      setTimelineEvents([]);
      latestTimelineSeqRef.current = -1;
      liveCitesRef.current = 0;
      liveIssuesRef.current = 0;
      liveScoreByLayerRef.current = {};
      setLiveCounts({ cites: 0, issues: 0 });
      setLiveScore(null);
      setResultView('summary');
      sseAliveRef.current = false;
      const requestId = createRequestId();
      setProgress({ requestId, step: 'starting', percent: 0 });
      openProgressStream(requestId);
      const endpoint = `${API_URL}/api/analyze`;
      if (import.meta.env.DEV) {
        console.info('[AnalyzePage] submitting analyze request', {
          endpoint,
          url: normalizedUrl,
          requestId,
        });
      }
      const response = await fetchWithRetry(
        endpoint,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ url: normalizedUrl, forceRefresh: false, requestId }),
          timeoutMs: HARD_TIMEOUT_MS,
          signal: abortSignal,
        },
        3
      );
      if (response.status === 401) {
        closeProgressStream();
        logout();
        navigate('/auth?mode=signin');
        return;
      }
      if (!response.ok) {
        closeProgressStream();
        const errorData: any = await sanitizeResponseJson<any>(response).catch(() => ({}));
        if (response.status === 409 && errorData?.code === 'ANALYSIS_IN_PROGRESS') {
          const retryAfterMs = Number(errorData?.retry_after_ms || 0);
          const retryAfterSeconds =
            retryAfterMs > 0 ? Math.max(1, Math.ceil(retryAfterMs / 1000)) : null;
          const activeRequestId =
            typeof errorData?.active_request_id === 'string' &&
            errorData.active_request_id.trim().length > 0
              ? errorData.active_request_id.trim()
              : null;

          let conflictMessage =
            'That URL is already being analyzed in another active run. Please wait for it to finish and retry.';
          if (activeRequestId) {
            conflictMessage += ` Active scan ID: ${activeRequestId}.`;
          }
          if (retryAfterSeconds) {
            conflictMessage += ` Try again in about ${retryAfterSeconds}s.`;
          }

          throw new Error(conflictMessage);
        }
        if (errorData?.code === 'INVALID_URL')
          throw new Error(errorData.error || 'Invalid URL format');
        if (errorData?.code === 'SCRAPE_FAILED')
          throw new Error(
            errorData.error || 'Unable to access website. Check the URL and try again.'
          );
        if (errorData?.code === 'SERVER_CONFIG_ERROR')
          throw new Error('Server configuration issue. Please try again shortly.');
        if (errorData?.code === 'TIMEOUT_ERROR')
          throw new Error('Website took too long to respond. Please try again.');
        if (errorData?.code === 'NETWORK_ERROR')
          throw new Error('Could not reach the website. Please verify the URL is correct.');
        if (errorData?.code === 'USAGE_LIMIT_REACHED') {
          setScanLimitReached(true);
          setLoading(false);
          return;
        }
        if (response.status === 429)
          throw new Error(
            errorData?.error || 'Rate limit exceeded. Please wait a moment and try again.'
          );
        if (response.status === 408)
          throw new Error(
            errorData?.error ||
              'Analysis timed out before completion. Please retry; a second pass is often faster.'
          );
        if (response.status === 500) {
          const requestTraceId =
            typeof errorData?.request_id === 'string' && errorData.request_id.trim().length > 0
              ? errorData.request_id.trim()
              : requestId;
          const backendCode =
            typeof errorData?.code === 'string' && errorData.code.trim().length > 0
              ? errorData.code.trim()
              : null;
          const backendMessage =
            typeof errorData?.error === 'string' && errorData.error.trim().length > 0
              ? errorData.error.trim()
              : null;
          const guidance =
            backendCode === 'WORKSPACE_CONTEXT_ERROR'
              ? 'Workspace context could not be resolved for this request. Please refresh and retry.'
              : backendCode === 'USAGE_GATE_FAILED'
                ? 'Usage metering check failed. Please retry in a moment.'
                : 'Server error occurred. Please try again in a moment.';
          const detail = backendMessage && backendMessage !== guidance ? ` ${backendMessage}` : '';
          const codeSuffix = backendCode ? ` (${backendCode})` : '';
          throw new Error(`${guidance}${detail}${codeSuffix} Trace ID: ${requestTraceId}.`);
        }
        if (response.status === 503) {
          if (errorData?.error === 'audit_worker_unavailable') {
            throw new Error(
              'Audit processing is temporarily unavailable. The app is online, but no audit worker is currently processing scan jobs. Please try again shortly.'
            );
          }
          const requestTraceId =
            typeof errorData?.request_id === 'string' && errorData.request_id.trim().length > 0
              ? errorData.request_id.trim()
              : requestId;
          const unavailableCode =
            typeof errorData?.code === 'string' && errorData.code.trim().length > 0
              ? errorData.code.trim()
              : null;
          const retryHint =
            unavailableCode === 'AI_PROVIDER_UNAVAILABLE' ||
            unavailableCode === 'METERING_UNAVAILABLE'
              ? ' The platform service is temporarily degraded. Please retry in 1–2 minutes.'
              : ' Please try again shortly.';
          const baseMessage =
            errorData?.error ||
            (unavailableCode
              ? `Service temporarily unavailable (${unavailableCode}).`
              : 'Service temporarily unavailable.');
          throw new Error(`${baseMessage}${retryHint} Trace ID: ${requestTraceId}.`);
        }
        if (response.status === 502 || response.status === 405)
          throw new Error(
            errorData?.error ||
              (errorData?.code
                ? `Service temporarily unavailable (${errorData.code}). Please try again shortly.`
                : 'API server is currently unavailable. Please try again in a moment.')
          );
        throw new Error(
          errorData?.error || `Analysis failed with status ${response.status}. Please try again.`
        );
      }
      const parsedPayload: unknown = await sanitizeResponseJson<unknown>(response);
      if (!parsedPayload || typeof parsedPayload !== 'object') {
        closeProgressStream();
        throw new Error('Invalid response from server. Please try again.');
      }
      let data: AnalysisResponse;
      if (isAsyncAnalyzeAckResponse(parsedPayload)) {
        setProgress((prev) => ({
          requestId: parsedPayload.session_id || prev.requestId,
          step: chooseMonotonicStep(prev.step, 'starting'),
          percent: prev.percent,
        }));
        if (
          typeof parsedPayload.session_id === 'string' &&
          parsedPayload.session_id.trim().length > 0
        ) {
          setActiveTimelineScanId(parsedPayload.session_id.trim());
        }
        data = await waitForAsyncAnalyzeCompletion(parsedPayload, normalizedUrl, abortSignal);
      } else {
        // Extract share info before casting to AnalysisResponse
        const slug = (parsedPayload as any)?.slug;
        const message = (parsedPayload as any)?.share_message;
        if (slug) setShareSlug(slug);
        if (message) setShareMessage(message);
        data = parsedPayload as AnalysisResponse;
      }
      if (typeof data.timeline_scan_id === 'string' && data.timeline_scan_id.trim().length > 0) {
        setActiveTimelineScanId(data.timeline_scan_id.trim());
      }
      const resultUrl =
        data.url?.trim() || data.analysis_integrity?.normalized_target_url?.trim() || normalizedUrl;
      data = {
        ...data,
        url: resultUrl,
      };
      const validResult = toValidAnalysisResultOrNull(data);
      if (!resultUrl || !validateUrl(resultUrl) || !validResult) {
        closeProgressStream();
        throw new Error('Analysis completed, but response did not include a valid audited URL.');
      }
      setResult(validResult);
      setShowReplay(false);
      setResultTabView('results');
      setHasSeenResults(true);
      try {
        window.localStorage.setItem('aivis.resultView.preference', 'results');
      } catch {
        /**/
      }
      setProgress((p) => ({ ...p, step: 'complete', percent: 100 }));
      setLastAnalyzedUrl(data.url || normalizedUrl);

      // Auto-generate the slug-based share URL so the share button copies a
      // human-readable link (citation-readiness-audit-for-example-com) instead
      // of the raw UUID fallback. Fire-and-forget; failure is non-critical.
      if (isAuthenticated && data.audit_id && data.url) {
        void (async () => {
          try {
            const slRes = await apiFetch(`${API_URL}/api/audits/share-link`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ auditId: data.audit_id, url: data.url }),
            });
            if (slRes.ok) {
              const slPayload = (await slRes.json()) as { slug?: string; share_message?: string };
              if (slPayload.slug) setShareSlug(slPayload.slug);
              if (slPayload.share_message) setShareMessage(slPayload.share_message);
            } else {
              let errBody = '';
              try {
                errBody = await slRes.text();
              } catch {
                /**/
              }
              console.error('[share-link] POST failed', slRes.status, errBody);
            }
          } catch (slErr) {
            console.error('[share-link] POST threw', slErr);
          }
        })();
      } else {
        console.warn(
          '[share-link] skipped — isAuthenticated:',
          isAuthenticated,
          'audit_id:',
          data.audit_id,
          'url:',
          data.url
        );
      }
      try {
        window.localStorage.setItem('aivis.lastAnalyzedUrl', data.url || normalizedUrl);
      } catch {
        /* no-op */
      }
      window.clearTimeout(timeoutId);
      closeProgressStream();
      if (typeof window !== 'undefined' && (window as any).gtag) {
        (window as any).gtag('event', 'analysis_complete', {
          url: data.url,
          visibility_score: data.visibility_score,
        });
      }
      void emitGrowthBrainEvent({
        eventType: 'audit_complete',
        source: 'analyze_url',
        tier: String(user?.tier || 'observer').toLowerCase(),
        scanId: data.timeline_scan_id || undefined,
        value: Number(data.visibility_score || 0),
        metadata: {
          url: data.url || normalizedUrl,
          visibilityScore: Number(data.visibility_score || 0),
        },
      });
      try {
        if (!localStorage.getItem('aivis.first_audit_fired')) {
          localStorage.setItem('aivis.first_audit_fired', '1');
          void emitGrowthBrainEvent({
            eventType: 'first_audit',
            source: 'first_audit',
            tier: String(user?.tier || 'observer').toLowerCase(),
            scanId: data.timeline_scan_id || undefined,
            value: Number(data.visibility_score || 0),
            metadata: { url: data.url || normalizedUrl, is_first_audit: true },
            dedupeSessionKey: 'first_audit_lifetime',
          });
        }
      } catch {
        /**/
      }
    } catch (err: any) {
      closeProgressStream();
      console.error('[AnalyzePage] Audit API call failed', err);
      if (err?.name === 'AbortError') {
        setError('Analysis timed out. The site may be slow or the models are busy. Try again.');
        setProgress((p) => ({ ...p, step: 'timeout', percent: Math.min(99, p.percent || 0) }));
        return;
      }
      if (err?.message?.toLowerCase().includes('unauthorized') || err?.message?.includes('401')) {
        logout();
        navigate('/auth?mode=signin');
        return;
      }
      if (
        err?.code === 'API_UNREACHABLE' ||
        err?.message?.toLowerCase().includes('failed to fetch') ||
        err?.message?.toLowerCase().includes('networkerror')
      ) {
        setError(
          'Could not reach the analysis service. The request was retried automatically, but the API stayed unreachable. Please try again shortly.'
        );
        return;
      }
      if (err?.message?.toLowerCase().includes('upstream unreachable')) {
        setError(
          'Analysis service is temporarily unavailable (upstream unreachable). Please retry in a minute while we restore backend availability.'
        );
        return;
      }
      setError(err?.message || 'Analysis failed. Please try again.');
    } finally {
      window.clearTimeout(timeoutId);
      setLoading(false);
    }
  }

  useEffect(() => {
    if (didAutostart || autostartFiredRef.current || !shouldAutostart) return;
    if (!url.trim() || loading) return;
    autostartFiredRef.current = true;
    setDidAutostart(true);
    handleAnalyze();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [didAutostart, shouldAutostart, url, loading]);

  const handleKeyPress = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !loading) handleAnalyze();
  };

  const canAnalyze = !!url.trim() && !validationError && !loading;
  const latestTimelineStage = useMemo(
    () => findLatestTimelineStage(timelineEvents),
    [timelineEvents]
  );
  const timelineDerivedProgress = useMemo(
    () => (latestTimelineStage ? mapTimelineStageToProgress(latestTimelineStage) : null),
    [latestTimelineStage]
  );
  // liveEventCounts and liveScore are maintained incrementally via refs during event
  // insertion — no full-array scan on every new event. See liveCounts/liveScore state.

  function progressStepRank(step: string): number {
    const normalized = (step || '').toLowerCase().trim();
    if (normalized === 'idle') return -1;
    if (normalized === 'starting' || normalized === 'initializing') return 0;
    if (normalized === 'processing') return 1;
    if (normalized === 'timeout') return 99;
    if (normalized === 'complete') return 100;

    const idx = (PIPELINE_KEYS as readonly string[]).indexOf(normalized);
    return idx >= 0 ? idx + 1 : 0;
  }

  function chooseMonotonicStep(previousStep: string, nextStep: string): string {
    return progressStepRank(nextStep) >= progressStepRank(previousStep) ? nextStep : previousStep;
  }
  const effectiveReplayStep = useMemo(() => {
    if (loading && timelineDerivedProgress) {
      return chooseMonotonicStep(progress.step, timelineDerivedProgress.step);
    }
    return progress.step;
  }, [loading, progress.step, timelineDerivedProgress]);
  const stageMicrocopy = useMemo(
    () => getStageMicrocopy(effectiveReplayStep),
    [effectiveReplayStep]
  );

  const pipelineStatuses = useMemo(() => {
    if (!loading) return null;
    const activeStep = PIPELINE_KEYS.find((key) => key === effectiveReplayStep);
    const activeIndex = activeStep ? PIPELINE_KEYS.indexOf(activeStep) : -1;
    return PIPELINE_KEYS.map((key, i) => ({
      key,
      status:
        i < activeIndex
          ? ('completed' as const)
          : i === activeIndex
            ? ('active' as const)
            : ('pending' as const),
    }));
  }, [loading, effectiveReplayStep]);

  const normalizedPreview = useMemo(() => {
    if (!url.trim() || validationError) return null;
    return normalizeUrl(url.trim());
  }, [url, validationError]);
  const loadingTargetLabel = useMemo(() => {
    if (normalizedPreview) {
      try {
        return new URL(normalizedPreview).hostname.replace(/^www\./i, '');
      } catch {
        return normalizedPreview;
      }
    }
    return 'your brand';
  }, [normalizedPreview]);
  const ahaPreviewSequence = useMemo(
    () => getAhaPreviewSequence(progress.percent, loadingTargetLabel),
    [loadingTargetLabel, progress.percent]
  );

  const activeResultUrl = useMemo(() => {
    if (!result?.url) return null;
    return normalizeUrl(result.url);
  }, [result?.url]);
  const activeBaselineUrl = useMemo(() => {
    if (!demoBaseline?.url) return null;
    return normalizeUrl(demoBaseline.url);
  }, [demoBaseline?.url]);
  const isSameTargetAsBaseline =
    !!activeResultUrl && !!activeBaselineUrl && activeResultUrl === activeBaselineUrl;

  const baselineDelta = useMemo(() => {
    if (!result || !demoBaseline || !isSameTargetAsBaseline) return null;
    const scoreDelta = result.visibility_score - demoBaseline.visibility_score;
    const baselineCategories = new Map(
      (demoBaseline.category_grades ?? []).map((c) => [c.label, c.score])
    );
    const categoryDeltas = (result.category_grades ?? [])
      .map((grade) => {
        const previous = baselineCategories.get(grade.label);
        if (typeof previous !== 'number') return null;
        return { label: grade.label, delta: grade.score - previous };
      })
      .filter((item): item is { label: string; delta: number } => !!item)
      .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
      .slice(0, 4);
    return { scoreDelta, categoryDeltas };
  }, [result, demoBaseline, isSameTargetAsBaseline]);

  const saveCurrentAsDemoBaseline = () => {
    if (!result) return;
    const payload: DemoBaselineSnapshot = {
      url: result.url || '',
      visibility_score: result.visibility_score,
      analyzed_at: result.analyzed_at,
      category_grades: (result.category_grades ?? []).map((grade) => ({
        label: grade.label,
        score: grade.score,
      })),
    };
    try {
      window.localStorage.setItem(DEMO_BASELINE_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      /* no-op */
    }
    setDemoBaseline(payload);
  };

  const clearDemoBaseline = () => {
    try {
      window.localStorage.removeItem(DEMO_BASELINE_STORAGE_KEY);
    } catch {
      /* no-op */
    }
    setDemoBaseline(null);
  };

  const handleResetToIdle = () => {
    closeProgressStream();
    closeTimelineStream();
    setResult(null);
    setError(null);
    setTimelineEvents([]);
    latestTimelineSeqRef.current = -1;
    setProgress({ requestId: null, step: 'idle', percent: 0 });
    setActiveTimelineScanId(null);
    setScanLimitReached(false);
    setShowReplay(false);
    setHasSeenResults(false);
    setResultTabView('results');
  };

  const switchToTab = (tab: 'results' | 'replay') => {
    if (tab === 'replay' && !hasSeenResults) return;
    setResultTabView(tab);
    try {
      window.localStorage.setItem('aivis.resultView.preference', tab);
    } catch {
      /**/
    }
  };

  const userTier = (user?.tier as 'observer' | 'alignment' | 'signal' | 'scorefix') || 'observer';

  useEffect(() => {
    if (result && onboardingStep === 'analyze') {
      setOnboardingStep('results');
      setLocalOnboardingStep('results');
    }
  }, [result, onboardingStep]);

  const handleDismissOnboarding = () => {
    dismissOnboarding();
    setLocalOnboardingStep('done');
  };

  const handleAdvanceToScoreFix = () => {
    setOnboardingStep('scorefix');
    setLocalOnboardingStep('scorefix');
  };

  // ── Active scan → live SSE progress overlay ─────────────────────────────
  // When minimized, fall through to the normal page (with a floating pill) so the
  // user can keep working while the audit streams in the background.
  if (loading && !auditMinimized) {
    return (
      <LiveAuditProgress
        step={effectiveReplayStep}
        percent={animatedProgressPercent}
        stageDetail={describeWorkerStage(progress.workerStage)}
        artifacts={progress.artifacts}
        mode={progressSource.mode}
        sourceLabel={progressSource.label}
        activeUrl={scannedUrl}
        timelineCount={timelineEvents.length}
        liveCiteCount={liveCounts.cites}
        liveIssueCount={liveCounts.issues}
        liveScore={liveScore}
        onMinimize={() => setAuditMinimized(true)}
        onCancel={() => {
          try {
            abortControllerRef.current?.abort();
          } catch {
            /* no-op */
          }
          handleResetToIdle();
        }}
      />
    );
  }

  // ── Post-submit transitional / error → Cognition view ───────────────────
  if (!hasResult && showReplay && !auditMinimized) {
    return (
      <Suspense
        fallback={
          <div className="py-12">
            <Spinner />
          </div>
        }
      >
        <SafePanel
          fallback={
            <div className="rounded-xl border border-[color:var(--border)] bg-[var(--bg-panel)] p-4 text-sm text-[color:var(--text-muted)]">
              {COGNITION_FALLBACK_COPY}
            </div>
          }
        >
          <AnalyzeCognitionView
            loading={loading}
            step={effectiveReplayStep}
            progressPercent={animatedProgressPercent}
            result={hasResult ? result : null}
            error={error}
            onSubmit={(input: AnalyzeSubmitInput) => {
              if (input.kind === 'url') setUrl(input.url);
              handleSubmit(input);
            }}
            onReset={handleResetToIdle}
            activeUrl={scannedUrl}
            progressArtifacts={progress.artifacts}
            timelineScanId={
              (result as AnalysisResponse | null)?.timeline_scan_id || activeTimelineScanId
            }
            timelineEvents={timelineEvents}
          />
        </SafePanel>
      </Suspense>
    );
  }

  // Floating pill shown when the audit is running in the background (minimized),
  // so the user can keep using the page and re-expand or see progress at a glance.
  const backgroundAuditPill =
    loading && auditMinimized ? (
      <button
        type="button"
        onClick={() => setAuditMinimized(false)}
        className="fixed bottom-6 left-6 z-[110] flex items-center gap-3 rounded-full border border-[#22ff6e]/30 bg-[#0b0f0d]/95 px-4 py-2.5 text-left shadow-2xl backdrop-blur transition-colors hover:border-[#22ff6e]/50"
        title="Audit running in the background, click to expand"
      >
        <span className="relative flex h-2.5 w-2.5">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#22ff6e]/60" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#22ff6e]" />
        </span>
        <span className="text-xs">
          <span className="font-semibold text-white/90">Auditing… {animatedProgressPercent}%</span>
          <span className="ml-2 text-white/40">tap to expand</span>
        </span>
      </button>
    ) : null;

  // ── No result → idle input view ─────────────────────────────────────────
  if (!hasResult) {
    return (
      <>
        {backgroundAuditPill}
        <AnimatePresence>
          {onboardingStep === 'analyze' && (
            <motion.div
              initial={{ opacity: 0, y: 24, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.98 }}
              transition={{ type: 'spring', stiffness: 260, damping: 24 }}
              className="fixed bottom-6 right-6 z-50 w-[19rem] overflow-hidden rounded-2xl border border-[#f4b860]/30 bg-[#0f0f0f]/95 shadow-2xl backdrop-blur"
            >
              {/* Animated progress accent */}
              <motion.div
                className="h-0.5 bg-gradient-to-r from-[#f4b860] via-[#f4b860]/70 to-transparent"
                initial={{ width: '0%' }}
                animate={{ width: '33%' }}
                transition={{ duration: 0.8, ease: 'easeOut' }}
              />
              <div className="p-4">
                <div className="flex items-center justify-between">
                  <p className="text-[10px] uppercase tracking-[0.22em] text-[#f4b860]/80">
                    Guided onboarding · step 1 of 3
                  </p>
                  <button
                    type="button"
                    onClick={handleDismissOnboarding}
                    aria-label="Dismiss onboarding"
                    className="rounded-md p-1 text-[#ffe5c1]/50 transition-colors hover:text-[#fff3df]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <motion.p
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 0.15, duration: 0.3 }}
                  className="mt-2 text-sm font-semibold text-[#fff3df]"
                >
                  Analyze your first URL
                </motion.p>
                <motion.p
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: 0.3, duration: 0.35 }}
                  className="mt-1 text-xs leading-5 text-[#ffe5c1]/65"
                >
                  Start here. Run an audit to generate your evidence trail. The next step will show
                  you how to read and act on the results.
                </motion.p>
                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDismissOnboarding}
                    className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-[#ffe5c1]/70 transition-colors hover:text-[#fff3df]"
                  >
                    Dismiss
                  </button>
                  <span className="flex items-center gap-1 text-[11px] text-[#f4b860]">
                    <Sparkles className="h-3 w-3" />
                    Run audit to continue
                  </span>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <Suspense
          fallback={
            <div className="py-12">
              <Spinner />
            </div>
          }
        >
          <SafePanel
            fallback={
              <div className="rounded-xl border border-[color:var(--border)] bg-[var(--bg-panel)] p-4 text-sm text-[color:var(--text-muted)]">
                {COGNITION_FALLBACK_COPY}
              </div>
            }
          >
            <AnalyzeCognitionView
              loading={false}
              step={effectiveReplayStep}
              progressPercent={animatedProgressPercent}
              result={null}
              error={error}
              onSubmit={(input: AnalyzeSubmitInput) => {
                if (input.kind === 'url') setUrl(input.url);
                handleSubmit(input);
              }}
              onReset={handleResetToIdle}
              activeUrl={scannedUrl}
              progressArtifacts={progress.artifacts}
              timelineScanId={progress.requestId}
              timelineEvents={timelineEvents}
            />
          </SafePanel>
        </Suspense>
      </>
    );
  }

  // ── Post-scan results view ───────────────────────────────────────────────
  const rerunUrl = hasResult ? result.url || '' : '';
  const canRerun = rerunUrl.trim().length > 0 && validateUrl(rerunUrl);

  return (
    <div className="min-h-full space-y-3 pb-2 text-[color:var(--text)] sm:space-y-4">
      {/* ── Top bar: URL + Results|Replay tab switch + actions ── */}
      <div className="hidden rounded-xl border border-[color:var(--border)] bg-[var(--bg-panel)] px-4 py-3 shadow-[0_16px_32px_rgba(0,0,0,0.22)] sm:block">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          {/* Audited URL */}
          <div className="min-w-0">
            <p className="text-xs text-[color:var(--text-muted)] truncate font-mono">
              {result.url}
            </p>
          </div>

          {/* Results | Replay tab pill */}
          <div className="flex items-center gap-1 bg-[color:var(--bg-elevated)] border border-[color:var(--border)] rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => switchToTab('results')}
              className={[
                'px-3 py-1.5 text-xs rounded-md font-medium transition-colors',
                resultTabView === 'results'
                  ? 'bg-[#c8a96e]/15 border border-[#c8a96e]/30 text-[#f0e4c8]'
                  : 'text-[color:var(--text-muted)] hover:text-[color:var(--text-dim)]',
              ].join(' ')}
            >
              Results
            </button>
            <button
              type="button"
              onClick={() => switchToTab('replay')}
              disabled={!hasSeenResults}
              title={!hasSeenResults ? 'View results first' : 'Replay scan'}
              className={[
                'px-3 py-1.5 text-xs rounded-md font-medium transition-colors',
                resultTabView === 'replay'
                  ? 'bg-[color:var(--bg-panel)] border border-[color:var(--border-bright)] text-[color:var(--text-dim)]'
                  : !hasSeenResults
                    ? 'text-[color:var(--text-muted)] cursor-not-allowed opacity-40'
                    : 'text-[color:var(--text-muted)] hover:text-[color:var(--text-dim)]',
              ].join(' ')}
            >
              Replay
            </button>
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (!canRerun) return;
                setUrl(rerunUrl);
                void handleAnalyze(rerunUrl);
              }}
              className="px-3 py-1.5 text-xs rounded-lg border border-[color:var(--border)] text-[color:var(--text-dim)] hover:bg-[color:var(--bg-elevated)] hover:text-[color:var(--text)] transition-colors"
            >
              Re-run
            </button>
            <button
              type="button"
              onClick={handleResetToIdle}
              className="px-3 py-1.5 text-xs rounded-lg border border-[color:var(--border)] text-[color:var(--text-muted)] hover:text-[color:var(--text-dim)] hover:border-[color:var(--border-bright)] transition-colors"
            >
              New URL
            </button>
          </div>
        </div>
      </div>

      {/* ── Tab content ── */}
      <AnimatePresence mode="wait">
        {resultTabView === 'replay' && hasSeenResults ? (
          <motion.div
            key="replay"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
          >
            <Suspense
              fallback={
                <div className="py-12">
                  <Spinner />
                </div>
              }
            >
              <SafePanel
                fallback={
                  <div className="rounded-xl border border-[color:var(--border)] bg-[var(--bg-panel)] p-4 text-sm text-[color:var(--text-muted)]">
                    {COGNITION_FALLBACK_COPY}
                  </div>
                }
              >
                <AnalyzeCognitionView
                  loading={false}
                  step="complete"
                  progressPercent={100}
                  result={hasResult ? result : null}
                  error={null}
                  onSubmit={(input: AnalyzeSubmitInput) => {
                    if (input.kind === 'url') setUrl(input.url);
                    handleSubmit(input);
                  }}
                  onReset={handleResetToIdle}
                  onExitReplay={() => switchToTab('results')}
                  timelineScanId={result.timeline_scan_id || activeTimelineScanId}
                  timelineEvents={timelineEvents}
                />
              </SafePanel>
            </Suspense>
          </motion.div>
        ) : (
          <motion.div
            key="results"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
          >
            <Suspense
              fallback={
                <div className="py-12">
                  <Spinner />
                </div>
              }
            >
              <ScanResultScreen
                result={result}
                tier={userTier}
                onRerunAudit={
                  canRerun
                    ? () => {
                        setUrl(rerunUrl);
                        void handleAnalyze(rerunUrl);
                      }
                    : undefined
                }
                auditId={result.audit_id}
                analyzedAt={result.analyzed_at}
                shareSlug={shareSlug}
                shareMessage={shareMessage}
                onboardingHintVisible={onboardingStep === 'results'}
                onOnboardingNext={handleAdvanceToScoreFix}
                onOnboardingDismiss={handleDismissOnboarding}
              />
            </Suspense>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default AnalyzePage;

// ---------------------------------------------------------------------------
// Legacy render, kept for reference, no longer active
// ---------------------------------------------------------------------------
function _LegacyRender_UNUSED(props: {
  browsingPromptVisible: boolean;
  browsingPromptRef: React.RefObject<HTMLDivElement>;
  setBrowsingPromptVisible: (v: boolean) => void;
  url: string;
  setUrl: (v: string) => void;
  loading: boolean;
  validationError: string | null;
  error: string | null;
  scanLimitReached: boolean;
  normalizedPreview: string | null;
  handleAnalyze: () => void;
  handleKeyPress: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  canAnalyze: boolean;
  lastAnalyzedUrl: string | null;
  progress: ProgressState;
  pipelineStatuses: any;
  result: AnalysisResponse | null;
  resultView: 'summary' | 'technical';
  setResultView: (v: 'summary' | 'technical') => void;
  demoBaseline: DemoBaselineSnapshot | null;
  baselineDelta: any;
  saveCurrentAsDemoBaseline: () => void;
  clearDemoBaseline: () => void;
  navigate: (path: string) => void;
}) {
  const {
    browsingPromptVisible,
    browsingPromptRef,
    setBrowsingPromptVisible,
    url,
    setUrl,
    loading,
    validationError,
    error,
    scanLimitReached,
    normalizedPreview,
    handleAnalyze,
    handleKeyPress,
    canAnalyze,
    lastAnalyzedUrl,
    progress,
    pipelineStatuses,
    result,
    resultView,
    setResultView,
    demoBaseline,
    baselineDelta,
    saveCurrentAsDemoBaseline,
    clearDemoBaseline,
    navigate,
  } = props;

  return (
    <div className="space-y-6 text-[color:var(--text)]">
      {/* ── Browsing prompt (auto-dismiss) ── */}
      {browsingPromptVisible && (
        <div
          ref={browsingPromptRef}
          className={[
            'fixed bottom-6 right-6 z-[300] max-w-xs',
            'animate-[slideInRight_0.35s_ease-out]',
            'rounded-xl border border-[#c8a96e]/20',
            'bg-[var(--bg-panel)] px-4 py-3',
            'shadow-xl shadow-black/40 backdrop-blur-sm',
          ].join(' ')}
        >
          <div className="flex items-start gap-3">
            {/* Amber info icon instead of cyan */}
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#c8a96e]" />
            <div className="flex-1">
              <p className="text-sm font-medium text-[color:var(--text)]">Your audit is running</p>
              <p className="mt-1 text-xs leading-relaxed text-[color:var(--text-muted)]">
                Feel free to continue browsing, you'll be notified when it's complete.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setBrowsingPromptVisible(false)}
              className="shrink-0 rounded-md p-1 text-[color:var(--text-muted)] hover:bg-[color:var(--bg-elevated)] hover:text-[color:var(--text-dim)] transition-colors"
              aria-label="Dismiss"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* ── Page heading ── */}
      <div>
        <h1 className="text-xl font-semibold text-[color:var(--text)] flex items-center gap-2">
          <AuditEngineIcon className="h-5 w-5 text-[#c8a96e]" />
          AI Visibility Audit
        </h1>
        <p className="text-sm text-[color:var(--text-muted)] mt-1">
          Run an evidence-backed audit to uncover visibility blockers, trust gaps, and extraction
          weaknesses.
        </p>
      </div>

      <div className="hidden lg:block">
        <FeatureInstruction
          headline="How to run your first audit"
          steps={[
            'Paste any public URL into the box below, your homepage, a product page, or a competitor.',
            'Click Analyze and wait for the multi-model AI pipeline to finish (30–60 seconds).',
            'Review your visibility score, category grades, and the prioritized fix list.',
            'Use the recommendations to improve structure, schema, and trust signals, then re-audit to measure the lift.',
          ]}
          benefit="Every scan produces evidence-backed findings with actionable fixes ranked by expected visibility impact."
          defaultCollapsed
        />
      </div>

      <div className="hidden lg:grid gap-6 xl:grid-cols-[1.15fr_0.85fr]">
        {/* ── Main hero section, hidden on mobile to reduce cognitive load ── */}
        <section className="rounded-xl border border-[color:var(--border)] bg-[var(--bg-panel)] p-6 shadow-2xl sm:p-8 lg:p-10">
          <div
            className={[
              'inline-flex items-center gap-2 rounded-full px-3 py-1',
              'border border-[#c8a96e]/20 bg-[#c8a96e]/08',
              'text-[11px] uppercase tracking-wide text-[#f0e4c8]',
            ].join(' ')}
          >
            <AuditEngineIcon className="h-3.5 w-3.5" />
            AI Visibility Audit
          </div>

          <h2 className="mt-4 text-3xl font-bold tracking-tight text-[color:var(--text)] sm:text-4xl lg:text-5xl">
            Analyze your site the way AI systems read it
          </h2>
          <p className="mt-4 max-w-3xl text-base leading-8 text-[color:var(--text-dim)]">
            Run an evidence-backed audit on any website to uncover visibility blockers, trust gaps,
            extraction weaknesses, and the fixes most likely to improve AI comprehension and
            citation readiness.
          </p>

          <div className="hidden lg:block mt-6 max-w-3xl">
            <PlatformShiftBanner
              eyebrow="Why this matters"
              title={PLATFORM_NARRATIVE.disruption}
              body={PLATFORM_NARRATIVE.oneLiner}
              bullets={PLATFORM_NARRATIVE.pillars}
            />
          </div>

          <div className="hidden lg:block mt-6 overflow-hidden rounded-2xl border border-[color:var(--border)] bg-[var(--bg-elevated)]">
            <img
              src="/analyze.webp"
              alt="AI visibility analyze workflow preview"
              className="h-44 w-full object-cover object-center opacity-90"
              loading="lazy"
              decoding="async"
            />
          </div>

          {/* Hide expectations grid on mobile to reduce cognitive load */}
          <div className="hidden lg:grid mt-6 gap-3 grid-cols-2 xl:grid-cols-4">
            {AUDIT_EXPECTATIONS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.label}
                  className="rounded-2xl border border-[color:var(--border)] bg-[var(--bg-elevated)] p-4"
                >
                  <div className="mb-3 inline-flex rounded-xl border border-[color:var(--border)] bg-[var(--bg-panel)] p-2.5">
                    <Icon className="h-4 w-4 text-[color:var(--text-dim)]" />
                  </div>
                  <div className="text-sm font-semibold text-[color:var(--text)]">{item.label}</div>
                  <div className="mt-1 text-xs leading-relaxed text-[color:var(--text-muted)]">
                    {item.detail}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* ── Sidebar: audit process, hidden on mobile ── */}
        <aside className="hidden lg:block rounded-xl border border-[color:var(--border)] bg-[var(--bg-panel)] p-6 shadow-2xl sm:p-8">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-[color:var(--text-muted)]" />
            <h2 className="text-sm font-semibold text-[color:var(--text-dim)]">
              What happens during the audit
            </h2>
          </div>

          <div className="mt-4 mb-5 overflow-hidden rounded-2xl border border-[color:var(--border)]">
            <img
              src="/images/structured.jpeg"
              alt="Structured content extraction during audit"
              className="h-32 w-full object-cover object-center opacity-85"
              loading="lazy"
            />
          </div>

          <div className="mt-5 space-y-3">
            {(
              [
                [
                  '1',
                  'Fetch and validate the page',
                  'We normalize the URL and attempt to reach the target safely.',
                ],
                [
                  '2',
                  'Extract visible signals',
                  'Headings, structure, trust elements, and content patterns are inspected.',
                ],
                [
                  '3',
                  'Score AI visibility',
                  'The page is evaluated for clarity, extraction readiness, and evidence depth.',
                ],
                [
                  '4',
                  'Generate actions',
                  'You get concrete recommendations instead of generic SEO filler.',
                ],
              ] as const
            ).map(([step, title, detail]) => (
              <div
                key={title}
                className="rounded-2xl border border-[color:var(--border)] bg-[var(--bg-elevated)] p-4"
              >
                <div className="flex items-start gap-3">
                  <div
                    className={[
                      'flex h-7 w-7 shrink-0 items-center justify-center rounded-full',
                      'border border-[color:var(--border)] bg-[var(--bg-panel)]',
                      'text-xs font-semibold text-[color:var(--text-dim)]',
                    ].join(' ')}
                  >
                    {step}
                  </div>
                  <div>
                    <div className="text-sm font-medium text-[color:var(--text-dim)]">{title}</div>
                    <div className="mt-1 text-xs leading-6 text-[color:var(--text-muted)]">
                      {detail}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-5 rounded-2xl border border-[color:var(--border)] bg-[var(--bg-elevated)] p-4">
            <div className="text-xs uppercase tracking-wide text-[color:var(--text-muted)]">
              Best results
            </div>
            <div className="mt-2 text-sm leading-7 text-[color:var(--text-muted)]">
              Public pages with clear content and reachable markup tend to produce the strongest
              audits. Very slow sites, blocked pages, or heavy client-side rendering may reduce
              completeness.
            </div>
          </div>
        </aside>
      </div>

      {/* ── Input section ── */}
      <section className="mt-6 rounded-xl border border-[color:var(--border)] bg-[var(--bg-panel)] p-6 shadow-2xl sm:p-8">
        <div className="grid gap-6 lg:grid-cols-[1.15fr_0.85fr] lg:items-start">
          <div>
            <div className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-[color:var(--text-muted)]" />
              <h2 className="text-lg font-semibold text-[color:var(--text)]">
                See how AI describes you
              </h2>
            </div>
            <p className="mt-2 text-sm leading-7 text-[color:var(--text-muted)]">
              Enter any URL — your homepage, docs page, pricing, or a competitor. You will see your
              AEO readiness score, exact citation blockers, and the highest-impact fixes to deploy
              first.
            </p>

            <div className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="url-input"
                  className="mb-2 block text-sm font-medium text-[color:var(--text-dim)]"
                >
                  Brand or website
                </label>
                <div className="relative">
                  <input
                    id="url-input"
                    type="text"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    onKeyDown={handleKeyPress}
                    enterKeyHint="go"
                    placeholder="yoursite.com, docs page, pricing, or competitor URL"
                    disabled={loading}
                    style={{
                      WebkitTextFillColor: '#ffffff',
                      WebkitBoxShadow: '0 0 0px 1000px #141417 inset',
                      caretColor: '#ffffff',
                    }}
                    className={[
                      'w-full rounded-2xl border border-[color:var(--border)]',
                      'bg-[var(--bg-elevated)] px-4 py-4 pr-32',
                      'text-sm text-white placeholder-[#a6a1ad]',
                      'transition-all outline-none',
                      'focus:border-[#c8a96e]/40 focus:ring-2 focus:ring-[#c8a96e]/10',
                      'disabled:cursor-not-allowed disabled:opacity-50',
                    ].join(' ')}
                  />
                  <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1">
                    {url && (
                      <button
                        type="button"
                        onClick={() => setUrl('')}
                        disabled={loading}
                        className="rounded-lg p-1.5 text-[color:var(--text-muted)] transition hover:bg-[color:var(--bg-panel)] hover:text-[color:var(--text-dim)] disabled:opacity-40"
                        title="Clear"
                        aria-label="Clear URL"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const text = await navigator.clipboard.readText();
                          if (text?.trim()) setUrl(text.trim());
                        } catch {
                          /* clipboard permission denied */
                        }
                      }}
                      disabled={loading}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-[color:var(--text-muted)] transition hover:bg-[color:var(--bg-panel)] hover:text-[color:var(--text-dim)] disabled:opacity-40"
                      title="Paste from clipboard"
                      aria-label="Paste URL from clipboard"
                    >
                      <ClipboardPaste className="h-4 w-4" />
                      <span>Paste</span>
                    </button>
                  </div>
                </div>

                {/* Normalised URL preview, amber tint */}
                {normalizedPreview && !validationError && (
                  <div
                    className={[
                      'mt-2 inline-flex items-center gap-2 rounded-full px-3 py-1 text-[11px]',
                      'border border-[#c8a96e]/20 bg-[#c8a96e]/08 text-[#f0e4c8]',
                    ].join(' ')}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Normalized: {normalizedPreview}
                  </div>
                )}

                {/* Validation error, amber tint */}
                {validationError && (
                  <div
                    role="alert"
                    className={[
                      'mt-3 flex items-start gap-2 rounded-xl px-3 py-2 text-sm',
                      'border border-[#c8a96e]/20 bg-[#c8a96e]/08 text-[#f0e4c8]',
                    ].join(' ')}
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{validationError}</span>
                  </div>
                )}

                {/* Runtime error, red tint unchanged */}
                {error && !scanLimitReached && (
                  <div
                    role="alert"
                    className="mt-3 flex items-start gap-2 rounded-xl border border-[#e05555]/20 bg-[#e05555]/10 px-3 py-2 text-sm text-[#ffc0c0]"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                {scanLimitReached && (
                  <div className="mt-3">
                    <ConversionCTA variant="scan-limit" />
                  </div>
                )}
              </div>

              {/* Quick example pills */}
              <div className="flex flex-wrap gap-2">
                {QUICK_EXAMPLES.map((example) => (
                  <button
                    key={example}
                    type="button"
                    onClick={() => setUrl(example)}
                    disabled={loading}
                    className={[
                      'rounded-full border border-[color:var(--border)]',
                      'bg-[var(--bg-elevated)] px-3 py-1.5 text-xs',
                      'text-[color:var(--text-dim)] transition-colors hover:text-[color:var(--text)]',
                      'disabled:opacity-50',
                    ].join(' ')}
                  >
                    {example}
                  </button>
                ))}

                {lastAnalyzedUrl && (
                  <button
                    type="button"
                    onClick={() => setUrl(lastAnalyzedUrl)}
                    disabled={loading}
                    className={[
                      'inline-flex items-center gap-1.5 rounded-full border border-[color:var(--border)]',
                      'bg-[var(--bg-elevated)] px-3 py-1.5 text-xs',
                      'text-[color:var(--text-dim)] transition-colors hover:text-[color:var(--text)]',
                      'disabled:opacity-50',
                    ].join(' ')}
                  >
                    <RefreshCcw className="h-3.5 w-3.5" />
                    Use last analyzed URL
                  </button>
                )}
              </div>

              {/* CTA row */}
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <button
                  onClick={handleAnalyze}
                  disabled={!canAnalyze}
                  className={[
                    'inline-flex w-full items-center justify-center gap-2 rounded-2xl',
                    // Pure amber gradient, no green
                    'bg-[linear-gradient(135deg,#c8a96e,#d9bc88)]',
                    'px-6 py-4 text-sm font-semibold text-[#1a1208]',
                    'transition-all hover:brightness-110',
                    'disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto',
                  ].join(' ')}
                >
                  {loading ? (
                    <>
                      <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[#1adf6f]" />
                      Building your AI perception snapshot...
                    </>
                  ) : (
                    <>
                      <Zap className="h-4 w-4" />
                      See how AI describes you
                    </>
                  )}
                </button>

                <Link
                  to="/guide#audit-criteria&source=analyze-page"
                  className={[
                    'inline-flex items-center justify-center gap-2 rounded-2xl',
                    'border border-[color:var(--border)] bg-[var(--bg-elevated)]',
                    'px-5 py-4 text-sm text-[color:var(--text-dim)]',
                    'transition-colors hover:text-[color:var(--text)]',
                  ].join(' ')}
                >
                  View scoring criteria
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>
          </div>

          {/* ── Right column: progress + pipeline ── */}
          <div className="space-y-4">
            {/* Live audit progress card */}
            <div className="rounded-2xl border border-[color:var(--border)] bg-[var(--bg-elevated)] p-5">
              <div className="flex items-center gap-2">
                <Clock3 className="h-4 w-4 text-[color:var(--text-muted)]" />
                <h3 className="text-sm font-semibold text-[color:var(--text-dim)]">
                  30-second insight sequence
                </h3>
              </div>

              <div className="mt-4 flex items-center justify-between text-sm text-[color:var(--text-dim)]">
                <span className="capitalize">{toProgressLabel(progress.step)}</span>
                <span className="font-mono text-xs">{progress.percent}%</span>
              </div>

              {/* Progress bar, amber gradient */}
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--bg-panel)]">
                <div
                  className={[
                    'h-2 transition-all duration-700 ease-out',
                    getProgressTone(progress.percent) === 'good'
                      ? 'bg-gradient-to-r from-[#c8a96e]/90 to-[#f0e4c8]/70'
                      : 'bg-gradient-to-r from-[#c8a96e]/50 to-[#e8b84b]/30',
                  ].join(' ')}
                  style={{ width: `${progress.percent}%` }}
                />
              </div>

              <div className="mt-2 text-xs text-[#f0e4c8]/70">
                {getProgressNarrative(progress.percent)}
              </div>

              {loading && (
                <div className="mt-3 rounded-xl border border-[#c8a96e]/25 bg-[#0f1118]/75 p-3">
                  <p className="text-[10px] uppercase tracking-[0.14em] text-[#f0e4c8]/65">
                    Aha preview
                  </p>
                  <div className="mt-2 space-y-1.5">
                    {getAhaPreviewSequence(progress.percent, url).map((item) => (
                      <div key={item.key} className="flex items-start gap-2 text-xs text-[#ffe7bf]">
                        <span className="mt-[5px] h-1.5 w-1.5 rounded-full bg-[#f4b860]" />
                        <span>{item.text}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="mt-4 rounded-xl border border-[color:var(--border)] bg-[var(--bg-panel)] p-4 text-xs leading-6 text-[color:var(--text-muted)]">
                {loading ? (
                  'No waiting screen. We are building your recognition, gap, proof query, and first fix in sequence.'
                ) : lastAnalyzedUrl ? (
                  <>
                    <span>Last audited: </span>
                    <span className="text-[color:var(--text-dim)] font-medium">
                      {lastAnalyzedUrl}
                    </span>
                    . Enter a URL above to start a new audit.
                  </>
                ) : (
                  'No audits yet. Run one scan and get your first 30-second AI visibility diagnosis.'
                )}
              </div>

              {/* Pipeline step list */}
              {loading && pipelineStatuses && (
                <div className="mt-4 space-y-1">
                  {pipelineStatuses.map((step: any, i: number) => (
                    <div
                      key={step.key}
                      className={[
                        'flex items-center gap-2.5 rounded-lg px-3 py-1.5 transition-all duration-500 ease-out',
                        step.status === 'active'
                          ? 'border border-[#c8a96e]/20 bg-[var(--bg-panel)] scale-[1.01] shadow-sm shadow-[#c8a96e]/5'
                          : step.status === 'completed'
                            ? 'opacity-70'
                            : 'opacity-30',
                      ].join(' ')}
                      style={{
                        transitionDelay: `${i * 30}ms`,
                        transform: step.status === 'active' ? 'translateX(2px)' : 'translateX(0)',
                      }}
                    >
                      {step.status === 'completed' ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#c8a96e] transition-transform duration-300" />
                      ) : step.status === 'active' ? (
                        <span className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-[#c8a96e] shadow-[0_0_6px_rgba(200,169,110,0.45)]" />
                      ) : (
                        <span className="h-2.5 w-2.5 shrink-0 rounded-full border border-[color:var(--border-bright)]" />
                      )}
                      <span
                        className={[
                          'text-xs transition-colors duration-300',
                          step.status === 'active'
                            ? 'text-[color:var(--text)] font-medium'
                            : step.status === 'completed'
                              ? 'text-[color:var(--text-dim)]'
                              : 'text-[color:var(--text-muted)]',
                        ].join(' ')}
                      >
                        {step.label}
                      </span>
                      {step.status === 'active' && (
                        <span className="ml-auto text-[10px] text-[#c8a96e]/60 animate-pulse font-mono">
                          running
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* What you'll get, hide on mobile */}
            <div className="hidden lg:block rounded-2xl border border-[color:var(--border)] bg-[var(--bg-elevated)] p-5">
              <div className="flex items-center gap-2">
                <Workflow className="h-4 w-4 text-[color:var(--text-muted)]" />
                <h3 className="text-sm font-semibold text-[color:var(--text-dim)]">
                  What you'll get
                </h3>
              </div>
              <div className="mt-4 space-y-3">
                {[
                  'Visibility score and evidence-backed breakdown',
                  'Clear recommendations tied to blockers',
                  'A stronger view of AI extraction readiness',
                  'A base for Score Fix or implementation work',
                ].map((item) => (
                  <div
                    key={item}
                    className="flex items-start gap-2 text-sm text-[color:var(--text-muted)]"
                  >
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#c8a96e]" />
                    <span>{item}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Tool launchers, hide on mobile */}
            <div className="hidden lg:block rounded-2xl border border-[color:var(--border)] bg-[var(--bg-elevated)] p-5">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[color:var(--text-muted)]" />
                <h3 className="text-sm font-semibold text-[color:var(--text-dim)]">
                  Launch live tooling
                </h3>
              </div>
              <p className="mt-2 text-sm leading-6 text-[color:var(--text-muted)]">
                These are real working surfaces already wired into the platform.
              </p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {TOOL_LAUNCHERS.map(({ title, description, to, icon: Icon }) => (
                  <Link
                    key={to}
                    to={to}
                    className={[
                      'group rounded-2xl border border-[color:var(--border)]',
                      'bg-[var(--bg-panel)] p-4',
                      // Amber border on hover
                      'transition-colors hover:border-[#c8a96e]/30 hover:bg-[var(--bg-elevated)]',
                    ].join(' ')}
                  >
                    <div className="flex items-start gap-3">
                      <div className="rounded-xl border border-[color:var(--border)] bg-[var(--bg-elevated)] p-2 text-[color:var(--text-dim)]">
                        <Icon className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-sm font-semibold text-[color:var(--text)]">
                          <span>{title}</span>
                          <ArrowRight className="h-3.5 w-3.5 text-[color:var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[#c8a96e]" />
                        </div>
                        <p className="mt-1 text-xs leading-6 text-[color:var(--text-muted)]">
                          {description}
                        </p>
                      </div>
                    </div>
                  </Link>
                ))}
              </div>

              {/* AEO context: tech/saas framing shown below tool launchers */}
              <AeoContextPanel variant="tech-saas" collapsed dismissible className="mt-4" />
            </div>
          </div>
        </div>
      </section>

      {/* ── Post-scan result detail strip ── */}
      {result && (
        <section id="analysis-report" className="mt-8 space-y-4">
          <SyntheticResultBanner result={result as any} subject="audit" />
          <div className="rounded-2xl border border-[color:var(--border)] bg-[var(--bg-panel)] p-5 shadow-2xl sm:p-6 space-y-5">
            {/* Badge + share strip */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <div
                  className={[
                    'inline-flex items-center gap-2 rounded-full px-3 py-1',
                    'border border-[#c8a96e]/20 bg-[#c8a96e]/08',
                    'text-[11px] uppercase tracking-wide text-[#f0e4c8]',
                  ].join(' ')}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Audit Complete
                </div>
                <div
                  className={[
                    'inline-flex items-center gap-2 rounded-full px-3 py-1',
                    'border border-[color:var(--border)] bg-[var(--bg-elevated)]',
                    'text-[11px] uppercase tracking-wide text-[color:var(--text-muted)]',
                  ].join(' ')}
                >
                  {scoreSourceLabel(result)}
                </div>
                {(result as any)?.billing?.charged === false && (
                  <div
                    className={[
                      'inline-flex items-center gap-2 rounded-full px-3 py-1',
                      'border border-emerald-500/30 bg-emerald-500/10',
                      'text-[11px] uppercase tracking-wide text-emerald-300',
                    ].join(' ')}
                    title={
                      (result as any)?.billing?.reason ||
                      'Deterministic fallback results are not billed'
                    }
                  >
                    Not billed
                  </div>
                )}
              </div>
              <ShareButtons
                url={result.url}
                score={result.visibility_score}
                analyzedAt={result.analyzed_at}
                auditId={result.audit_id}
              />
            </div>

            {/* Headline + view toggle */}
            <div>
              <h2 className="text-2xl font-semibold text-[color:var(--text)]">
                See your visibility. Then fix what AI cannot trust.
              </h2>
              <p className="mt-2 text-sm leading-7 text-[color:var(--text-muted)]">
                AI can extract your content, but it does not trust it enough to use it in answers.
              </p>
            </div>

            {/* View switch + quick nav */}
            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex rounded-2xl border border-[color:var(--border)] bg-[var(--bg-elevated)] p-1">
                {(['summary', 'technical'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setResultView(tab)}
                    className={[
                      'rounded-xl px-3 py-2 text-xs font-semibold transition-colors capitalize',
                      resultView === tab
                        ? 'bg-[#c8a96e]/15 text-[#f0e4c8]'
                        : 'text-[color:var(--text-muted)] hover:text-[color:var(--text-dim)]',
                    ].join(' ')}
                  >
                    {tab === 'summary' ? 'Simple Summary' : 'Technical View'}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                {[
                  { label: 'Score Fix', to: '/app/score-fix' },
                  { label: 'Reverse Engineer', to: '/app/reverse-engineer' },
                  { label: 'Compare Tiers', to: '/pricing?source=analyze-result' },
                ].map(({ label, to }) => (
                  <Link
                    key={to}
                    to={to}
                    className={[
                      'rounded-xl border border-[color:var(--border)] bg-[var(--bg-elevated)]',
                      'px-3 py-2 text-xs font-semibold',
                      'text-[color:var(--text-dim)] transition-colors hover:text-[color:var(--text)]',
                    ].join(' ')}
                  >
                    {label}
                  </Link>
                ))}
              </div>
            </div>

            {/* Top blockers + Before/After proof mode */}
            <div className="grid gap-4 lg:grid-cols-2">
              {Array.isArray(result.recommendations) && result.recommendations.length > 0 && (
                <div>
                  <p className="text-xs uppercase tracking-wide text-[color:var(--text-muted)]">
                    Top 3 blockers
                  </p>
                  <ul className="mt-1 list-disc pl-5 text-xs text-[color:var(--text-dim)] space-y-0.5">
                    {result.recommendations.slice(0, 3).map((r, index) => (
                      <li key={`${r.id || r.title}-${index}`}>{r.title}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Before / After proof panel */}
              <div className="rounded-2xl border border-[#c8a96e]/20 bg-[#c8a96e]/08 p-4">
                <div className="text-[11px] uppercase tracking-wide text-[#f0e4c8]">
                  Before / After proof mode
                </div>

                {!demoBaseline && (
                  <div className="mt-2 space-y-2">
                    <p className="text-xs text-[#f0e4c8]/75">
                      Set this audit as your baseline, apply a fix, then rerun the same URL to show
                      measurable lift.
                    </p>
                    <button
                      type="button"
                      onClick={saveCurrentAsDemoBaseline}
                      className="rounded-xl border border-[#c8a96e]/35 bg-[#c8a96e]/15 px-3 py-2 text-xs font-semibold text-[#f0e4c8] hover:bg-[#c8a96e]/22 transition-colors"
                    >
                      Save as baseline (Before)
                    </button>
                  </div>
                )}

                {demoBaseline && !baselineDelta && (
                  <div className="mt-2 space-y-2">
                    <p className="text-xs text-[#f0e4c8]/75">
                      Baseline exists for <span className="font-semibold">{demoBaseline.url}</span>.
                      Re-audit that same target to unlock delta proof.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={saveCurrentAsDemoBaseline}
                        className="rounded-xl border border-[#c8a96e]/35 bg-[#c8a96e]/15 px-3 py-2 text-xs font-semibold text-[#f0e4c8] hover:bg-[#c8a96e]/22 transition-colors"
                      >
                        Replace baseline
                      </button>
                      <button
                        type="button"
                        onClick={clearDemoBaseline}
                        className="rounded-xl border border-[color:var(--border-bright)] bg-[var(--bg-elevated)] px-3 py-2 text-xs font-semibold text-[color:var(--text-dim)] hover:bg-[var(--bg-panel)] transition-colors"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                )}

                {baselineDelta && demoBaseline && (
                  <div className="mt-2 space-y-2">
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-lg border border-[color:var(--border)] bg-[var(--bg-panel)] p-2">
                        <div className="text-[color:var(--text-muted)]">Before</div>
                        <div className="text-lg font-bold text-[color:var(--text)]">
                          {demoBaseline.visibility_score}
                        </div>
                      </div>
                      <div className="rounded-lg border border-[color:var(--border)] bg-[var(--bg-panel)] p-2">
                        <div className="text-[color:var(--text-muted)]">After</div>
                        <div className="text-lg font-bold text-[color:var(--text)]">
                          {result.visibility_score}
                        </div>
                      </div>
                    </div>

                    <div
                      className={`text-xs font-semibold ${baselineDelta.scoreDelta >= 0 ? 'text-[#f0e4c8]' : 'text-[#ffc0c0]'}`}
                    >
                      Score delta: {baselineDelta.scoreDelta >= 0 ? '+' : ''}
                      {baselineDelta.scoreDelta.toFixed(1)} points
                    </div>

                    {baselineDelta.categoryDeltas.length > 0 && (
                      <div className="space-y-1">
                        {baselineDelta.categoryDeltas.map((row: any) => (
                          <div
                            key={row.label}
                            className="flex items-center justify-between text-xs text-[#f0e4c8]/85"
                          >
                            <span className="truncate pr-3">{row.label}</span>
                            <span className={row.delta >= 0 ? 'text-[#f0e4c8]' : 'text-[#ffc0c0]'}>
                              {row.delta >= 0 ? '+' : ''}
                              {row.delta.toFixed(1)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={saveCurrentAsDemoBaseline}
                        className="rounded-xl border border-[#c8a96e]/35 bg-[#c8a96e]/15 px-3 py-2 text-xs font-semibold text-[#f0e4c8] hover:bg-[#c8a96e]/22 transition-colors"
                      >
                        Promote current as new baseline
                      </button>
                      <button
                        type="button"
                        onClick={clearDemoBaseline}
                        className="rounded-xl border border-[color:var(--border-bright)] bg-[var(--bg-elevated)] px-3 py-2 text-xs font-semibold text-[color:var(--text-dim)] hover:bg-[var(--bg-panel)] transition-colors"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ── Loading skeleton ── */}
      {loading && !result && (
        <section className="mt-8 space-y-4" aria-live="polite" aria-busy="true">
          <div className="animate-pulse rounded-2xl border border-[color:var(--border)] bg-[var(--bg-panel)] p-5 shadow-2xl sm:p-6">
            <div className="h-4 w-40 rounded bg-[color:var(--border-bright)]" />
            <div className="mt-3 h-8 w-2/3 rounded bg-[color:var(--border-bright)]" />
            <div className="mt-2 h-4 w-1/2 rounded bg-[color:var(--border-bright)]" />
            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              <div className="h-16 rounded-2xl bg-[color:var(--border-bright)]" />
              <div className="h-16 rounded-2xl bg-[color:var(--border-bright)]" />
              <div className="h-16 rounded-2xl bg-[color:var(--border-bright)]" />
            </div>
          </div>
          <div className="animate-pulse rounded-2xl border border-[color:var(--border)] bg-[var(--bg-panel)] p-5 shadow-2xl sm:p-6">
            <div className="h-5 w-56 rounded bg-[color:var(--border-bright)]" />
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <div className="h-24 rounded-xl bg-[color:var(--border-bright)]" />
              <div className="h-24 rounded-xl bg-[color:var(--border-bright)]" />
              <div className="h-24 rounded-xl bg-[color:var(--border-bright)]" />
              <div className="h-24 rounded-xl bg-[color:var(--border-bright)]" />
            </div>
          </div>
        </section>
      )}

      {/* ── FAQ (idle state only) ── */}
      {!result && !loading && (
        <PageQASection
          items={ANALYZE_FAQ}
          heading="Understanding AI visibility audits"
          className="mt-6"
        />
      )}
    </div>
  );
}

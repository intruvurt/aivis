// client/src/views/ReportsPage.tsx
import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { UrlInputWithPaste } from '../components/ui/UrlInputWithPaste';
import { motion } from 'framer-motion';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import Spinner from '../components/Spinner';
import AnalyzeCognitionView from './AnalyzeCognitionView';
import {
  FileText,
  Download,
  Calendar,
  Eye,
  Trash2,
  Share2,
  Clock,
  CheckCircle,
  AlertCircle,
  Copy,
  X,
  ExternalLink,
  Loader2,
  Check,
  Search,
  ArrowUpDown,
  Briefcase,
  Building2,
  TrendingUp,
  Wand2,
  ChevronRight,
  ChevronDown,
  Cpu,
  Sparkles,
  RefreshCw,
} from 'lucide-react';
import PlatformProofLoopCard from '../components/PlatformProofLoopCard';
import { type AnalysisResponse, type ScanEvent } from '@shared/types';

import { useAuthStore } from '../stores/authStore';
import { useAuthSessionRestore } from '../hooks/useAuthSessionRestore';
import { useAnalysisStore } from '../stores/analysisStore';
import UpgradeWall from '../components/UpgradeWall';
import FeatureInstruction, { ButtonTooltip, InfoTip } from '../components/FeatureInstruction';
import SubtlePagination from '../components/SubtlePagination';
import { API_URL, PUBLIC_APP_ORIGIN } from '../config';
import apiFetch from '../utils/api';
import { usePageMeta } from '../hooks/usePageMeta';
import {
  getScoreColor,
  getScoreChipClass,
  getScoreAccentClass,
  getScoreLabel,
} from '../utils/scoreUtils';
import { normalizePublicUrlInput } from '../utils/targetKey';
import useFeatureStatus from '../hooks/useFeatureStatus';
import { ForensicHero, ForensicStatStrip } from '../components/design/ForensicPrimitives';

const PROGRESS_SSE_RETRY_LIMIT = 6;
const PROGRESS_SSE_RETRY_BASE_MS = 400;

function createRequestId(): string {
  return `req_${new Date().getTime()}_${globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 8)}`;
}

interface Report {
  id: string;
  auditId?: string;
  name: string;
  url: string;
  score: number;
  createdAt: string;
  status: 'completed' | 'processing' | 'failed';
  type: 'full' | 'quick';
  // keep a stable pointer to the history entry
  timestamp: number;
  summary?: string;
  seoSummary?: { pass: number; warn: number; fail: number };
}

interface ApiAudit {
  id: string;
  url: string;
  visibility_score: number | string;
  summary?: string;
  seo_diagnostics?: Record<string, { status?: 'pass' | 'warn' | 'fail' }>;
  created_at: string;
}

type ReportExportFormat = 'json' | 'csv' | 'md' | 'txt' | 'pdf';
type ExportWorkflowPath = 'client' | 'workflow' | 'monitoring';

type ProgressState = {
  requestId: string | null;
  step: string;
  percent: number;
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

type TimelineEvent = {
  id: string;
  seq: number;
  timestamp: number;
  event: ScanEvent;
};

type TimelineResponse = {
  success: boolean;
  scanId: string;
  count: number;
  events: TimelineEvent[];
};

type ApiFetchOptions = Parameters<typeof apiFetch>[1];

type ReauditNarrative = {
  eyebrow: string;
  detail: string[];
  quote: string;
};

interface FixpackQueueItem {
  reportId: string;
  auditId?: string;
  url: string;
  createdAt: string;
  score: number;
  reliabilityIndex: number;
  passRate: number;
  fixpackId: string;
  fixpackLabel: string;
  expectedLiftMin: number;
  expectedLiftMax: number;
  targetGateIds: string[];
}

type TimelineTarget = {
  key: string;
  url: string;
  events: Report[];
};

type TimelineState = {
  targetKey: string;
  cursor: number;
};

type TimelineAction =
  | { type: 'sync'; targets: TimelineTarget[] }
  | { type: 'set-target'; targetKey: string; maxCursor: number }
  | { type: 'set-cursor'; cursor: number; maxCursor: number };

function clampCursor(value: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  if (max <= 0) return 0;
  return Math.max(0, Math.min(max, Math.floor(value)));
}

function timelineReducer(state: TimelineState, action: TimelineAction): TimelineState {
  if (action.type === 'sync') {
    if (action.targets.length === 0) return { targetKey: '', cursor: 0 };
    const hasActive = action.targets.some((target) => target.key === state.targetKey);
    const targetKey = hasActive ? state.targetKey : action.targets[0].key;
    const target = action.targets.find((item) => item.key === targetKey);
    return {
      targetKey,
      cursor: clampCursor(state.cursor, Math.max(0, (target?.events.length || 1) - 1)),
    };
  }

  if (action.type === 'set-target') {
    return {
      targetKey: action.targetKey,
      cursor: clampCursor(state.cursor, action.maxCursor),
    };
  }

  return {
    ...state,
    cursor: clampCursor(action.cursor, action.maxCursor),
  };
}

const PAGE_USE_CASES = [
  {
    icon: Briefcase,
    title: 'Manage audits',
    detail:
      'Use this page to manage active client audits, export evidence, and prep review-ready snapshots before strategy calls.',
  },
  {
    icon: Building2,
    title: 'Track performance',
    detail:
      'Use report history to show leadership score movement, operational proof, and where fixes are still required.',
  },
  {
    icon: TrendingUp,
    title: 'Progress',
    detail:
      'Consolidate repeated scans by URL to see whether the account is improving over time instead of reading isolated audits.',
  },
];

type ShareState =
  | { open: false }
  | {
      open: true;
      report: Report;
      link: string;
      shareMessage: string;
      copied: boolean;
      copyError?: boolean;
      redacted?: boolean;
      scanLabel?: string;
      expiresAt?: string;
      expirationDays?: number;
    };

function resolvePublicShareUrl(sharePath?: string, token?: string): string {
  const baseOrigin = (
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : PUBLIC_APP_ORIGIN
  ).replace(/\/$/, '');

  const fallbackPath = token
    ? `/s/observe/${encodeURIComponent(token)}?depth=2&view=ledger&ts=latest`
    : '/reports/public';
  const rawPath = String(sharePath || fallbackPath).trim();
  if (/^https?:\/\//i.test(rawPath)) return rawPath;
  const normalizedPath = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
  return `${baseOrigin}${normalizedPath}`;
}

function extractShareSlug(pathOrUrl?: string): string {
  const raw = String(pathOrUrl || '').trim();
  if (!raw) return '';
  try {
    const path = /^https?:\/\//i.test(raw) ? new URL(raw).pathname : raw;
    const parts = path.split('/').filter(Boolean);
    // /reports/public/<slug>
    if (parts[0] === 'reports' && parts[1] === 'public' && parts[2]) return parts[2];
  } catch {
    return '';
  }
  return '';
}

function buildCanonicalShareUrl(slug: string): string {
  const baseOrigin = (
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : PUBLIC_APP_ORIGIN
  ).replace(/\/$/, '');
  return `${baseOrigin}/reports/public/${encodeURIComponent(slug)}`;
}

async function writeClipboardWithFallback(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fall through to execCommand fallback
    }
  }

  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', 'true');
    area.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0;pointer-events:none';
    document.body.appendChild(area);
    area.focus();
    area.select();
    const copied = document.execCommand('copy');
    document.body.removeChild(area);
    return copied;
  } catch {
    return false;
  }
}

function formatShareExpiryLabel(expiresAt?: string): string {
  if (!expiresAt) return 'Expires based on your configured share-link policy.';
  const dt = new Date(expiresAt);
  if (Number.isNaN(dt.getTime())) return 'Expires based on your configured share-link policy.';
  const diffMs = dt.getTime() - new Date().getTime();
  if (diffMs > 60 * 60 * 24 * 365 * 5 * 1000)
    return 'Expiration: never (long-lived public snapshot link).';
  if (diffMs <= 0) return `Expired: ${dt.toLocaleString()}`;
  return `Expires: ${dt.toLocaleString()}`;
}

function filenameSafe(name: string) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

function normalizeReportUrl(input: string | null | undefined): string {
  if (!input) return '';
  const trimmed = input.trim();
  if (!trimmed) return '';
  return trimmed.match(/^https?:\/\//i) ? trimmed : `https://${trimmed}`;
}

function isPlaceholderAuditUrl(input: string | null | undefined): boolean {
  const normalized = normalizeReportUrl(input);
  if (!normalized) return true;

  const isPlaceholderHost = (host: string): boolean => {
    const clean = host.toLowerCase().replace(/\.+$/, '');
    return clean === 'example' || clean === 'localhost' || /(^|\.)example\.[a-z]{2,}$/.test(clean);
  };

  try {
    const host = new URL(normalized).hostname.toLowerCase();
    return isPlaceholderHost(host);
  } catch {
    const raw = String(input || '')
      .trim()
      .toLowerCase();
    return raw === 'example' || /^www\./.test(raw) || /(^|\.)example\.[a-z]{2,}$/.test(raw);
  }
}

function formatDate(dateStr: string): string {
  const date = new Date(dateStr);
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatTime(dateStr: string): string {
  const date = new Date(dateStr);
  return date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
}

function getReportEntityContext(report: Pick<Report, 'name' | 'url' | 'score' | 'createdAt'>): {
  entity: string;
  host: string;
  band: string;
  action: string;
  analyzedOn: string;
} {
  const host = (() => {
    try {
      return new URL(normalizeReportUrl(report.url)).hostname;
    } catch {
      return report.url;
    }
  })();

  const entity = report.name.replace(/\s+analysis$/i, '').trim() || host;
  const score = Number(report.score || 0);
  const band =
    score >= 75 ? 'strong' : score >= 50 ? 'moderate' : score >= 25 ? 'weak' : 'critical';
  const action =
    score >= 75
      ? 'maintain current structure and monitor drift weekly'
      : score >= 50
        ? 'prioritize citation blockers and tighten entity/schema consistency'
        : 'run fixes first before distribution';

  return {
    entity,
    host,
    band,
    action,
    analyzedOn: `${formatDate(report.createdAt)} ${formatTime(report.createdAt)}`,
  };
}

function buildAuditShareMessage(
  report: Pick<Report, 'name' | 'url' | 'score' | 'createdAt'>
): string {
  const context = getReportEntityContext(report);
  return [
    `AiVIS Cite Ledger — AI Citation Readiness Audit`,
    `${context.entity} (${context.host})`,
    `Visibility score: ${report.score}/100 (${context.band})`,
    `Analyzed: ${context.analyzedOn}`,
    `Recommended next step: ${context.action}.`,
  ].join('\n');
}

function attachEntityShareContext(
  shareLink: string,
  report: Pick<Report, 'name' | 'url' | 'score'>
): string {
  if (!shareLink) return shareLink;
  try {
    const parsed = new URL(shareLink);
    const context = getReportEntityContext({
      ...report,
      createdAt: new Date().toISOString(),
    } as Pick<Report, 'name' | 'url' | 'score' | 'createdAt'>);
    parsed.searchParams.set('entity', context.entity.toLowerCase().replace(/\s+/g, '-'));
    parsed.searchParams.set('host', context.host);
    return parsed.toString();
  } catch {
    return shareLink;
  }
}

function buildReportTargetKey(input: string | null | undefined): string {
  if (!input) return '';
  const raw = input.trim();
  if (!raw) return '';
  if (raw.startsWith('upload://')) return raw.toLowerCase();

  const normalized = normalizeReportUrl(raw);
  if (!normalized) return '';

  try {
    const parsed = new URL(normalized);
    const pathname = parsed.pathname.replace(/\/+$/, '') || '/';
    return `${parsed.protocol}//${parsed.hostname.toLowerCase()}${pathname}${parsed.search}`;
  } catch {
    return normalized.toLowerCase();
  }
}

function formatScanLabel(scanNumber: number): string {
  return `Audit #${Math.max(1, scanNumber)}`;
}

function formatDelta(value: number): string {
  if (!Number.isFinite(value) || value === 0) return '0';
  return value > 0 ? `+${value}` : `${value}`;
}

function toMinuteBucket(createdAt: string): number {
  const ms = new Date(createdAt).getTime();
  if (!Number.isFinite(ms)) return 0;
  return Math.floor(ms / 60000);
}

function buildReportIdentityKey(report: Pick<Report, 'auditId' | 'url' | 'createdAt'>): string {
  if (report.auditId) return `audit:${String(report.auditId)}`;
  return `${buildReportTargetKey(report.url)}|minute:${toMinuteBucket(report.createdAt)}`;
}

function isShareExpired(expiresAt?: string): boolean {
  if (!expiresAt) return false;
  const ms = new Date(expiresAt).getTime();
  if (!Number.isFinite(ms)) return false;
  return ms <= new Date().getTime();
}

const normalizeUrl = normalizePublicUrlInput;

function validateUrl(input: string): boolean {
  try {
    const normalized = normalizeUrl(input);
    const urlObj = new URL(normalized);
    const host = urlObj.hostname.toLowerCase();

    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }

    return !!host && host.replace(/\.+$/, '').length > 0;
  } catch {
    return false;
  }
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

function getReauditNarrative(step: string, url: string): ReauditNarrative {
  const hostname = (() => {
    try {
      return new URL(normalizeUrl(url)).hostname;
    } catch {
      return url;
    }
  })();

  const normalized = (step || 'starting').toLowerCase();

  if (normalized.includes('dns')) {
    return {
      eyebrow: 'Target resolution',
      detail: [
        `Resolving canonical host for ${hostname}.`,
        'Establishing the crawl target and request lineage.',
        'Preparing the evidence envelope for a fresh citation-readiness pass.',
      ],
      quote:
        'Machine note: the robots are checking the address before they judge the architecture.',
    };
  }
  if (normalized.includes('crawl') || normalized.includes('fetch')) {
    return {
      eyebrow: 'Rendered page capture',
      detail: [
        'Fetching live HTML, metadata, and visible copy exactly as the page serves it.',
        'Capturing extraction surfaces that answer engines can actually observe.',
        'Separating render truth from marketing self-belief.',
      ],
      quote:
        'If the page only makes sense to humans after three coffees, the crawler files a complaint.',
    };
  }
  if (normalized.includes('extract')) {
    return {
      eyebrow: 'Evidence extraction',
      detail: [
        'Parsing headings, claims, structured fragments, and trust-bearing copy.',
        'Linking findings to machine-readable evidence so the verdict stays auditable.',
        'Measuring whether the page reads like proof or like vibes in a blazer.',
      ],
      quote:
        'Citation eligibility begins when the answer engine can point to something more concrete than “trust us”.',
    };
  }
  if (normalized.includes('schema')) {
    return {
      eyebrow: 'Entity and schema verification',
      detail: [
        'Checking JSON-LD depth, entity coherence, and schema-to-copy alignment.',
        'Looking for contradictions between visible claims and machine markup.',
        'Estimating whether AI retrieval can resolve who you are without improvising.',
      ],
      quote: 'When schema and copy disagree, the model treats both like suspicious witnesses.',
    };
  }
  if (normalized.includes('technical')) {
    return {
      eyebrow: 'Technical SEO and trust scoring',
      detail: [
        'Reviewing canonical signals, crawl accessibility, and answer-engine legibility.',
        'Inspecting transport and structural trust markers that influence citation confidence.',
        'Quantifying whether the page is dependable enough to quote back in an answer.',
      ],
      quote: 'AI search loves confidence, but only when the infrastructure earned it.',
    };
  }
  if (normalized.includes('security')) {
    return {
      eyebrow: 'Risk and integrity pass',
      detail: [
        'Scanning for trust-eroding signals that weaken answer-engine willingness to cite.',
        'Checking whether delivery conditions undermine credibility or reliability.',
        'Adding integrity context to the final visibility verdict.',
      ],
      quote: 'Nothing says “do not cite me” quite like a page that looks structurally haunted.',
    };
  }
  if (normalized.includes('ai1')) {
    return {
      eyebrow: 'Primary model reasoning',
      detail: [
        'Running the first-pass interpretability and citation-readiness evaluation.',
        'Scoring whether the page can survive summarization without losing meaning.',
        'Testing if your proof surfaces are extractable enough to enter the answer layer.',
      ],
      quote:
        'This is the moment the model decides whether your page is evidence or decorative confidence.',
    };
  }
  if (normalized.includes('ai2')) {
    return {
      eyebrow: 'Peer critique and contradiction hunt',
      detail: [
        'Running a second reasoning pass to challenge weak assumptions.',
        'Searching for missed blockers, unstable claims, and overconfident conclusions.',
        'Tightening score confidence before anything reaches the report ledger.',
      ],
      quote:
        'A second model is asking, “sure, but can we prove that without embarrassing ourselves?”',
    };
  }
  if (normalized.includes('ai3')) {
    return {
      eyebrow: 'Validation gate',
      detail: [
        'Reconciling evidence-backed claims with citation and visibility thresholds.',
        'Finalizing whether blockers are real, downgraded, or merely suspicious.',
        'Locking the result so the report reflects traceable truth instead of narrative drift.',
      ],
      quote: 'Validation is where optimistic copy meets a very unimpressed ledger.',
    };
  }
  if (normalized.includes('compile') || normalized.includes('final')) {
    return {
      eyebrow: 'Report assembly',
      detail: [
        'Compiling category scores, evidence-backed blockers, and fix order.',
        'Preparing the live report view with citation and extractability context.',
        'Packaging the delta-ready result so you can verify whether fixes moved the needle.',
      ],
      quote:
        'The scorecard is being welded together so no one can accuse it of being dashboard theater.',
    };
  }
  if (normalized.includes('complete')) {
    return {
      eyebrow: 'Fresh audit ready',
      detail: [
        'The re-audit is complete and the latest evidence is now available.',
        'Historical reports have been refreshed so you can compare movement immediately.',
        'Use the result view below or close the overlay to inspect the updated report list.',
      ],
      quote:
        'If the score moved, it moved because the page changed or the evidence did. That is the whole point.',
    };
  }

  return {
    eyebrow: 'Preparing re-audit',
    detail: [
      'Initializing the direct re-audit runner from Reports.',
      'Opening the live progress stream and timeline feed.',
      'Keeping the user in context while the audit engine works.',
    ],
    quote: 'No detour to the input screen. The reports page already knows what should be audited.',
  };
}

export default function ReportsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { token, isAuthenticated, logout, user } = useAuthStore();
  const { isHydrated, isRestoring } = useAuthSessionRestore({ enabled: true, autoRun: true });
  const { history, removeFromHistory } = useAnalysisStore();

  // Read ?audit=<id> param from notification deep-links
  const highlightAuditId = searchParams.get('audit') || undefined;

  usePageMeta({
    title: 'Your AI Visibility Reports & Score History',
    description:
      'Track how AI sees your pages over time. Compare CITE LEDGER scores, review what AI understands and misses, and share evidence-backed citation readiness reports.',
    path: '/reports',
  });

  const hasAccess = isAuthenticated;
  const { status: featureStatus } = useFeatureStatus();
  const canRunFixpack = Boolean(featureStatus?.capabilities?.hasAutoFixPR);
  const canExportReports = Boolean(featureStatus?.capabilities?.hasExports);
  const canUseQueuedExports = Boolean(
    featureStatus?.capabilities?.hasScheduledRescans ||
    featureStatus?.capabilities?.hasPriorityQueue
  );

  const [filter, setFilter] = useState<'all' | 'completed' | 'processing'>('all');
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [exportModalReport, setExportModalReport] = useState<Report | null>(null);
  const [exportWorkflowPath, setExportWorkflowPath] = useState<ExportWorkflowPath>('client');
  const [queuedExportFormats, setQueuedExportFormats] = useState<ReportExportFormat[]>([
    'pdf',
    'csv',
  ]);
  const [queuedExportCadence, setQueuedExportCadence] = useState<'manual' | 'daily' | 'weekly'>(
    'daily'
  );
  const [queuedExportDestination, setQueuedExportDestination] = useState<'download' | 'webhook'>(
    'download'
  );
  const [queuedExportWebhookUrl, setQueuedExportWebhookUrl] = useState('');
  const [creatingExportJob, setCreatingExportJob] = useState(false);
  const [sharingId, setSharingId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'score-desc' | 'score-asc'>('newest');
  const [scoreRange, setScoreRange] = useState<'all' | 'critical' | 'low' | 'medium' | 'high'>(
    'all'
  );
  const [reportPage, setReportPage] = useState(1);
  const [consolidateByUrl, setConsolidateByUrl] = useState(true);
  const [share, setShare] = useState<ShareState>({ open: false });
  const [shareExpiryDays] = useState<number>(30);
  const [apiAudits, setApiAudits] = useState<ApiAudit[]>([]);
  const [apiAuditsTotal, setApiAuditsTotal] = useState<number | null>(null);
  const [auditsAccessDenied, setAuditsAccessDenied] = useState(false);
  const [auditResultsByAuditId, setAuditResultsByAuditId] = useState<
    Record<string, AnalysisResponse | null>
  >({});
  // fixpack_status keyed by `${auditId}:${fixpackId}` → 'open' | 'in-progress' | 'validated'
  const [fixpackStatuses, setFixpackStatuses] = useState<Record<string, string>>({});
  const fixpackFetchedAuditIds = useRef(new Set<string>());
  const auditDetailsInFlight = useRef(new Set<string>());
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [compareTargetKey, setCompareTargetKey] = useState('');
  const [baselineReportId, setBaselineReportId] = useState('');
  const [comparisonReportId, setComparisonReportId] = useState('');
  const [reauditTarget, setReauditTarget] = useState<Report | null>(null);
  const [reauditLoading, setReauditLoading] = useState(false);
  const [reauditResult, setReauditResult] = useState<AnalysisResponse | null>(null);
  const [reauditError, setReauditError] = useState<string | null>(null);
  const [reauditProgress, setReauditProgress] = useState<ProgressState>({
    requestId: null,
    step: 'idle',
    percent: 0,
  });
  const [reauditProgressPercent, setReauditProgressPercent] = useState(0);
  const [reauditTimelineEvents, setReauditTimelineEvents] = useState<TimelineEvent[]>([]);
  const reauditAbortControllerRef = useRef<AbortController | null>(null);
  const reauditProgressSourceRef = useRef<EventSource | null>(null);
  const reauditProgressRetryTimeoutRef = useRef<number | null>(null);
  const reauditProgressRetryCountRef = useRef(0);
  const reauditLatestTimelineSeqRef = useRef<number>(-1);
  const reauditSseAliveRef = useRef(false);

  // Auth guard
  useEffect(() => {
    if (!isHydrated || isRestoring) return;
    if (!isAuthenticated) {
      logout();
      navigate('/auth?mode=signin');
    }
  }, [isHydrated, isRestoring, isAuthenticated, logout, navigate]);

  useEffect(() => {
    if (!isAuthenticated) return;

    let cancelled = false;

    const fetchAudits = async () => {
      try {
        const response = await apiFetch(`${API_URL}/api/audits?limit=100`);
        if (!response.ok) {
          if (!cancelled) {
            setAuditsAccessDenied(response.status === 403);
          }
          return;
        }

        const payload = (await response.json().catch(() => null)) as {
          audits?: ApiAudit[];
          total?: number;
        } | null;
        const audits = Array.isArray(payload?.audits) ? payload!.audits : [];
        if (!cancelled) {
          setAuditsAccessDenied(false);
          setApiAudits(audits);
          setApiAuditsTotal(
            Number.isFinite(Number(payload?.total)) ? Number(payload?.total) : audits.length
          );
        }
      } catch {
        if (!cancelled) {
          setAuditsAccessDenied(false);
          setApiAudits([]);
          setApiAuditsTotal(null);
        }
      }
    };

    fetchAudits();
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated]);

  useEffect(() => {
    if (!reauditLoading) {
      setReauditProgressPercent(reauditProgress.percent);
      return;
    }

    let rafId = 0;
    let current = reauditProgressPercent;
    const target = Math.max(0, Math.min(100, reauditProgress.percent));

    const animate = () => {
      const delta = target - current;
      if (Math.abs(delta) < 0.2) {
        setReauditProgressPercent(target);
        return;
      }
      current += delta * 0.18;
      setReauditProgressPercent(current);
      rafId = window.requestAnimationFrame(animate);
    };

    rafId = window.requestAnimationFrame(animate);
    return () => window.cancelAnimationFrame(rafId);
  }, [reauditLoading, reauditProgress.percent, reauditProgressPercent]);

  useEffect(() => {
    return () => {
      try {
        reauditAbortControllerRef.current?.abort();
      } catch {
        // no-op
      }
      try {
        reauditProgressSourceRef.current?.close();
      } catch {
        // no-op
      }
    };
  }, []);

  const localReports: Report[] = useMemo(() => {
    return history
      .filter((entry) => entry?.url && !isPlaceholderAuditUrl(entry.url))
      .map((entry, idx) => {
        const domain = (() => {
          try {
            return entry.url ? new URL(entry.url).hostname : 'Unknown';
          } catch {
            return entry.url || 'Unknown';
          }
        })();

        const score = entry?.result?.visibility_score ?? 0;
        const createdAt = entry?.result?.analyzed_at || new Date(entry.timestamp).toISOString();
        const seo = entry?.result?.seo_diagnostics as unknown as
          | Record<string, { status?: 'pass' | 'warn' | 'fail' }>
          | undefined;
        const seoSummary: Report['seoSummary'] =
          seo && typeof seo === 'object'
            ? Object.values(seo).reduce(
                (acc: { pass: number; warn: number; fail: number }, item: any) => {
                  if (item?.status === 'pass') acc.pass += 1;
                  else if (item?.status === 'warn') acc.warn += 1;
                  else if (item?.status === 'fail') acc.fail += 1;
                  return acc;
                },
                { pass: 0, warn: 0, fail: 0 }
              )
            : undefined;

        return {
          id: `analysis_${idx}_${entry.timestamp}`,
          auditId: entry.result?.audit_id,
          name: `${domain} Analysis`,
          url: entry.url || '',
          score,
          createdAt,
          status: 'completed',
          type: 'full',
          timestamp: entry.timestamp,
          summary: entry?.result?.summary,
          seoSummary,
        };
      });
  }, [history]);

  const remoteReports: Report[] = useMemo(() => {
    return apiAudits
      .filter((audit) => audit?.url && !isPlaceholderAuditUrl(audit.url))
      .map((audit, idx) => {
        const domain = (() => {
          try {
            return audit.url ? new URL(audit.url).hostname : 'Unknown';
          } catch {
            return audit.url || 'Unknown';
          }
        })();

        const score = Number(audit.visibility_score || 0);
        const createdAt = audit.created_at || '1970-01-01T00:00:00.000Z';
        const parsedTimestamp = new Date(createdAt).getTime();
        const timestamp = Number.isFinite(parsedTimestamp) ? parsedTimestamp : idx;
        const seo = audit.seo_diagnostics;
        const seoSummary: Report['seoSummary'] =
          seo && typeof seo === 'object'
            ? Object.values(seo).reduce(
                (acc: { pass: number; warn: number; fail: number }, item: any) => {
                  if (item?.status === 'pass') acc.pass += 1;
                  else if (item?.status === 'warn') acc.warn += 1;
                  else if (item?.status === 'fail') acc.fail += 1;
                  return acc;
                },
                { pass: 0, warn: 0, fail: 0 }
              )
            : undefined;

        return {
          id: `audit_${audit.id}`,
          auditId: audit.id,
          name: `${domain} Analysis`,
          url: audit.url || '',
          score,
          createdAt,
          status: 'completed',
          type: 'full',
          timestamp,
          summary: audit.summary,
          seoSummary,
        };
      });
  }, [apiAudits]);

  // History merge contract:
  // - remoteReports (/api/audits) are canonical server truth and are always preferred.
  // - localReports (useAnalysisStore().history) are local-only client memory; they fill
  //   gaps where the server snapshot doesn't exist yet (e.g. immediately after a new scan).
  // - Dedup key: prefer canonical audit id, else normalized URL + minute bucket.
  //   This absorbs timestamp drift between local and server snapshots.
  const reports: Report[] = useMemo(() => {
    const merged = [...remoteReports];
    const seen = new Set(remoteReports.map((report) => buildReportIdentityKey(report)));

    for (const report of localReports) {
      const key = buildReportIdentityKey(report);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(report);
    }

    return merged;
  }, [remoteReports, localReports]);

  const timelineTargets = useMemo(() => {
    const grouped = new Map<string, Report[]>();

    reports.forEach((report) => {
      if (report.status !== 'completed') return;
      const key = buildReportTargetKey(report.url);
      const list = grouped.get(key) || [];
      list.push(report);
      grouped.set(key, list);
    });

    return Array.from(grouped.entries())
      .map(([key, events]) => ({
        key,
        url: events[0]?.url || '',
        events: [...events].sort((left, right) => left.timestamp - right.timestamp),
      }))
      .filter((target) => target.events.length > 0)
      .sort((left, right) => {
        const leftLatest = left.events[left.events.length - 1]?.timestamp || 0;
        const rightLatest = right.events[right.events.length - 1]?.timestamp || 0;
        return rightLatest - leftLatest;
      });
  }, [reports]);

  const [timelineState, dispatchTimeline] = useReducer(timelineReducer, {
    targetKey: '',
    cursor: 0,
  });

  useEffect(() => {
    dispatchTimeline({ type: 'sync', targets: timelineTargets });
  }, [timelineTargets]);

  const activeTimelineTarget = useMemo(
    () => timelineTargets.find((target) => target.key === timelineState.targetKey) || null,
    [timelineTargets, timelineState.targetKey]
  );

  const timelineEvents = activeTimelineTarget?.events || [];
  const timelineCursor = clampCursor(timelineState.cursor, Math.max(0, timelineEvents.length - 1));
  const timelineCursorReport = timelineEvents[timelineCursor] || null;
  const timelinePreviousReport = timelineCursor > 0 ? timelineEvents[timelineCursor - 1] : null;

  useEffect(() => {
    if (!isAuthenticated || !hasAccess) return;

    const candidateAuditIds = reports
      .filter((report) => report.status === 'completed' && report.auditId)
      .sort((left, right) => right.timestamp - left.timestamp)
      .slice(0, 12)
      .map((report) => String(report.auditId));

    const missingAuditIds = candidateAuditIds.filter(
      (auditId) => !(auditId in auditResultsByAuditId) && !auditDetailsInFlight.current.has(auditId)
    );
    if (missingAuditIds.length === 0) return;

    missingAuditIds.forEach((auditId) => auditDetailsInFlight.current.add(auditId));

    let cancelled = false;

    const fetchAuditDetails = async () => {
      const entries = await Promise.all(
        missingAuditIds.map(async (auditId) => {
          try {
            const response = await apiFetch(`${API_URL}/api/audits/${auditId}`);
            if (!response.ok) return [auditId, null] as const;

            const payload = (await response.json().catch(() => null)) as {
              audit?: any;
              result?: any;
            } | null;
            const audit = payload?.audit ?? payload;
            const parsedResult =
              typeof audit?.result === 'string'
                ? (() => {
                    try {
                      return JSON.parse(audit.result) as AnalysisResponse;
                    } catch {
                      return null;
                    }
                  })()
                : (audit?.result as AnalysisResponse | null);

            return [
              auditId,
              parsedResult && typeof parsedResult === 'object' ? parsedResult : null,
            ] as const;
          } catch {
            return [auditId, null] as const;
          } finally {
            auditDetailsInFlight.current.delete(auditId);
          }
        })
      );

      if (cancelled) return;
      setAuditResultsByAuditId((current) => {
        const next = { ...current };
        entries.forEach(([auditId, result]) => {
          next[auditId] = result;
        });
        return next;
      });
    };

    fetchAuditDetails();
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, hasAccess, reports, auditResultsByAuditId]);

  // Auto-scroll to a specific audit when navigating from notification deep-link
  const scrolledToHighlightRef = useRef(false);
  useEffect(() => {
    if (!highlightAuditId || scrolledToHighlightRef.current) return;
    const el = document.getElementById(`report-${highlightAuditId}`);
    if (el) {
      scrolledToHighlightRef.current = true;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.add('ring-2', 'ring-[color:var(--accent-border-strong)]');
      setTimeout(
        () => el.classList.remove('ring-2', 'ring-[color:var(--accent-border-strong)]'),
        4000
      );
      // Clean up the query param so refreshing doesn't re-highlight
      searchParams.delete('audit');
      setSearchParams(searchParams, { replace: true });
    }
  }, [highlightAuditId, reports, searchParams, setSearchParams]);

  const filteredReports = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = reports
      .filter((r) => {
        if (filter === 'all') return true;
        return r.status === filter;
      })
      .filter((r) => {
        if (!q) return true;
        return r.name.toLowerCase().includes(q) || r.url.toLowerCase().includes(q);
      })
      .filter((r) => {
        if (scoreRange === 'all') return true;
        const s = r.score ?? 0;
        if (scoreRange === 'critical') return s >= 0 && s < 25;
        if (scoreRange === 'low') return s >= 25 && s < 50;
        if (scoreRange === 'medium') return s >= 50 && s < 75;
        return s >= 75; // "high"
      });

    return list.sort((a, b) => {
      if (sortBy === 'newest')
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      if (sortBy === 'oldest')
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      if (sortBy === 'score-desc') return (b.score || 0) - (a.score || 0);
      return (a.score || 0) - (b.score || 0);
    });
  }, [reports, filter, searchQuery, sortBy, scoreRange]);

  const refreshRemoteAudits = useCallback(async () => {
    try {
      const response = await apiFetch(`${API_URL}/api/audits?limit=100`);
      if (!response.ok) {
        setAuditsAccessDenied(response.status === 403);
        return;
      }

      const payload = (await response.json().catch(() => null)) as {
        audits?: ApiAudit[];
        total?: number;
      } | null;
      const audits = Array.isArray(payload?.audits) ? payload!.audits : [];

      setAuditsAccessDenied(false);
      setApiAudits(audits);
      setApiAuditsTotal(
        Number.isFinite(Number(payload?.total)) ? Number(payload?.total) : audits.length
      );
    } catch {
      setAuditsAccessDenied(false);
      setApiAudits([]);
      setApiAuditsTotal(null);
    }
  }, []);

  function closeReauditProgressStream() {
    if (reauditProgressRetryTimeoutRef.current !== null) {
      window.clearTimeout(reauditProgressRetryTimeoutRef.current);
      reauditProgressRetryTimeoutRef.current = null;
    }
    reauditProgressRetryCountRef.current = 0;
    reauditSseAliveRef.current = false;
    try {
      reauditProgressSourceRef.current?.close();
    } catch {
      // no-op
    }
    reauditProgressSourceRef.current = null;
  }

  function scheduleReauditProgressStreamRetry(requestId: string) {
    if (reauditProgressRetryCountRef.current >= PROGRESS_SSE_RETRY_LIMIT) {
      setReauditProgress((prev) =>
        prev.step === 'complete' ? prev : { ...prev, step: 'processing' }
      );
      return;
    }

    if (reauditProgressRetryTimeoutRef.current !== null) {
      window.clearTimeout(reauditProgressRetryTimeoutRef.current);
    }

    reauditProgressRetryCountRef.current += 1;
    const retryDelayMs = Math.min(
      2400,
      PROGRESS_SSE_RETRY_BASE_MS * reauditProgressRetryCountRef.current
    );

    reauditProgressRetryTimeoutRef.current = window.setTimeout(() => {
      reauditProgressRetryTimeoutRef.current = null;
      openReauditProgressStream(requestId, true);
    }, retryDelayMs);
  }

  function openReauditProgressStream(requestId: string, isRetry = false) {
    if (reauditProgressRetryTimeoutRef.current !== null) {
      window.clearTimeout(reauditProgressRetryTimeoutRef.current);
      reauditProgressRetryTimeoutRef.current = null;
    }
    if (!isRetry) {
      reauditProgressRetryCountRef.current = 0;
      reauditSseAliveRef.current = false;
    }
    try {
      reauditProgressSourceRef.current?.close();
    } catch {
      // no-op
    }

    const sseUrl = new URL(
      `${API_URL}/api/audit/progress/${encodeURIComponent(requestId)}`,
      window.location.origin
    );
    if (token) sseUrl.searchParams.set('authToken', token);
    const source = new EventSource(sseUrl.toString(), { withCredentials: true });
    reauditProgressSourceRef.current = source;
    source.onopen = () => {
      reauditProgressRetryCountRef.current = 0;
    };

    source.onmessage = (evt) => {
      try {
        const data = JSON.parse(evt.data) as ProgressEventPayload;
        const nextStep = data.step || data.stage;
        const nextPercent = typeof data.percent === 'number' ? data.percent : data.progress;
        if (typeof nextStep === 'string' && typeof nextPercent === 'number') {
          reauditSseAliveRef.current = true;
          reauditProgressRetryCountRef.current = 0;
          setReauditProgress({
            requestId,
            step: nextStep,
            percent: Math.max(0, Math.min(100, Math.round(nextPercent))),
            artifacts: data.artifacts,
          });
        }
      } catch {
        // ignore malformed progress events
      }
    };

    source.onerror = () => {
      try {
        source.close();
      } catch {
        // no-op
      }
      if (reauditProgressSourceRef.current === source) {
        reauditProgressSourceRef.current = null;
      }
      scheduleReauditProgressStreamRetry(requestId);
    };
  }

  async function fetchWithRetry(
    requestUrl: string,
    options: ApiFetchOptions,
    retries = 0
  ): Promise<Response> {
    for (let i = 0; i <= retries; i += 1) {
      try {
        const response = await apiFetch(requestUrl, options);
        if (response.status === 429 && i < retries) {
          await new Promise<void>((resolve, reject) => {
            const timer = window.setTimeout(resolve, 1500 * (i + 1));
            const signal = (options as { signal?: AbortSignal } | undefined)?.signal;
            if (!signal) return;

            const onAbort = () => {
              window.clearTimeout(timer);
              reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
            };

            if (signal.aborted) {
              onAbort();
              return;
            }

            signal.addEventListener('abort', onAbort, { once: true });
          });
          continue;
        }

        return response;
      } catch (err: unknown) {
        if ((err as { name?: string } | undefined)?.name === 'AbortError') throw err;
        if (i === retries) throw err;

        await new Promise<void>((resolve, reject) => {
          const timer = window.setTimeout(resolve, 1500 * (i + 1));
          const signal = (options as { signal?: AbortSignal } | undefined)?.signal;
          if (!signal) return;

          const onAbort = () => {
            window.clearTimeout(timer);
            reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
          };

          if (signal.aborted) {
            onAbort();
            return;
          }

          signal.addEventListener('abort', onAbort, { once: true });
        });
      }
    }

    throw new Error('Max retries exceeded');
  }

  const resetReauditOverlay = useCallback(() => {
    try {
      reauditAbortControllerRef.current?.abort();
    } catch {
      // no-op
    }
    closeReauditProgressStream();
    reauditSseAliveRef.current = false;
    reauditLatestTimelineSeqRef.current = -1;
    setReauditTarget(null);
    setReauditLoading(false);
    setReauditResult(null);
    setReauditError(null);
    setReauditTimelineEvents([]);
    setReauditProgress({ requestId: null, step: 'idle', percent: 0 });
    setReauditProgressPercent(0);
  }, []);

  const startDirectReaudit = useCallback(
    async (report: Report) => {
      const trimmedUrl = report.url.trim();
      if (!trimmedUrl || !validateUrl(trimmedUrl)) {
        toast.error('This report does not have a valid public URL to re-audit.');
        return;
      }

      if (reauditAbortControllerRef.current) reauditAbortControllerRef.current.abort();
      reauditAbortControllerRef.current = new AbortController();
      const abortSignal = reauditAbortControllerRef.current.signal;
      const HARD_TIMEOUT_MS = 300_000;
      const timeoutId = window.setTimeout(() => {
        reauditAbortControllerRef.current?.abort();
      }, HARD_TIMEOUT_MS);

      try {
        const normalizedUrl = normalizeUrl(trimmedUrl);
        setReauditTarget(report);
        setReauditLoading(true);
        setReauditResult(null);
        setReauditError(null);
        setReauditTimelineEvents([]);
        reauditLatestTimelineSeqRef.current = -1;
        reauditSseAliveRef.current = false;

        const requestId = createRequestId();
        setReauditProgress({ requestId, step: 'starting', percent: 0 });
        openReauditProgressStream(requestId);

        const response = await fetchWithRetry(
          `${API_URL}/api/analyze`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            body: JSON.stringify({ url: normalizedUrl, forceRefresh: true, requestId }),
            timeoutMs: HARD_TIMEOUT_MS,
            signal: abortSignal,
          },
          0
        );

        if (response.status === 401) {
          closeReauditProgressStream();
          logout();
          navigate('/auth?mode=signin');
          return;
        }

        if (!response.ok) {
          closeReauditProgressStream();
          const errorData = await sanitizeResponseJson<Record<string, unknown>>(response).catch(
            () => ({})
          );
          const code = String((errorData as Record<string, unknown>).code || '');
          const message = String((errorData as Record<string, unknown>).error || '');

          if (code === 'USAGE_LIMIT_REACHED') {
            throw new Error(message || 'Usage limit reached for your current tier.');
          }
          if (code === 'INVALID_URL') {
            throw new Error(message || 'Invalid URL format');
          }
          if (code === 'SCRAPE_FAILED') {
            throw new Error(message || 'Unable to access website. Check the URL and try again.');
          }
          if (code === 'TIMEOUT_ERROR') {
            throw new Error(message || 'Website took too long to respond. Please try again.');
          }
          if (response.status === 429) {
            throw new Error(message || 'Rate limit exceeded. Please wait a moment and try again.');
          }
          if (response.status >= 500) {
            throw new Error(message || 'Server error occurred. Please try again in a moment.');
          }

          throw new Error(
            message || `Analysis failed with status ${response.status}. Please try again.`
          );
        }

        const data = await sanitizeResponseJson<AnalysisResponse>(response);
        setReauditResult(data);
        setReauditProgress((prev) => ({ ...prev, step: 'complete', percent: 100 }));
        setReauditError(null);
        await refreshRemoteAudits();

        if (data.audit_id) {
          scrolledToHighlightRef.current = false;
          const nextParams = new URLSearchParams(searchParams);
          nextParams.set('audit', data.audit_id);
          setSearchParams(nextParams, { replace: true });
        }

        toast.success('Fresh audit complete. The reports list has been updated.');
      } catch (err: unknown) {
        closeReauditProgressStream();
        const message =
          (err as { name?: string; message?: string } | undefined)?.name === 'AbortError'
            ? 'Re-audit timed out. The page may be slow or the models are busy. Try again.'
            : (err as { message?: string } | undefined)?.message ||
              'Re-audit failed. Please try again.';
        setReauditError(message);
        toast.error(message);
      } finally {
        window.clearTimeout(timeoutId);
        closeReauditProgressStream();
        setReauditLoading(false);
      }
    },
    [logout, navigate, refreshRemoteAudits, searchParams, setSearchParams]
  );

  useEffect(() => {
    const scanId = reauditResult?.timeline_scan_id || reauditProgress.requestId;
    if (!scanId) return;
    if (!reauditLoading && !reauditResult) return;

    let cancelled = false;

    const syncTimeline = async () => {
      try {
        const response = await apiFetch(
          `${API_URL}/api/analyze/timeline/${encodeURIComponent(scanId)}?limit=300`
        );
        if (!response.ok) return;

        const payload = await sanitizeResponseJson<TimelineResponse>(response);
        if (cancelled || !Array.isArray(payload.events)) return;

        setReauditTimelineEvents((prev) => {
          const prevLastSeq = prev[prev.length - 1]?.seq ?? -1;
          const nextLastSeq = payload.events[payload.events.length - 1]?.seq ?? -1;
          if (prev.length === payload.events.length && prevLastSeq === nextLastSeq) {
            return prev;
          }
          return payload.events;
        });

        const latestStageEvent = [...payload.events]
          .reverse()
          .find((entry) => entry.event.type === 'PIPELINE_STAGE');
        const latestSeq = payload.events[payload.events.length - 1]?.seq ?? -1;
        if (latestSeq > reauditLatestTimelineSeqRef.current) {
          reauditLatestTimelineSeqRef.current = latestSeq;
        }

        if (reauditLoading && latestStageEvent?.event.type === 'PIPELINE_STAGE') {
          const stage = latestStageEvent.event.stage;
          const stageToProgress: Record<string, { step: string; percent: number }> = {
            ingesting: { step: 'crawl', percent: 12 },
            chunking: { step: 'extract', percent: 26 },
            chunked: { step: 'extract', percent: 48 },
            embedding: { step: 'ai1', percent: 56 },
            entity_resolving: { step: 'schema', percent: 18 },
            entity_resolved: { step: 'schema', percent: 40 },
            claim_writing: { step: 'ai2', percent: 64 },
            edge_building: { step: 'technical', percent: 70 },
            edge_generation: { step: 'technical', percent: 70 },
            scoring: { step: 'technical', percent: 78 },
            ingestion_complete: { step: 'finalize', percent: 92 },
            complete: { step: 'complete', percent: 100 },
            ingestion_failed: { step: 'timeout', percent: 96 },
            error: { step: 'timeout', percent: 96 },
          };
          const mapped = stageToProgress[String(stage)] || { step: 'starting', percent: 0 };

          reauditSseAliveRef.current = true;
          setReauditProgress((prev) => ({
            requestId: prev.requestId || scanId,
            step:
              mapped.percent >= prev.percent || prev.step === 'starting' ? mapped.step : prev.step,
            percent: Math.max(prev.percent, mapped.percent),
          }));
        }
      } catch {
        // best-effort timeline sync only
      }
    };

    void syncTimeline();

    if (!reauditLoading) {
      return () => {
        cancelled = true;
      };
    }

    const intervalId = window.setInterval(() => {
      void syncTimeline();
    }, 1200);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [reauditLoading, reauditProgress.requestId, reauditResult]);

  useEffect(() => {
    if (!reauditLoading) return;

    const fallbackSchedule: Array<{ step: string; pct: number }> = [
      { step: 'dns', pct: 5 },
      { step: 'crawl', pct: 15 },
      { step: 'extract', pct: 25 },
      { step: 'schema', pct: 35 },
      { step: 'technical', pct: 38 },
      { step: 'security', pct: 42 },
      { step: 'ai1', pct: 50 },
      { step: 'ai2', pct: 60 },
      { step: 'ai3', pct: 75 },
      { step: 'compile', pct: 90 },
      { step: 'finalize', pct: 92 },
    ];

    let index = 0;
    const intervalId = window.setInterval(() => {
      if (reauditSseAliveRef.current) return;
      setReauditProgress((prev) => {
        if (prev.percent >= 92 || prev.step === 'complete') return prev;
        const target = fallbackSchedule[index];
        if (!target) return prev;
        index = Math.min(index + 1, fallbackSchedule.length - 1);
        return { ...prev, step: target.step, percent: target.pct };
      });
    }, 3000);

    return () => window.clearInterval(intervalId);
  }, [reauditLoading]);

  const reauditNarrative = useMemo(
    () =>
      getReauditNarrative(
        reauditResult ? 'complete' : reauditProgress.step,
        reauditTarget?.url || ''
      ),
    [reauditProgress.step, reauditResult, reauditTarget]
  );

  const consolidatedMetaByReportId = useMemo(() => {
    const metadata: Record<string, { scanCount: number }> = {};

    if (!consolidateByUrl) {
      // Exact duplicates (same URL + score + status) are collapsed in the list;
      // the badge reflects how many identical scans the row represents.
      const exactCounts = new Map<string, number>();
      filteredReports.forEach((report) => {
        const key = `${buildReportTargetKey(report.url)}|${report.score}|${report.status}`;
        exactCounts.set(key, (exactCounts.get(key) || 0) + 1);
      });
      filteredReports.forEach((report) => {
        const key = `${buildReportTargetKey(report.url)}|${report.score}|${report.status}`;
        metadata[report.id] = { scanCount: exactCounts.get(key) || 1 };
      });
      return metadata;
    }

    const countsByTarget = new Map<string, number>();
    filteredReports.forEach((report) => {
      const key = buildReportTargetKey(report.url);
      countsByTarget.set(key, (countsByTarget.get(key) || 0) + 1);
    });

    filteredReports.forEach((report) => {
      const key = buildReportTargetKey(report.url);
      metadata[report.id] = { scanCount: countsByTarget.get(key) || 1 };
    });

    return metadata;
  }, [filteredReports, consolidateByUrl]);

  const displayedReports = useMemo(() => {
    if (!consolidateByUrl) {
      // Even unconsolidated, collapse exact duplicates: same target URL with the
      // same score and status is the same deterministic result — repeat rows add
      // noise without information. Latest timestamp wins.
      const exact = new Map<string, Report>();
      filteredReports.forEach((report) => {
        const key = `${buildReportTargetKey(report.url)}|${report.score}|${report.status}`;
        const existing = exact.get(key);
        if (!existing || report.timestamp > existing.timestamp) {
          exact.set(key, report);
        }
      });
      return Array.from(exact.values());
    }

    // Consolidated: one row per target URL, latest scan wins regardless of
    // input ordering (history shows in the timeline view).
    const grouped = new Map<string, Report>();
    filteredReports.forEach((report) => {
      const key = buildReportTargetKey(report.url);
      const existing = grouped.get(key);
      if (!existing || report.timestamp > existing.timestamp) {
        grouped.set(key, report);
      }
    });

    return Array.from(grouped.values());
  }, [filteredReports, consolidateByUrl]);

  const cursorScopedDisplayedReports = useMemo(() => {
    if (!timelineCursorReport || !activeTimelineTarget) return displayedReports;
    return displayedReports.filter((report) => {
      const targetKey = buildReportTargetKey(report.url);
      if (targetKey !== activeTimelineTarget.key) return true;
      return report.timestamp <= timelineCursorReport.timestamp;
    });
  }, [displayedReports, activeTimelineTarget, timelineCursorReport]);

  const REPORTS_PER_PAGE = 8;
  const reportTotalPages = Math.max(
    1,
    Math.ceil(cursorScopedDisplayedReports.length / REPORTS_PER_PAGE)
  );
  const pagedReports = useMemo(() => {
    const start = (reportPage - 1) * REPORTS_PER_PAGE;
    return cursorScopedDisplayedReports.slice(start, start + REPORTS_PER_PAGE);
  }, [cursorScopedDisplayedReports, reportPage]);

  useEffect(() => {
    setReportPage(1);
  }, [filter, searchQuery, sortBy, scoreRange, consolidateByUrl, timelineCursor]);

  useEffect(() => {
    setReportPage((previous) => Math.min(previous, reportTotalPages));
  }, [reportTotalPages]);

  const compareTargets = useMemo(() => {
    const grouped = new Map<string, Report[]>();

    reports.forEach((report) => {
      if (report.status !== 'completed') return;
      const key = buildReportTargetKey(report.url);
      const current = grouped.get(key) || [];
      current.push(report);
      grouped.set(key, current);
    });

    return Array.from(grouped.entries())
      .map(([key, targetReports]) => {
        const sorted = [...targetReports].sort((left, right) => left.timestamp - right.timestamp);
        return {
          key,
          url: sorted[0]?.url || '',
          reports: sorted,
        };
      })
      .filter((group) => group.reports.length >= 2)
      .sort((left, right) => {
        const leftLatest = left.reports[left.reports.length - 1]?.timestamp || 0;
        const rightLatest = right.reports[right.reports.length - 1]?.timestamp || 0;
        return rightLatest - leftLatest;
      });
  }, [reports]);

  useEffect(() => {
    if (compareTargets.length === 0) {
      setCompareTargetKey('');
      setBaselineReportId('');
      setComparisonReportId('');
      return;
    }

    const hasActiveTarget = compareTargets.some((target) => target.key === compareTargetKey);
    if (!hasActiveTarget) {
      setCompareTargetKey(compareTargets[0].key);
    }
  }, [compareTargets, compareTargetKey]);

  const activeCompareTarget = useMemo(() => {
    return compareTargets.find((target) => target.key === compareTargetKey) || null;
  }, [compareTargets, compareTargetKey]);

  useEffect(() => {
    if (!activeCompareTarget) {
      setBaselineReportId('');
      setComparisonReportId('');
      return;
    }

    const reportsForTarget = activeCompareTarget.reports;
    const oldest = reportsForTarget[0];
    const newest = reportsForTarget[reportsForTarget.length - 1];

    setBaselineReportId((current) => {
      if (current && reportsForTarget.some((report) => report.id === current)) {
        return current;
      }
      return oldest?.id || '';
    });

    setComparisonReportId((current) => {
      if (
        current &&
        reportsForTarget.some((report) => report.id === current) &&
        current !== oldest?.id
      ) {
        return current;
      }
      return newest?.id || '';
    });
  }, [activeCompareTarget]);

  useEffect(() => {
    if (!activeCompareTarget) return;
    if (!baselineReportId || !comparisonReportId) return;
    if (baselineReportId !== comparisonReportId) return;

    const alternate = activeCompareTarget.reports.find((report) => report.id !== baselineReportId);
    if (alternate) {
      setComparisonReportId(alternate.id);
    }
  }, [activeCompareTarget, baselineReportId, comparisonReportId]);

  const compareReportOptions = useMemo(() => {
    if (!activeCompareTarget) return [] as Report[];
    return [...activeCompareTarget.reports].sort((left, right) => right.timestamp - left.timestamp);
  }, [activeCompareTarget]);

  const baselineReport = useMemo(() => {
    if (!baselineReportId) return null;
    return compareReportOptions.find((report) => report.id === baselineReportId) || null;
  }, [compareReportOptions, baselineReportId]);

  const comparisonReport = useMemo(() => {
    if (!comparisonReportId) return null;
    return compareReportOptions.find((report) => report.id === comparisonReportId) || null;
  }, [compareReportOptions, comparisonReportId]);

  const comparisonInsights = useMemo(() => {
    if (!baselineReport || !comparisonReport) return null;

    const scoreDelta = (Number(comparisonReport.score) || 0) - (Number(baselineReport.score) || 0);
    const baselineSeo = baselineReport.seoSummary || { pass: 0, warn: 0, fail: 0 };
    const comparisonSeo = comparisonReport.seoSummary || { pass: 0, warn: 0, fail: 0 };
    const passDelta = comparisonSeo.pass - baselineSeo.pass;
    const warnDelta = comparisonSeo.warn - baselineSeo.warn;
    const failDelta = comparisonSeo.fail - baselineSeo.fail;
    const elapsedMs =
      new Date(comparisonReport.createdAt).getTime() - new Date(baselineReport.createdAt).getTime();
    const elapsedDays = Number.isFinite(elapsedMs)
      ? Math.max(0, Math.round(elapsedMs / (1000 * 60 * 60 * 24)))
      : 0;

    const positiveSignals: string[] = [];
    const riskSignals: string[] = [];

    if (scoreDelta > 0) {
      positiveSignals.push(`Visibility score improved by ${scoreDelta} points.`);
    } else if (scoreDelta < 0) {
      riskSignals.push(`Visibility score dropped by ${Math.abs(scoreDelta)} points.`);
    }

    if (passDelta > 0) {
      positiveSignals.push(
        `Pass checks increased by ${passDelta}, indicating cleaner implementation coverage.`
      );
    } else if (passDelta < 0) {
      riskSignals.push(
        `Pass checks decreased by ${Math.abs(passDelta)}, suggesting regression in core signals.`
      );
    }

    if (warnDelta < 0) {
      positiveSignals.push(
        `Warning checks reduced by ${Math.abs(warnDelta)}, showing fewer unresolved edge issues.`
      );
    } else if (warnDelta > 0) {
      riskSignals.push(
        `Warning checks increased by ${warnDelta}, which can suppress answer quality.`
      );
    }

    if (failDelta < 0) {
      positiveSignals.push(
        `Fail checks dropped by ${Math.abs(failDelta)}, reducing hard blockers to citation trust.`
      );
    } else if (failDelta > 0) {
      riskSignals.push(
        `Fail checks increased by ${failDelta}, adding new blockers that likely impacted score.`
      );
    }

    if (positiveSignals.length === 0 && riskSignals.length === 0) {
      positiveSignals.push('Score stayed flat with no material mandatory SEO movement detected.');
    }

    // Gate-level delta - only populated when both audits have strict_rubric loaded
    const baselineResult = baselineReport.auditId
      ? auditResultsByAuditId[baselineReport.auditId]
      : null;
    const comparisonResult = comparisonReport.auditId
      ? auditResultsByAuditId[comparisonReport.auditId]
      : null;
    type GateDiffRow = {
      id: string;
      label: string;
      baselineScore: number;
      comparisonScore: number;
      delta: number;
      baselineStatus: string;
      comparisonStatus: string;
    };
    const gateDiff: GateDiffRow[] = [];
    if (baselineResult?.strict_rubric?.gates && comparisonResult?.strict_rubric?.gates) {
      const comparisonGateMap = new Map(comparisonResult.strict_rubric.gates.map((g) => [g.id, g]));
      for (const bg of baselineResult.strict_rubric.gates) {
        const cg = comparisonGateMap.get(bg.id);
        if (!cg) continue;
        gateDiff.push({
          id: bg.id,
          label: bg.label,
          baselineScore: bg.score_0_100,
          comparisonScore: cg.score_0_100,
          delta: cg.score_0_100 - bg.score_0_100,
          baselineStatus: bg.status,
          comparisonStatus: cg.status,
        });
      }
      gateDiff.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
    }

    return {
      scoreDelta,
      passDelta,
      warnDelta,
      failDelta,
      elapsedDays,
      positiveSignals,
      riskSignals,
      gateDiff,
    };
  }, [baselineReport, comparisonReport, auditResultsByAuditId]);

  const totalCompleted = useMemo(() => reports.filter((r) => r.status === 'completed'), [reports]);
  const canonicalCompletedCount = useMemo(
    () =>
      Math.max(
        totalCompleted.length,
        Number.isFinite(Number(apiAuditsTotal)) ? Number(apiAuditsTotal) : 0
      ),
    [totalCompleted.length, apiAuditsTotal]
  );

  const averageScore = useMemo(() => {
    if (!totalCompleted.length) return 0;
    return Math.round(
      totalCompleted.reduce((sum, report) => sum + (Number(report.score) || 0), 0) /
        totalCompleted.length
    );
  }, [totalCompleted]);

  const bestScore = useMemo(() => {
    if (!totalCompleted.length) return 0;
    return Math.max(...totalCompleted.map((report) => Number(report.score) || 0));
  }, [totalCompleted]);

  const latestMomentum = useMemo(() => {
    if (totalCompleted.length < 2) return 0;
    const ordered = [...totalCompleted].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    return (Number(ordered[0]?.score) || 0) - (Number(ordered[1]?.score) || 0);
  }, [totalCompleted]);

  const opsQueue = useMemo(() => {
    const historyResultByTimestamp = new Map<number, AnalysisResponse>();
    history.forEach((entry) => {
      if (entry?.result && typeof entry.result === 'object') {
        historyResultByTimestamp.set(entry.timestamp, entry.result as AnalysisResponse);
      }
    });

    const queueItems: FixpackQueueItem[] = [];

    reports.forEach((report) => {
      const result = report.auditId
        ? auditResultsByAuditId[String(report.auditId)]
        : historyResultByTimestamp.get(report.timestamp);
      const strictRubric = result?.strict_rubric;
      if (
        !strictRubric ||
        !Array.isArray(strictRubric.required_fixpacks) ||
        strictRubric.required_fixpacks.length === 0
      ) {
        return;
      }

      strictRubric.required_fixpacks.forEach((fixpack) => {
        queueItems.push({
          reportId: report.id,
          auditId: report.auditId,
          url: report.url,
          createdAt: report.createdAt,
          score: Number(report.score) || 0,
          reliabilityIndex: Number(strictRubric.reliability_index_0_100) || 0,
          passRate: Number(strictRubric.pass_rate) || 0,
          fixpackId: fixpack.id,
          fixpackLabel: fixpack.label,
          expectedLiftMin: Number(fixpack.estimated_score_lift_min) || 0,
          expectedLiftMax: Number(fixpack.estimated_score_lift_max) || 0,
          targetGateIds: Array.isArray(fixpack.target_gate_ids) ? fixpack.target_gate_ids : [],
        });
      });
    });

    return queueItems
      .sort((left, right) => {
        if (right.expectedLiftMax !== left.expectedLiftMax)
          return right.expectedLiftMax - left.expectedLiftMax;
        if (left.reliabilityIndex !== right.reliabilityIndex)
          return left.reliabilityIndex - right.reliabilityIndex;
        if (left.score !== right.score) return left.score - right.score;
        return new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime();
      })
      .slice(0, 8);
  }, [reports, history, auditResultsByAuditId]);

  // Load persisted fixpack statuses from server for all remote audits in the ops queue
  useEffect(() => {
    if (!isAuthenticated) return;
    const auditIds = opsQueue
      .map((item) => item.auditId)
      .filter((id): id is string => Boolean(id) && !fixpackFetchedAuditIds.current.has(id));

    if (auditIds.length === 0) return;
    auditIds.forEach((id) => fixpackFetchedAuditIds.current.add(id));

    let cancelled = false;
    const fetchStatuses = async () => {
      const results = await Promise.all(
        auditIds.map(async (auditId) => {
          try {
            const response = await apiFetch(`${API_URL}/api/audits/${auditId}/fixpacks`);
            if (!response.ok) return null;
            const payload = (await response.json().catch(() => null)) as {
              fixpacks?: Array<{ fixpack_id: string; status: string }>;
            } | null;
            return { auditId, fixpacks: payload?.fixpacks ?? [] };
          } catch {
            return null;
          }
        })
      );
      if (cancelled) return;
      setFixpackStatuses((current) => {
        const next = { ...current };
        results.forEach((r) => {
          if (!r) return;
          r.fixpacks.forEach(({ fixpack_id, status }) => {
            next[`${r.auditId}:${fixpack_id}`] = status;
          });
        });
        return next;
      });
    };
    fetchStatuses();
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, opsQueue]);

  const cycleFixpackStatus = useCallback(
    async (auditId: string, fixpackId: string) => {
      const key = `${auditId}:${fixpackId}`;
      const current = fixpackStatuses[key] || 'open';
      const next =
        current === 'open' ? 'in-progress' : current === 'in-progress' ? 'validated' : 'open';
      setFixpackStatuses((prev) => ({ ...prev, [key]: next }));
      try {
        const patchResponse = await apiFetch(
          `${API_URL}/api/audits/${auditId}/fixpacks/${encodeURIComponent(fixpackId)}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: next }),
          }
        );

        if (!patchResponse.ok) {
          throw new Error(`Failed to update fixpack status (${patchResponse.status})`);
        }

        const refreshedResponse = await apiFetch(`${API_URL}/api/audits/${auditId}/fixpacks`);
        if (refreshedResponse.ok) {
          const refreshedPayload = (await refreshedResponse.json().catch(() => null)) as {
            fixpacks?: Array<{ fixpack_id: string; status: string }>;
          } | null;

          if (Array.isArray(refreshedPayload?.fixpacks)) {
            setFixpackStatuses((prev) => {
              const synced = { ...prev };
              refreshedPayload.fixpacks!.forEach(({ fixpack_id, status }) => {
                synced[`${auditId}:${fixpack_id}`] = status;
              });
              return synced;
            });
          }
        }
      } catch {
        // Revert on failure
        setFixpackStatuses((prev) => ({ ...prev, [key]: current }));
      }
    },
    [fixpackStatuses]
  );

  const scanOrdinalByReportId = useMemo(() => {
    const grouped = new Map<string, Report[]>();

    reports.forEach((report) => {
      const key = buildReportTargetKey(report.url);
      const current = grouped.get(key) || [];
      current.push(report);
      grouped.set(key, current);
    });

    const ordinals: Record<string, number> = {};
    grouped.forEach((group) => {
      group
        .sort((left, right) => left.timestamp - right.timestamp)
        .forEach((report, index) => {
          ordinals[report.id] = index + 1;
        });
    });

    return ordinals;
  }, [reports]);

  const getStatusIcon = (status: Report['status']) => {
    switch (status) {
      case 'completed':
        return <CheckCircle className="w-4 h-4 text-white/80" />;
      case 'processing':
        return <Clock className="w-4 h-4 text-white/80 animate-pulse" />;
      case 'failed':
        return <AlertCircle className="w-4 h-4 text-white/80" />;
      default:
        return null;
    }
  };

  const deleteReport = async (report: Report) => {
    const confirmed = window.confirm(
      `Delete this report for ${report.url}? This removes it${report.auditId ? ' from your account history' : ' from local browser history'} and cannot be undone.`
    );
    if (!confirmed) return;

    setDeletingId(report.id);
    try {
      if (report.auditId) {
        const response = await apiFetch(`${API_URL}/api/audits/${report.auditId}`, {
          method: 'DELETE',
        });

        if (!response.ok) {
          const errorPayload = await response.json().catch(() => ({}));
          throw new Error(errorPayload?.error || `Failed to delete report (${response.status})`);
        }

        setApiAudits((current) =>
          current.filter((audit) => String(audit.id) !== String(report.auditId))
        );
      }

      removeFromHistory(report.timestamp);
      toast.success('Report deleted');

      if (share.open && share.report.id === report.id) {
        setShare({ open: false });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to delete report';
      toast.error(msg);
    } finally {
      setDeletingId(null);
    }
  };

  function filenameFromContentDisposition(disposition: string | null, fallback: string): string {
    const value = String(disposition || '');
    const utf8Match = value.match(/filename\*=UTF-8''([^;]+)/i);
    if (utf8Match?.[1]) {
      try {
        return decodeURIComponent(utf8Match[1]);
      } catch {
        return utf8Match[1];
      }
    }
    const basicMatch = value.match(/filename="?([^";]+)"?/i);
    if (basicMatch?.[1]) return basicMatch[1];
    return fallback;
  }

  function downloadBlobWithFilename(blob: Blob, filename: string) {
    const blobUrl = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(blobUrl);
  }

  async function handleExport(report: Report, format: ReportExportFormat = 'json') {
    if (report.status !== 'completed') return;
    if (!canExportReports) {
      toast.error('Exports require Starter tier or higher.');
      return;
    }
    if (!report.auditId) {
      toast.error('Only saved server audits can be exported. Re-run this analysis to export it.');
      return;
    }

    setExportingId(report.id);

    try {
      const response = await apiFetch(
        `${API_URL}/api/audits/${encodeURIComponent(report.auditId)}/export?format=${encodeURIComponent(format)}`
      );

      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err?.error || `Export failed (${response.status})`);
      }

      const blob = await response.blob();
      const fallbackName = `${filenameSafe(report.name) || 'report'}-${
        new Date(report.timestamp).toISOString().split('T')[0]
      }.${format}`;
      const filename = filenameFromContentDisposition(
        response.headers.get('content-disposition'),
        fallbackName
      );

      downloadBlobWithFilename(blob, filename);
      toast.success(`${format.toUpperCase()} exported`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Export failed';
      toast.error(msg);
    } finally {
      setExportingId(null);
    }
  }

  async function handleSampleExport(format: ReportExportFormat = 'pdf') {
    const report = exportModalReport;
    if (!report) return;

    setExportingId(report.id);
    try {
      const response = await apiFetch(
        `${API_URL}/api/exports/sample?format=${encodeURIComponent(format)}`
      );
      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err?.error || `Sample export failed (${response.status})`);
      }

      const blob = await response.blob();
      const fallbackName = `aivis-sample-export-${new Date().toISOString().split('T')[0]}.${format}`;
      const filename = filenameFromContentDisposition(
        response.headers.get('content-disposition'),
        fallbackName
      );

      downloadBlobWithFilename(blob, filename);
      toast.success('Sample export ready. Upgrade to unlock full evidence exports.');
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Sample export failed';
      toast.error(msg);
    } finally {
      setExportingId(null);
    }
  }

  function openExportWorkflow(report: Report) {
    if (report.status !== 'completed') return;
    setExportModalReport(report);
    setExportWorkflowPath('client');
    setQueuedExportFormats(['pdf', 'csv']);
    setQueuedExportCadence('daily');
    setQueuedExportDestination('download');
    setQueuedExportWebhookUrl('');
  }

  function closeExportWorkflow() {
    setExportModalReport(null);
    setCreatingExportJob(false);
  }

  function toggleQueuedExportFormat(format: ReportExportFormat) {
    setQueuedExportFormats((current) => {
      if (current.includes(format)) {
        const next = current.filter((item) => item !== format);
        return next.length ? next : current;
      }
      return [...current, format];
    });
  }

  async function handleCreateQueuedExportJob() {
    const report = exportModalReport;
    if (!report?.auditId) {
      toast.error('Queued exports require a saved server audit. Re-run this analysis first.');
      return;
    }
    if (!canUseQueuedExports) {
      toast.error('Queued exports require Alignment tier or higher.');
      return;
    }
    if (!queuedExportFormats.length) {
      toast.error('Select at least one export format.');
      return;
    }

    setCreatingExportJob(true);
    try {
      const response = await apiFetch(
        `${API_URL}/api/audits/${encodeURIComponent(report.auditId)}/export-jobs`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            formats: queuedExportFormats,
            cadence: queuedExportCadence,
            destination: queuedExportDestination,
            webhookUrl:
              queuedExportDestination === 'webhook' ? queuedExportWebhookUrl.trim() : undefined,
          }),
        }
      );

      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err?.error || `Failed to create export job (${response.status})`);
      }

      toast.success('Queued export job created. You can track execution from export logs.');
      closeExportWorkflow();
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to create export job';
      toast.error(msg);
    } finally {
      setCreatingExportJob(false);
    }
  }

  async function handleShare(report: Report) {
    if (report.status !== 'completed') return;

    setSharingId(report.id);
    try {
      const endpointPath = '/api/audits/share-link';
      const endpoints = [endpointPath, `${API_URL}${endpointPath}`].filter(
        (value, index, arr) => arr.indexOf(value) === index
      );

      let payload: {
        token?: string;
        slug?: string;
        share_path?: string;
        expires_at?: string;
        scan_label?: string;
        scan_ordinal?: number;
        share_message?: string;
        public_view?: { tier?: string; redacted?: boolean };
      } | null = null;
      let lastError = 'Could not generate secure public snapshot link.';

      for (const endpoint of endpoints) {
        const response = await apiFetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: report.url,
            analyzedAt: report.createdAt,
            auditId: report.auditId,
            entityName: report.name,
            expiration_days: shareExpiryDays,
            customMessage: buildAuditShareMessage(report),
          }),
        });

        if (!response.ok) {
          const errorPayload = await response.json().catch(() => ({}));
          if (response.status === 403) {
            throw new Error('Shareable public links are not enabled for your current plan.');
          }
          lastError = errorPayload?.error || `Failed to create share link (${response.status})`;
          continue;
        }

        const contentType = String(response.headers.get('content-type') || '').toLowerCase();
        if (!contentType.includes('application/json')) {
          lastError = 'Share endpoint returned non-JSON response.';
          continue;
        }

        const parsedPayload = (await response.json().catch(() => null)) as {
          token?: string;
          slug?: string;
          share_path?: string;
          expires_at?: string;
          scan_label?: string;
          scan_ordinal?: number;
          share_message?: string;
          public_view?: { tier?: string; redacted?: boolean };
        } | null;
        if (!parsedPayload?.token && !parsedPayload?.share_path) {
          lastError = 'Share endpoint returned an invalid payload.';
          continue;
        }

        payload = parsedPayload;
        break;
      }

      if (!payload) {
        throw new Error(lastError);
      }

      const shareSlug = String(payload.slug || '').trim() || extractShareSlug(payload.share_path);
      const shareLink = attachEntityShareContext(
        shareSlug
          ? buildCanonicalShareUrl(shareSlug)
          : resolvePublicShareUrl(payload.share_path, payload.token),
        report
      );

      setShare({
        open: true,
        report,
        link: shareLink,
        shareMessage: String(payload.share_message || '').trim() || buildAuditShareMessage(report),
        copied: false,
        copyError: false,
        redacted: Boolean(payload.public_view?.redacted),
        expiresAt: payload.expires_at,
        expirationDays: shareExpiryDays,
        scanLabel:
          payload.scan_label ||
          formatScanLabel(
            Math.max(1, payload.scan_ordinal || scanOrdinalByReportId[report.id] || 1)
          ),
      });
      const expiryLabel = formatShareExpiryLabel(payload.expires_at);
      toast.success(`Public snapshot link ready. ${expiryLabel} Added to the public audit feed.`);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Could not generate secure public snapshot link.';
      toast.error(msg);
    } finally {
      window.setTimeout(() => setSharingId(null), 150);
    }
  }

  async function copyShareLink() {
    if (!share.open) return;
    const report = share.report;

    let freshLink = share.link;
    let freshExpiresAt = share.expiresAt;
    const shouldRegenerate = !freshLink || isShareExpired(share.expiresAt);

    try {
      if (shouldRegenerate) {
        const endpointPath = '/api/audits/share-link';
        const endpoints = [endpointPath, `${API_URL}${endpointPath}`].filter(
          (value, index, arr) => arr.indexOf(value) === index
        );

        type SharePayload = {
          token?: string;
          slug?: string;
          share_path?: string;
          expires_at?: string;
          scan_label?: string;
          scan_ordinal?: number;
          share_message?: string;
          public_view?: { tier?: string; redacted?: boolean };
        };
        let freshPayload: SharePayload | null = null;

        for (const endpoint of endpoints) {
          const response = await apiFetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              url: report.url,
              analyzedAt: report.createdAt,
              auditId: report.auditId,
              entityName: report.name,
              expiration_days: share.open
                ? (share.expirationDays ?? shareExpiryDays)
                : shareExpiryDays,
              customMessage: share.shareMessage,
            }),
          });
          if (!response.ok) continue;
          const contentType = String(response.headers.get('content-type') || '').toLowerCase();
          if (!contentType.includes('application/json')) continue;
          const parsed = (await response.json().catch(() => null)) as SharePayload | null;
          if (!parsed?.token && !parsed?.share_path) continue;
          freshPayload = parsed;
          break;
        }

        if (freshPayload) {
          const shareSlug =
            String(freshPayload.slug || '').trim() || extractShareSlug(freshPayload.share_path);
          freshLink = attachEntityShareContext(
            shareSlug
              ? buildCanonicalShareUrl(shareSlug)
              : resolvePublicShareUrl(freshPayload.share_path, freshPayload.token),
            report
          );
          freshExpiresAt = freshPayload.expires_at;
          setShare((s) =>
            s.open
              ? {
                  ...s,
                  link: freshLink,
                  expiresAt: freshPayload.expires_at,
                  shareMessage: String(freshPayload.share_message || '').trim() || s.shareMessage,
                  copyError: false,
                }
              : s
          );
        }
      }
    } catch {
      // Non-fatal: fall back to existing link
    }

    const message = String(share.shareMessage || '').trim() || buildAuditShareMessage(report);
    const copyPayload = `${message}\n${freshLink}`;
    try {
      const didCopy = await writeClipboardWithFallback(copyPayload);
      if (!didCopy) throw new Error('Clipboard copy failed');
      setShare((s) => (s.open ? { ...s, copied: true, copyError: false } : s));
      const expiryText = formatShareExpiryLabel(freshExpiresAt);
      toast.success(
        shouldRegenerate
          ? `New share link generated and copied. ${expiryText}`
          : `Share link copied. ${expiryText}`
      );
      window.setTimeout(
        () => setShare((s) => (s.open ? { ...s, copied: false, copyError: false } : s)),
        2000
      );
    } catch (err) {
      console.error('[ReportsPage] Failed to copy public report URL', err);
      setShare((s) => (s.open ? { ...s, copied: false, copyError: true } : s));
      toast.error('Could not copy. Please select and copy the link manually.');
    }
  }

  async function nativeShare() {
    if (!share.open) return;
    const navShare = (navigator as any).share;
    if (!navShare) return;

    try {
      const message =
        String(share.shareMessage || '').trim() || buildAuditShareMessage(share.report);
      await navShare({
        title: `CITE LEDGER Report: ${share.report.name}`,
        text: message,
        url: share.link,
      });
    } catch {
      // user canceled or share failed: ignore
    }
  }

  async function copyExecutiveSummary(report: Report) {
    const entry = history.find((item) => item.timestamp === report.timestamp);
    const summary = report.summary || entry?.result?.summary || 'No summary available';

    // Resolve share link (non-expiring) so the copied text includes a public URL
    let shareUrl = '';
    try {
      const endpointPath = '/api/audits/share-link';
      const response = await apiFetch(`${API_URL}${endpointPath}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: report.url,
          analyzedAt: report.createdAt,
          auditId: report.auditId,
        }),
      });
      if (response.ok) {
        const data = await response.json().catch(() => null);
        if (data?.share_path || data?.token) {
          shareUrl = attachEntityShareContext(
            resolvePublicShareUrl(data.share_path, data.token),
            report
          );
        }
      }
    } catch {
      // share link generation failed, copy without it
    }

    const lines = [
      `Report: ${report.name}`,
      `URL: ${report.url}`,
      `Score: ${report.score}/100`,
      `Date: ${formatDate(report.createdAt)} ${formatTime(report.createdAt)}`,
      `Summary: ${summary}`,
    ];
    if (shareUrl) lines.push(`Full report: ${shareUrl}`);
    const payload = lines.join('\n');

    try {
      await navigator.clipboard.writeText(payload);
      toast.success('Executive summary copied');
    } catch {
      toast.error('Could not copy summary');
    }
  }

  const reportHeroItems = [
    { label: 'Total reports', value: String(reports.length) },
    { label: 'Visible in current filters', value: String(filteredReports.length) },
    {
      label: 'Export / Fixpack access',
      value: `${canExportReports ? 'export' : 'locked'} · ${canRunFixpack ? 'fixpack' : 'no-fixpack'}`,
    },
  ];

  return (
    <div className="max-w-full overflow-x-clip space-y-6 forensic-frame forensic-frame--reports">
      <ForensicHero
        eyebrow="Audit command center"
        title="Operational reporting for citation state"
        subtitle="Track scan history, isolate drift, export evidence packets, and route corrective actions without leaving the fix loop."
        className="mb-2"
        actions={
          <>
            <span className="forensic-chip">Immutable share snapshots</span>
            <span className="forensic-chip">Plan-based actions</span>
            <span className="forensic-chip">Evidence-backed exports</span>
          </>
        }
      >
        <ForensicStatStrip items={reportHeroItems} />
      </ForensicHero>

      {/* Page heading + controls */}
      <div className="flex min-w-0 flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-white flex items-center gap-2">
            <FileText className="w-5 h-5 text-slate-400" />
            Audit Reports
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Delivery hub for agencies, operators, and executive reviews
          </p>
          <FeatureInstruction
            headline="How to use Audit Reports"
            steps={[
              'Run audits from the Analyze page, completed AI interpretability reports appear here automatically',
              'Use Re-analyze to refresh the same URL in place with a live citation-readiness overlay',
              'Export PDF or JSON to share results with clients or leadership',
              "Share a public link for stakeholders who don't have an account",
            ]}
            benefit="Your reports hub, manage, compare, export, and share every audit in one place."
            defaultCollapsed
          />
        </div>

        <div className="forensic-reports-toolbar flex w-full min-w-0 flex-col gap-3 lg:w-auto lg:max-w-full lg:items-end">
          <div className="forensic-reports-search relative w-full lg:w-[18rem] lg:max-w-full">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              aria-label="Search reports"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search reports"
              className="forensic-reports-search-input w-full min-w-0 pl-9 pr-3 py-2 rounded-lg border border-slate-700 bg-slate-900 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-orange-400"
            />
          </div>

          <div className="forensic-reports-control-row forensic-control-cluster flex min-w-0 flex-wrap items-center gap-2 lg:justify-end">
            <div className="forensic-control-box flex min-w-0 items-center gap-2 px-2.5 py-2 rounded-lg bg-slate-900 border border-slate-700">
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <select
                aria-label="Sort reports"
                value={sortBy}
                onChange={(e) =>
                  setSortBy(e.target.value as 'newest' | 'oldest' | 'score-desc' | 'score-asc')
                }
                className="forensic-select min-w-0 bg-transparent text-xs text-white/80 outline-none"
              >
                <option value="newest">Newest</option>
                <option value="oldest">Oldest</option>
                <option value="score-desc">Score High → Low</option>
                <option value="score-asc">Score Low → High</option>
              </select>
            </div>

            <div className="forensic-control-box flex min-w-0 items-center gap-2 px-2.5 py-2 rounded-lg bg-slate-900 border border-slate-700">
              <select
                aria-label="Filter reports by score range"
                value={scoreRange}
                onChange={(e) => setScoreRange(e.target.value as typeof scoreRange)}
                className="forensic-select min-w-0 bg-transparent text-xs text-white/80 outline-none"
              >
                <option value="all">All Scores</option>
                <option value="critical">Critical (0-24)</option>
                <option value="low">Low (25-49)</option>
                <option value="medium">Medium (50-74)</option>
                <option value="high">High (75-100)</option>
              </select>
            </div>

            <div className="forensic-control-box flex max-w-full flex-wrap items-center gap-1 rounded-lg bg-slate-900 p-1 border border-slate-700">
              {(['all', 'completed', 'processing'] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={`forensic-control-action px-3 py-1.5 rounded-md text-xs font-medium capitalize transition-all ${
                    filter === f
                      ? 'ui-accent-bg-soft ui-accent-text-strong border ui-accent-border-soft'
                      : 'text-slate-500 hover:text-white'
                  }`}
                  type="button"
                >
                  {f}
                </button>
              ))}
            </div>

            <button
              onClick={() => setConsolidateByUrl((prev) => !prev)}
              className={`forensic-control-action px-3 py-2 rounded-lg border text-xs font-medium transition-all ${
                consolidateByUrl
                  ? 'ui-accent-bg-soft ui-accent-text-strong ui-accent-border-soft'
                  : 'bg-slate-900 text-slate-400 border-slate-700 hover:text-white'
              }`}
              type="button"
              title="Consolidate duplicate URLs"
            >
              Consolidate URLs
            </button>
          </div>
        </div>
      </div>

      {/* Share Modal */}
      {share.open && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center px-4">
          <div
            className="absolute inset-0 bg-black/60"
            onClick={() => setShare({ open: false })}
            aria-hidden="true"
          />
          <div className="relative w-full max-w-lg bg-[#323a4c] border border-white/12 rounded-2xl p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm text-white/55">Share report</p>
                <h3 className="text-lg font-semibold text-white">{share.report.name}</h3>
                <p className="text-xs text-white/60 mt-1">{share.report.url}</p>
              </div>
              <button
                onClick={() => setShare({ open: false })}
                className="p-2 rounded-full hover:bg-charcoal text-white/55 hover:text-white"
                type="button"
                title="Close"
                aria-label="Close share modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <p className="text-xs text-white/55">
                Share this short public link to open a view-only audit snapshot with citation
                evidence and benchmark framing.
              </p>
              <div className="rounded-xl border border-cyan-400/20 bg-cyan-500/10 p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-cyan-200/85">
                  Context-audit-aware public URL
                </p>
                <p className="mt-1 text-xs leading-6 text-white/72">
                  This custom public URL resolves to the exact target audit snapshot, preserving
                  entity and host context for evidence review and for public benchmark or case-study
                  references when the audit completed without timeout fallback.
                </p>
                <p className="mt-2 text-[11px] text-white/50">
                  {share.scanLabel || 'Audit snapshot'} · {share.report.url}
                </p>
              </div>
              <p className="text-xs text-white/60">{formatShareExpiryLabel(share.expiresAt)}</p>
              <div className="space-y-2">
                <label htmlFor="share-message" className="text-xs font-medium text-white/70">
                  Custom share message
                </label>
                <textarea
                  id="share-message"
                  value={share.shareMessage}
                  onChange={(e) => {
                    const next = e.target.value.slice(0, 420);
                    setShare((s) => (s.open ? { ...s, shareMessage: next } : s));
                  }}
                  rows={4}
                  className="w-full rounded-xl border border-white/12 bg-charcoal px-3 py-2 text-sm text-white/85"
                  placeholder="Write the exact message you want copied with this public share URL."
                />
                <p className="text-[11px] text-white/45">{share.shareMessage.length}/420</p>
              </div>
              <p className="text-xs text-white/55">
                Public feed formats (RSS, knowledge nodes, dataset JSON):
                <a
                  href="/share/audits"
                  className="ml-1 ui-accent-text hover:text-[color:var(--accent-text-soft)]"
                >
                  /share/audits
                </a>
              </p>
              {share.redacted && (
                <p className="text-xs ui-accent-text">
                  This is a view-only snapshot. Source evidence IDs and implementation details are
                  redacted.{' '}
                  <Link to="/methodology" className="underline hover:no-underline">
                    View full methodology -&gt;
                  </Link>
                </p>
              )}

              <div className="flex items-center gap-2">
                <input
                  aria-label="Public report link"
                  value={share.link}
                  readOnly
                  className="flex-1 px-3 py-2 border border-white/12 rounded-xl bg-charcoal text-sm text-white/85 select-all"
                  onClick={(e) => (e.target as HTMLInputElement).select()}
                />
                <button
                  onClick={copyShareLink}
                  className={`px-3 py-2 rounded-xl border text-sm flex items-center gap-2 transition-all ${
                    share.copied
                      ? 'bg-charcoal border-white/10 text-white/80'
                      : share.copyError
                        ? 'bg-red-500/10 border-red-300/40 text-red-100'
                        : 'bg-charcoal-deep hover:bg-charcoal/60 border-white/12 text-white/85'
                  }`}
                  type="button"
                  title="Copy link"
                >
                  {share.copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  {share.copied ? 'copied!' : share.copyError ? 'copy failed' : 'copy'}
                </button>
              </div>

              <div className="flex items-center gap-2">
                <a
                  href={share.link}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-charcoal/10 hover:bg-charcoal/15 border border-white/12/20 text-white/85 text-sm transition-colors"
                >
                  <ExternalLink className="w-4 h-4" />
                  open
                </a>

                {(navigator as any).share && (
                  <button
                    onClick={nativeShare}
                    className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-charcoal hover:card-charcoal/20 text-white/80 text-sm transition-colors"
                    type="button"
                  >
                    <Share2 className="w-4 h-4" />
                    share
                  </button>
                )}
              </div>

              <p className="text-xs text-white/60">
                Score: <span className="text-white font-medium">{share.report.score}</span>
                &nbsp;·&nbsp; Analyzed: {formatDate(share.report.createdAt)}
              </p>
            </div>
          </div>
        </div>
      )}

      {exportModalReport && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center px-4">
          <div
            className="absolute inset-0 bg-black/70"
            onClick={closeExportWorkflow}
            aria-hidden="true"
          />
          <div className="relative w-full max-w-2xl rounded-2xl border border-white/12 bg-[#262d3d] p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs uppercase tracking-[0.2em] text-white/50">
                  Export Operationalization
                </p>
                <h3 className="mt-1 text-xl font-semibold text-white">{exportModalReport.name}</h3>
                <p className="mt-1 text-xs text-white/60 break-all">{exportModalReport.url}</p>
              </div>
              <button
                onClick={closeExportWorkflow}
                className="rounded-full p-2 text-white/55 hover:bg-charcoal hover:text-white"
                type="button"
                title="Close export flow"
                aria-label="Close export flow"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid gap-2 sm:grid-cols-3">
              {(
                [
                  ['client', 'Report for Client'],
                  ['workflow', 'Data for Workflow'],
                  ['monitoring', 'Ongoing Monitoring'],
                ] as Array<[ExportWorkflowPath, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setExportWorkflowPath(key)}
                  className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-all ${
                    exportWorkflowPath === key
                      ? 'ui-accent-bg-soft ui-accent-border-soft ui-accent-text-strong'
                      : 'border-white/10 bg-charcoal text-white/70 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {exportWorkflowPath === 'client' && (
              <div className="mt-4 space-y-3 rounded-xl border border-white/10 bg-charcoal/60 p-4">
                <p className="text-sm text-white/75">
                  Generate stakeholder-ready deliverables from this audit.
                </p>
                {canExportReports ? (
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        ['pdf', 'Export PDF'],
                        ['md', 'Export Markdown'],
                      ] as Array<[ReportExportFormat, string]>
                    ).map(([format, label]) => (
                      <button
                        key={format}
                        type="button"
                        onClick={() => void handleExport(exportModalReport, format)}
                        disabled={
                          exportingId === exportModalReport.id || !exportModalReport.auditId
                        }
                        className="rounded-lg border border-white/12 bg-charcoal px-3 py-2 text-xs font-semibold text-white/80 hover:text-white disabled:opacity-35 disabled:cursor-not-allowed"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                ) : (
                  <>
                    <p className="text-xs text-white/60">
                      Observer includes a redacted sample export so you can preview output
                      structure.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void handleSampleExport('pdf')}
                        disabled={exportingId === exportModalReport.id}
                        className="rounded-lg border border-white/12 bg-charcoal px-3 py-2 text-xs font-semibold text-white/80 hover:text-white disabled:opacity-35 disabled:cursor-not-allowed"
                      >
                        Download sample PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => navigate('/pricing')}
                        className="rounded-lg ui-accent-bg-soft ui-accent-text-strong px-3 py-2 text-xs font-semibold"
                      >
                        Upgrade for full exports
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            {exportWorkflowPath === 'workflow' && (
              <div className="mt-4 space-y-3 rounded-xl border border-white/10 bg-charcoal/60 p-4">
                <p className="text-sm text-white/75">
                  Export machine-friendly data for automations, BI, and internal pipelines.
                </p>
                {canExportReports ? (
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        ['json', 'JSON'],
                        ['csv', 'CSV'],
                        ['txt', 'Text'],
                      ] as Array<[ReportExportFormat, string]>
                    ).map(([format, label]) => (
                      <button
                        key={format}
                        type="button"
                        onClick={() => void handleExport(exportModalReport, format)}
                        disabled={
                          exportingId === exportModalReport.id || !exportModalReport.auditId
                        }
                        className="rounded-lg border border-white/12 bg-charcoal px-3 py-2 text-xs font-semibold text-white/80 hover:text-white disabled:opacity-35 disabled:cursor-not-allowed"
                      >
                        Export {label}
                      </button>
                    ))}
                  </div>
                ) : (
                  <>
                    <p className="text-xs text-white/60">
                      Observer can download a redacted sample CSV to preview workflow fields.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void handleSampleExport('csv')}
                        disabled={exportingId === exportModalReport.id}
                        className="rounded-lg border border-white/12 bg-charcoal px-3 py-2 text-xs font-semibold text-white/80 hover:text-white disabled:opacity-35 disabled:cursor-not-allowed"
                      >
                        Download sample CSV
                      </button>
                      <button
                        type="button"
                        onClick={() => navigate('/pricing')}
                        className="rounded-lg ui-accent-bg-soft ui-accent-text-strong px-3 py-2 text-xs font-semibold"
                      >
                        Unlock full data exports
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            {exportWorkflowPath === 'monitoring' && (
              <div className="mt-4 space-y-4 rounded-xl border border-white/10 bg-charcoal/60 p-4">
                <p className="text-sm text-white/75">
                  Queue recurring exports and track them in server-side export logs.
                </p>
                {canUseQueuedExports ? (
                  <>
                    <div>
                      <p className="mb-2 text-xs text-white/55">Formats</p>
                      <div className="flex flex-wrap gap-2">
                        {(['json', 'csv', 'md', 'txt', 'pdf'] as ReportExportFormat[]).map(
                          (format) => (
                            <button
                              key={format}
                              type="button"
                              onClick={() => toggleQueuedExportFormat(format)}
                              className={`rounded-md border px-2.5 py-1.5 text-[11px] font-semibold uppercase transition-all ${
                                queuedExportFormats.includes(format)
                                  ? 'ui-accent-bg-soft ui-accent-border-soft ui-accent-text-strong'
                                  : 'border-white/10 bg-charcoal text-white/65 hover:text-white'
                              }`}
                            >
                              {format}
                            </button>
                          )
                        )}
                      </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="text-xs text-white/60">
                        Cadence
                        <select
                          value={queuedExportCadence}
                          onChange={(e) =>
                            setQueuedExportCadence(e.target.value as 'manual' | 'daily' | 'weekly')
                          }
                          className="mt-1 w-full rounded-lg border border-white/10 bg-charcoal px-2 py-2 text-xs text-white/80"
                        >
                          <option value="manual">Manual trigger</option>
                          <option value="daily">Daily</option>
                          <option value="weekly">Weekly</option>
                        </select>
                      </label>

                      <label className="text-xs text-white/60">
                        Destination
                        <select
                          value={queuedExportDestination}
                          onChange={(e) =>
                            setQueuedExportDestination(e.target.value as 'download' | 'webhook')
                          }
                          className="mt-1 w-full rounded-lg border border-white/10 bg-charcoal px-2 py-2 text-xs text-white/80"
                        >
                          <option value="download">Download queue</option>
                          <option value="webhook">Webhook</option>
                        </select>
                      </label>
                    </div>

                    {queuedExportDestination === 'webhook' && (
                      <label className="block text-xs text-white/60">
                        Webhook URL (https)
                        <UrlInputWithPaste
                          wrapperClassName="mt-1"
                          value={queuedExportWebhookUrl}
                          onChange={(e) => setQueuedExportWebhookUrl(e.target.value)}
                          placeholder="https://example.com/hooks/aivis-exports"
                          className="w-full rounded-lg border border-white/10 bg-charcoal px-3 py-2 text-xs text-white/85"
                        />
                      </label>
                    )}

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCreateQueuedExportJob()}
                        disabled={creatingExportJob || !exportModalReport.auditId}
                        className="rounded-lg ui-accent-bg-soft ui-accent-text-strong px-3 py-2 text-xs font-semibold disabled:opacity-35 disabled:cursor-not-allowed"
                      >
                        {creatingExportJob ? 'Creating queue job...' : 'Create queued export job'}
                      </button>
                      <button
                        type="button"
                        onClick={() => navigate('/guide#report-history&source=export-jobs')}
                        className="rounded-lg border border-white/12 bg-charcoal px-3 py-2 text-xs font-semibold text-white/70 hover:text-white"
                      >
                        View operations guide
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="text-xs text-white/60">
                      Ongoing monitoring exports are available on Alignment and above.
                    </p>
                    <button
                      type="button"
                      onClick={() => navigate('/pricing')}
                      className="rounded-lg ui-accent-bg-soft ui-accent-text-strong px-3 py-2 text-xs font-semibold"
                    >
                      Upgrade to Alignment
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Content */}
      <div>
        {!hasAccess || auditsAccessDenied ? (
          <UpgradeWall
            feature="AI Interpretability Report History"
            description="View, compare, download, and share your past citation-readiness reports."
            requiredTier="alignment"
            icon={<FileText className="w-12 h-12 text-white/80" />}
          />
        ) : (
          <>
            <section className="brand-bar-top card-charcoal rounded-xl p-6 mb-8">
              <div className="flex flex-col gap-6 xl:flex-row xl:items-start xl:justify-between">
                <div className="max-w-3xl">
                  <div className="inline-flex items-center gap-2 rounded-full border border-orange-500/25 bg-orange-500/10 px-3 py-1 text-[11px] uppercase tracking-wide text-orange-300">
                    <Briefcase className="w-3.5 h-3.5" />
                    Agency + Executive delivery hub
                  </div>
                  <h2 className="mt-3 text-2xl sm:text-3xl brand-title">
                    Your audit archive, fix queue, and proof layer - in one place.
                  </h2>
                  <p className="mt-3 text-sm leading-7 text-white/60">
                    Manage active client audits, build review-ready snapshots, track score movement
                    across accounts, and route weak audits directly into Score Fix. Each report is
                    evidence - not just a number.
                  </p>
                </div>

                <div className="flex flex-col gap-3 sm:flex-row xl:flex-col xl:min-w-[16rem] xl:self-start">
                  <button
                    onClick={() => navigate('/app/score-fix?source=reports')}
                    className="inline-flex items-center justify-center gap-2 rounded-xl btn-cta-primary px-5 py-3 text-sm font-bold"
                    type="button"
                  >
                    <Wand2 className="w-4 h-4" />
                    Open Score Fix
                  </button>
                  <button
                    onClick={() => navigate('/compare')}
                    className="inline-flex items-center justify-center gap-2 rounded-xl btn-cta-secondary px-5 py-3 text-sm font-semibold"
                    type="button"
                  >
                    <TrendingUp className="w-4 h-4" />
                    Compare URLs
                  </button>
                  <button
                    onClick={() => navigate('/guide#report-history&source=reports-page')}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-charcoal px-5 py-3 text-sm text-white/70 transition-colors hover:text-white"
                    type="button"
                  >
                    Reporting guide
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="mt-6 grid gap-3 lg:grid-cols-3">
                {PAGE_USE_CASES.map((item, i) => {
                  const Icon = item.icon;
                  const accents = [
                    'section-accent-amber',
                    'section-accent-amber',
                    'section-accent-amber',
                  ];
                  const iconColors = ['ui-accent-text', 'ui-accent-text', 'ui-accent-text'];
                  return (
                    <div
                      key={item.title}
                      className={`card-charcoal rounded-xl p-4 ${accents[i % 3]}`}
                    >
                      <div className="flex items-start gap-3">
                        <div className="rounded-lg border border-white/10 bg-charcoal p-2">
                          <Icon className={`w-4 h-4 ${iconColors[i % 3]}`} />
                        </div>
                        <div>
                          <h3 className="text-sm font-semibold text-white">{item.title}</h3>
                          <p className="mt-1 text-xs leading-5 text-white/55">{item.detail}</p>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Agency Stat Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-8">
              <div className="card-charcoal agency-stat-amber rounded-xl p-4">
                <p className="text-xs font-semibold ui-accent-text uppercase tracking-wide mb-2">
                  Total Audits
                </p>
                <p className="text-3xl font-extrabold text-white">{canonicalCompletedCount}</p>
                <p className="mt-1 text-xs text-white/45">from full account audit history</p>
              </div>
              <div className="card-charcoal agency-stat-amber rounded-xl p-4">
                <p className="text-xs font-semibold ui-accent-text uppercase tracking-wide mb-2">
                  Completed
                </p>
                <p className="text-3xl font-extrabold ui-accent-text">{canonicalCompletedCount}</p>
                <p className="mt-1 text-xs text-white/45">ready to review or export</p>
              </div>
              <div className="card-charcoal agency-stat-amber rounded-xl p-4">
                <p className="text-xs font-semibold ui-accent-text uppercase tracking-wide mb-2">
                  Avg Score
                </p>
                <p className={`text-3xl font-extrabold ${getScoreColor(averageScore)}`}>
                  {averageScore}
                </p>
                <p className="mt-1 text-xs text-white/45">
                  Best: <span className={`font-bold ${getScoreColor(bestScore)}`}>{bestScore}</span>
                </p>
              </div>
              <div className="card-charcoal agency-stat-amber rounded-xl p-4">
                <p className="text-xs font-semibold ui-accent-text uppercase tracking-wide mb-2">
                  Momentum
                </p>
                <p
                  className={`text-3xl font-extrabold ${latestMomentum > 0 ? 'ui-accent-text' : latestMomentum < 0 ? 'text-red-300' : 'text-white/60'}`}
                >
                  {latestMomentum > 0 ? `+${latestMomentum}` : latestMomentum}
                </p>
                <p className="mt-1 text-xs text-white/45">vs previous audit</p>
              </div>
            </div>

            {cursorScopedDisplayedReports.length > 0 && (
              <div className="mb-8">
                <PlatformProofLoopCard
                  url={cursorScopedDisplayedReports[0]?.url}
                  score={
                    cursorScopedDisplayedReports[0]?.status === 'completed'
                      ? cursorScopedDisplayedReports[0].score
                      : undefined
                  }
                  title="Validation loop"
                  subtitle="Historical reports should turn directly into a next action: re-audit the same URL, fix the blockers, and validate the movement."
                />
              </div>
            )}

            {opsQueue.length > 0 && (
              <section className="brand-bar-top card-charcoal rounded-2xl p-5 sm:p-6 mb-8">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="max-w-3xl">
                    <div className="inline-flex items-center gap-2 rounded-full border ui-accent-border-soft ui-accent-bg-soft px-3 py-1 text-[11px] uppercase tracking-wide ui-accent-text-soft">
                      <Wand2 className="w-3.5 h-3.5" />
                      Fixpack Ops Queue
                    </div>
                    <h3 className="mt-3 text-xl font-semibold text-white">
                      Run the highest-lift fix packs first
                    </h3>
                    <p className="mt-2 text-sm leading-7 text-white/60">
                      Queue is ranked by expected lift, low reliability, and low score so weak
                      audits become a clear weekly operating list.
                    </p>
                  </div>

                  <div className="grid w-full gap-3 sm:grid-cols-3 lg:w-[20rem]">
                    <div className="rounded-xl border border-white/10 bg-charcoal-deep p-3">
                      <p className="text-[10px] uppercase tracking-wide text-white/45">
                        Queued packs
                      </p>
                      <p className="mt-1 text-xl font-bold text-white">{opsQueue.length}</p>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-charcoal-deep p-3">
                      <p className="text-[10px] uppercase tracking-wide text-white/45">
                        Top expected delta band
                      </p>
                      <p className="mt-1 text-xl font-bold ui-accent-text">
                        +{Math.max(...opsQueue.map((item) => item.expectedLiftMax))}
                      </p>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-charcoal-deep p-3">
                      <p className="text-[10px] uppercase tracking-wide text-white/45">
                        Lowest reliability
                      </p>
                      <p className="mt-1 text-xl font-bold ui-accent-text">
                        {Math.min(...opsQueue.map((item) => item.reliabilityIndex))}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="mt-5 grid gap-3 lg:grid-cols-2">
                  {!canRunFixpack && (
                    <div className="lg:col-span-2 rounded-xl border border-amber-500/25 bg-amber-500/10 p-4">
                      <p className="text-xs uppercase tracking-wide text-amber-300">
                        Fix context locked
                      </p>
                      <p className="mt-1 text-sm text-white/70">
                        Evidence is visible and ranked for free diagnosis. Upgrade to Alignment to
                        run Fixpack payloads, generate JSON-LD repairs, and validate score lift.
                      </p>
                      <a
                        href="/guide#manual-fixpack-steps"
                        className="mt-2 inline-flex text-xs ui-accent-text hover:text-[color:var(--accent-text-soft)]"
                      >
                        Upgrade for instant fixes, or follow the 5-step manual fix playbook →
                      </a>
                    </div>
                  )}
                  {opsQueue.map((item) => {
                    const statusKey = `${item.auditId}:${item.fixpackId}`;
                    const packStatus = item.auditId ? fixpackStatuses[statusKey] || 'open' : null;
                    return (
                      <div
                        key={`${item.reportId}:${item.fixpackId}`}
                        className="rounded-xl border border-white/10 bg-charcoal-deep p-4"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2 mb-1.5">
                              <span className="px-2 py-0.5 rounded-full border ui-accent-border-strong text-[11px] ui-accent-text">
                                +{item.expectedLiftMin} to +{item.expectedLiftMax}
                              </span>
                              <span className="px-2 py-0.5 rounded-full border border-white/10 text-[11px] text-white/65">
                                Reliability {item.reliabilityIndex}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-full border text-[11px] ${getScoreChipClass(item.score)}`}
                              >
                                Score {item.score}
                              </span>
                              {packStatus && (
                                <span
                                  className={`px-2 py-0.5 rounded-full border text-[11px] font-medium ${
                                    packStatus === 'validated'
                                      ? 'ui-accent-border-strong ui-accent-text ui-accent-bg-soft'
                                      : packStatus === 'in-progress'
                                        ? 'ui-accent-border-strong ui-accent-text ui-accent-bg-soft'
                                        : 'border-white/10 text-white/40'
                                  }`}
                                >
                                  {packStatus === 'validated'
                                    ? '✓ validated'
                                    : packStatus === 'in-progress'
                                      ? '⬤ in progress'
                                      : '○ open'}
                                </span>
                              )}
                            </div>
                            <h4 className="text-sm font-semibold text-white">
                              {item.fixpackLabel}
                            </h4>
                            <p className="mt-1 text-xs ui-accent-text break-all">{item.url}</p>
                            <p className="mt-2 text-xs text-white/55">
                              Targets: {item.targetGateIds.join(', ')} · Pass rate{' '}
                              {Math.round(item.passRate * 100)}% · {formatDate(item.createdAt)}
                            </p>
                          </div>

                          <div className="flex flex-wrap gap-2">
                            {item.auditId && packStatus && (
                              <button
                                onClick={() => cycleFixpackStatus(item.auditId!, item.fixpackId)}
                                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs transition-colors ${
                                  packStatus === 'validated'
                                    ? 'ui-accent-border-strong ui-accent-text ui-accent-bg-soft hover:bg-[color:var(--accent-bg-strong)]'
                                    : packStatus === 'in-progress'
                                      ? 'ui-accent-border-strong ui-accent-text ui-accent-bg-soft hover:bg-[color:var(--accent-bg-strong)]'
                                      : 'border-white/12 bg-charcoal text-white/60 hover:text-white'
                                }`}
                                type="button"
                                title="Cycle status: open → in-progress → validated"
                              >
                                <CheckCircle className="w-3.5 h-3.5" />
                                {packStatus === 'validated'
                                  ? 'Reopen'
                                  : packStatus === 'in-progress'
                                    ? 'Mark done'
                                    : 'Start'}
                              </button>
                            )}
                            <button
                              onClick={
                                canRunFixpack
                                  ? () =>
                                      navigate(
                                        `/app/score-fix?source=ops-queue&report=${encodeURIComponent(item.auditId || item.reportId)}&url=${encodeURIComponent(item.url)}`
                                      )
                                  : undefined
                              }
                              disabled={!canRunFixpack}
                              className="inline-flex items-center gap-1.5 rounded-lg btn-cta-primary px-3 py-2 text-xs font-bold disabled:opacity-45 disabled:cursor-not-allowed"
                              title={
                                canRunFixpack
                                  ? 'Run fix pack'
                                  : 'Upgrade to Alignment to run this fixpack instantly, or use /guide#manual-fixpack-steps for the manual path.'
                              }
                              type="button"
                            >
                              <Wand2 className="w-3.5 h-3.5" />
                              {canRunFixpack ? 'Run fixpack' : 'Unlock fixpack'}
                            </button>
                            <button
                              onClick={() =>
                                void startDirectReaudit({
                                  id: item.reportId,
                                  auditId: item.auditId,
                                  name: item.url,
                                  url: item.url,
                                  score: item.score,
                                  createdAt: item.createdAt,
                                  status: 'completed',
                                  type: 'full',
                                  timestamp: Date.parse(item.createdAt),
                                })
                              }
                              className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-charcoal px-3 py-2 text-xs text-white/70 hover:text-white transition-colors"
                              type="button"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              Re-audit
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {compareTargets.length > 0 &&
              baselineReport &&
              comparisonReport &&
              comparisonInsights && (
                <section className="brand-bar-top card-charcoal rounded-2xl p-5 sm:p-6 mb-8">
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div className="max-w-3xl">
                      <div className="inline-flex items-center gap-2 rounded-full border ui-accent-border-soft ui-accent-bg-soft px-3 py-1 text-[11px] uppercase tracking-wide ui-accent-text-soft">
                        <ArrowUpDown className="w-3.5 h-3.5" />
                        Compare two audits
                      </div>
                      <h3 className="mt-3 text-xl font-semibold text-white">
                        Validate movement on the same target before presenting results
                      </h3>
                      <p className="mt-2 text-sm leading-7 text-white/60">
                        Compare historical scans for one URL to explain exactly what changed and why
                        the score moved.
                      </p>
                    </div>

                    <div className="grid gap-2 sm:grid-cols-2 lg:w-auto">
                      <button
                        onClick={() => {
                          if (!activeCompareTarget) return;
                          void startDirectReaudit({
                            id: `compare_${activeCompareTarget.key}`,
                            auditId: undefined,
                            name: `${activeCompareTarget.url} Analysis`,
                            url: activeCompareTarget.url,
                            score: comparisonReport?.score || baselineReport?.score || 0,
                            createdAt:
                              comparisonReport?.createdAt ||
                              baselineReport?.createdAt ||
                              new Date().toISOString(),
                            status: 'completed',
                            type: 'full',
                            timestamp:
                              comparisonReport?.timestamp ||
                              baselineReport?.timestamp ||
                              new Date().getTime(),
                          });
                        }}
                        className="inline-flex items-center justify-center gap-2 rounded-xl btn-cta-primary px-4 py-2.5 text-xs font-bold"
                        type="button"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Re-audit target
                      </button>
                      <button
                        onClick={() =>
                          navigate(
                            `/app/score-fix?source=reports-compare&url=${encodeURIComponent(activeCompareTarget?.url || '')}`
                          )
                        }
                        className="inline-flex items-center justify-center gap-2 rounded-xl btn-cta-secondary px-4 py-2.5 text-xs font-semibold"
                        type="button"
                      >
                        <Wand2 className="w-3.5 h-3.5" />
                        Route to Score Fix
                      </button>
                    </div>
                  </div>

                  <div className="mt-5 grid gap-3 lg:grid-cols-3">
                    <label className="flex flex-col gap-2 text-xs text-white/60">
                      Target URL
                      <select
                        value={compareTargetKey}
                        onChange={(event) => setCompareTargetKey(event.target.value)}
                        className="rounded-lg border border-white/10 bg-charcoal px-3 py-2 text-sm text-white/85"
                      >
                        {compareTargets.map((target) => (
                          <option key={target.key} value={target.key}>
                            {target.url}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="flex flex-col gap-2 text-xs text-white/60">
                      Baseline audit
                      <select
                        value={baselineReportId}
                        onChange={(event) => setBaselineReportId(event.target.value)}
                        className="rounded-lg border border-white/10 bg-charcoal px-3 py-2 text-sm text-white/85"
                      >
                        {compareReportOptions.map((report) => (
                          <option key={report.id} value={report.id}>
                            {formatScanLabel(scanOrdinalByReportId[report.id] || 1)} ·{' '}
                            {formatDate(report.createdAt)} {formatTime(report.createdAt)} ·{' '}
                            {report.score}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="flex flex-col gap-2 text-xs text-white/60">
                      Comparison audit
                      <select
                        value={comparisonReportId}
                        onChange={(event) => setComparisonReportId(event.target.value)}
                        className="rounded-lg border border-white/10 bg-charcoal px-3 py-2 text-sm text-white/85"
                      >
                        {compareReportOptions.map((report) => (
                          <option key={report.id} value={report.id}>
                            {formatScanLabel(scanOrdinalByReportId[report.id] || 1)} ·{' '}
                            {formatDate(report.createdAt)} {formatTime(report.createdAt)} ·{' '}
                            {report.score}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-xl border border-white/10 bg-charcoal-deep p-3">
                      <p className="text-[10px] uppercase tracking-wide text-white/45">
                        Score delta
                      </p>
                      <p
                        className={`mt-1 text-xl font-bold ${comparisonInsights.scoreDelta > 0 ? 'ui-accent-text' : comparisonInsights.scoreDelta < 0 ? 'text-red-300' : 'text-white'}`}
                      >
                        {formatDelta(comparisonInsights.scoreDelta)}
                      </p>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-charcoal-deep p-3">
                      <p className="text-[10px] uppercase tracking-wide text-white/45">
                        Pass checks
                      </p>
                      <p
                        className={`mt-1 text-xl font-bold ${comparisonInsights.passDelta >= 0 ? 'ui-accent-text' : 'text-red-300'}`}
                      >
                        {formatDelta(comparisonInsights.passDelta)}
                      </p>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-charcoal-deep p-3">
                      <p className="text-[10px] uppercase tracking-wide text-white/45">
                        Warn checks
                      </p>
                      <p
                        className={`mt-1 text-xl font-bold ${comparisonInsights.warnDelta <= 0 ? 'ui-accent-text' : 'ui-accent-text'}`}
                      >
                        {formatDelta(comparisonInsights.warnDelta)}
                      </p>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-charcoal-deep p-3">
                      <p className="text-[10px] uppercase tracking-wide text-white/45">
                        Fail checks
                      </p>
                      <p
                        className={`mt-1 text-xl font-bold ${comparisonInsights.failDelta <= 0 ? 'ui-accent-text' : 'text-red-300'}`}
                      >
                        {formatDelta(comparisonInsights.failDelta)}
                      </p>
                    </div>
                  </div>

                  {comparisonInsights.gateDiff.length > 0 && (
                    <div className="mt-5 rounded-xl border border-white/10 bg-charcoal-deep overflow-hidden">
                      <div className="px-4 py-3 border-b border-white/10">
                        <p className="text-[10px] uppercase tracking-wide text-white/45 font-semibold">
                          Strict rubric gate delta
                        </p>
                      </div>
                      <div className="max-w-full overflow-x-auto">
                        <table className="min-w-[640px] w-full text-xs">
                          <thead>
                            <tr className="border-b border-white/5">
                              <th className="text-left px-4 py-3 text-white/40 font-medium">
                                Gate
                              </th>
                              <th className="text-center px-4 py-3 text-white/40 font-medium">
                                Baseline
                              </th>
                              <th className="text-center px-4 py-3 text-white/40 font-medium">
                                Latest
                              </th>
                              <th className="text-center px-4 py-3 text-white/40 font-medium">
                                Delta
                              </th>
                              <th className="text-center px-4 py-3 text-white/40 font-medium">
                                Status
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {comparisonInsights.gateDiff.map((row) => (
                              <tr
                                key={row.id}
                                className="border-b border-white/5 last:border-0 hover:bg-white/5"
                              >
                                <td className="px-4 py-3 text-white/75">{row.label}</td>
                                <td className="px-4 py-3 text-center text-white/55">
                                  {row.baselineScore}
                                </td>
                                <td className="px-4 py-3 text-center text-white/75">
                                  {row.comparisonScore}
                                </td>
                                <td
                                  className={`px-4 py-3 text-center font-semibold ${row.delta > 0 ? 'ui-accent-text' : row.delta < 0 ? 'text-red-300' : 'text-white/45'}`}
                                >
                                  {formatDelta(row.delta)}
                                </td>
                                <td className="px-4 py-3 text-center">
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${
                                      row.comparisonStatus === 'pass'
                                        ? 'ui-accent-bg-strong ui-accent-text'
                                        : row.comparisonStatus === 'warn'
                                          ? 'ui-accent-bg-strong ui-accent-text'
                                          : 'bg-red-500/15 text-red-300'
                                    }`}
                                  >
                                    {row.comparisonStatus}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  <div className="mt-5 grid gap-3 lg:grid-cols-2">
                    <div className="rounded-xl border ui-accent-border-soft ui-accent-bg-soft p-4">
                      <p className="text-xs uppercase tracking-wide ui-accent-text-soft">
                        Why score moved (positive)
                      </p>
                      <div className="mt-2 space-y-2 text-xs leading-6 ui-accent-text-faint">
                        {comparisonInsights.positiveSignals.map((signal) => (
                          <p key={signal}>• {signal}</p>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-xl border ui-accent-border-soft ui-accent-bg-soft p-4">
                      <p className="text-xs uppercase tracking-wide ui-accent-text-soft">
                        Risk regression signals
                      </p>
                      <div className="mt-2 space-y-2 text-xs leading-6 ui-accent-text-faint">
                        {comparisonInsights.riskSignals.length > 0 ? (
                          comparisonInsights.riskSignals.map((signal) => (
                            <p key={signal}>• {signal}</p>
                          ))
                        ) : (
                          <p>• No clear regression signal detected between the selected scans.</p>
                        )}
                      </div>
                    </div>
                  </div>

                  <p className="mt-4 text-xs text-white/55">
                    Time elapsed between selected scans: {comparisonInsights.elapsedDays} day
                    {comparisonInsights.elapsedDays === 1 ? '' : 's'}. Keep the target fixed to
                    ensure the delta is attributable to implemented changes.
                  </p>
                </section>
              )}

            {timelineTargets.length > 0 && activeTimelineTarget && timelineCursorReport && (
              <section className="brand-bar-top card-charcoal rounded-2xl p-5 sm:p-6 mb-8">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div>
                    <div className="inline-flex items-center gap-2 rounded-full border ui-accent-border-soft ui-accent-bg-soft px-3 py-1 text-[11px] uppercase tracking-wide ui-accent-text-soft">
                      <ArrowUpDown className="w-3.5 h-3.5" />
                      Timeline scrubber
                    </div>
                    <h3 className="mt-3 text-lg font-semibold text-white">
                      Replay report events by timeline cursor
                    </h3>
                    <p className="mt-1 text-sm text-white/60">
                      The report list is rendered from an immutable event stream and clipped at the
                      selected cursor point.
                    </p>
                  </div>

                  <div className="grid w-full gap-3 sm:grid-cols-2 lg:w-[26rem]">
                    <label className="flex flex-col gap-2 text-xs text-white/60">
                      Target URL
                      <select
                        value={timelineState.targetKey}
                        onChange={(event) =>
                          dispatchTimeline({
                            type: 'set-target',
                            targetKey: event.target.value,
                            maxCursor: Math.max(
                              0,
                              (timelineTargets.find((target) => target.key === event.target.value)
                                ?.events.length || 1) - 1
                            ),
                          })
                        }
                        className="rounded-lg border border-white/10 bg-charcoal px-3 py-2 text-sm text-white/85"
                      >
                        {timelineTargets.map((target) => (
                          <option key={target.key} value={target.key}>
                            {target.url}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="flex flex-col gap-2 text-xs text-white/60">
                      Cursor
                      <input
                        type="range"
                        min={0}
                        max={Math.max(0, timelineEvents.length - 1)}
                        value={timelineCursor}
                        onChange={(event) =>
                          dispatchTimeline({
                            type: 'set-cursor',
                            cursor: Number(event.target.value),
                            maxCursor: Math.max(0, timelineEvents.length - 1),
                          })
                        }
                        className="accent-[color:var(--accent-primary)]"
                      />
                    </label>
                  </div>
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-3">
                  <div className="rounded-xl border border-white/10 bg-charcoal-deep p-3">
                    <p className="text-[10px] uppercase tracking-wide text-white/45">Event</p>
                    <p className="mt-1 text-sm font-semibold text-white">
                      {formatScanLabel(timelineCursor + 1)} of {timelineEvents.length}
                    </p>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-charcoal-deep p-3">
                    <p className="text-[10px] uppercase tracking-wide text-white/45">Timestamp</p>
                    <p className="mt-1 text-sm font-semibold text-white">
                      {formatDate(timelineCursorReport.createdAt)}{' '}
                      {formatTime(timelineCursorReport.createdAt)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-charcoal-deep p-3">
                    <p className="text-[10px] uppercase tracking-wide text-white/45">Score delta</p>
                    <p
                      className={`mt-1 text-sm font-semibold ${
                        timelinePreviousReport
                          ? timelineCursorReport.score - timelinePreviousReport.score > 0
                            ? 'ui-accent-text'
                            : timelineCursorReport.score - timelinePreviousReport.score < 0
                              ? 'text-red-300'
                              : 'text-white'
                          : 'text-white/70'
                      }`}
                    >
                      {timelinePreviousReport
                        ? formatDelta(timelineCursorReport.score - timelinePreviousReport.score)
                        : 'N/A'}
                    </p>
                  </div>
                </div>
              </section>
            )}

            {/* Reports List */}
            <div className="min-w-0 space-y-3">
              <SubtlePagination
                page={reportPage}
                totalPages={reportTotalPages}
                onPageChange={setReportPage}
                itemLabel="reports"
              />

              <motion.div
                key={`reports-page-${reportPage}`}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, ease: 'easeOut' }}
                className="space-y-3"
              >
                {pagedReports.map((report) => (
                  <div
                    key={report.id}
                    id={report.auditId ? `report-${report.auditId}` : undefined}
                    className={`card-charcoal min-w-0 rounded-2xl p-4 sm:p-5 transition-all ${report.status === 'completed' ? getScoreAccentClass(report.score) : 'border-l-[3px] border-l-white/10'}`}
                  >
                    <div className="flex min-w-0 flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
                      {/* Left: Identity and meta */}
                      <div className="flex min-w-0 items-start gap-3">
                        {/* Score ring */}
                        {report.status === 'completed' && (
                          <div
                            className={`flex-shrink-0 w-14 h-14 rounded-xl flex flex-col items-center justify-center ${getScoreChipClass(report.score)}`}
                          >
                            <span className="text-xl leading-none font-extrabold">
                              {report.score}
                            </span>
                            <span className="text-[9px] font-semibold uppercase tracking-wide opacity-80 mt-0.5">
                              {getScoreLabel(report.score)}
                            </span>
                          </div>
                        )}
                        {report.status === 'processing' && (
                          <div className="flex-shrink-0 w-14 h-14 rounded-xl bg-charcoal-light flex items-center justify-center">
                            <Spinner className="w-5 h-5" />
                          </div>
                        )}

                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <h3 className="font-semibold text-white text-sm">{report.name}</h3>
                            {getStatusIcon(report.status)}
                            {consolidatedMetaByReportId[report.id]?.scanCount > 1 && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] ui-accent-bg-subtle border ui-accent-border-strong ui-accent-text">
                                {consolidatedMetaByReportId[report.id].scanCount} scans
                              </span>
                            )}
                          </div>
                          <p className="text-xs ui-accent-text break-all mt-0.5">{report.url}</p>
                          {report.summary && (
                            <p className="mt-1.5 text-xs leading-5 text-white/55 max-w-2xl line-clamp-2">
                              {report.summary}
                            </p>
                          )}
                          <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-white/50">
                            <span className="flex items-center gap-1">
                              <Calendar className="w-3 h-3" />
                              {formatDate(report.createdAt)}
                            </span>
                            <span className="flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              {formatTime(report.createdAt)}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-charcoal-solid text-white/50 uppercase text-[9px] tracking-wide">
                              {report.type}
                            </span>
                            {report.seoSummary && (
                              <span className="flex items-center gap-1.5">
                                <span
                                  title="Evidence Criteria Passed"
                                  className="px-1.5 py-0.5 rounded ui-accent-bg-subtle border ui-accent-border-strong ui-accent-text"
                                >
                                  ✓ {report.seoSummary.pass}
                                </span>
                                <span
                                  title="Improvement Opportunities"
                                  className="px-1.5 py-0.5 rounded ui-accent-bg-subtle border ui-accent-border-strong ui-accent-text"
                                >
                                  ⚠ {report.seoSummary.warn}
                                </span>
                                <span
                                  title="Blocking Issues"
                                  className="px-1.5 py-0.5 rounded bg-red-900/30 border border-red-500/30 text-red-300"
                                >
                                  ✗ {report.seoSummary.fail}
                                </span>
                                <InfoTip text="Evidence Criteria Passed · Improvement Opportunities · Blocking Issues, signals that affect AI citation readiness." />
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Right: Action strip */}
                      <div className="flex flex-wrap items-center gap-2 xl:flex-nowrap xl:ml-4">
                        {/* Primary: Re-analyze */}
                        <ButtonTooltip tip="Run a fresh audit on this URL with the latest AI models">
                          <button
                            onClick={() => void startDirectReaudit(report)}
                            className="inline-flex items-center gap-1.5 rounded-lg btn-cta-primary px-3 py-1.5 text-xs font-bold"
                            title="Re-analyze this URL"
                            type="button"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Re-analyze
                          </button>
                        </ButtonTooltip>

                        {/* Score Fix for low scores */}
                        {report.status === 'completed' && report.score < 75 && (
                          <ButtonTooltip tip="Get an AI-generated fix plan to raise this score above 75">
                            <button
                              onClick={
                                canRunFixpack
                                  ? () =>
                                      navigate(
                                        `/app/score-fix?source=reports&report=${encodeURIComponent(report.auditId || report.id)}&url=${encodeURIComponent(report.url)}`
                                      )
                                  : undefined
                              }
                              disabled={!canRunFixpack}
                              className="inline-flex items-center gap-1.5 rounded-lg btn-cta-secondary px-3 py-1.5 text-xs font-semibold disabled:opacity-45 disabled:cursor-not-allowed"
                              title={
                                canRunFixpack
                                  ? 'Open Score Fix fixes'
                                  : 'This evidence is parsed. Upgrade to Alignment to generate this fixpack instantly, or use /guide#manual-fixpack-steps.'
                              }
                              type="button"
                            >
                              <Wand2 className="w-3.5 h-3.5" />
                              {canRunFixpack ? 'Fix Score' : 'Fix Score (Locked)'}
                            </button>
                          </ButtonTooltip>
                        )}

                        {/* Compare */}
                        <ButtonTooltip tip="Compare this URL side-by-side with competitors">
                          <button
                            onClick={() =>
                              navigate(`/compare?url=${encodeURIComponent(report.url)}`)
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-charcoal px-3 py-1.5 text-xs text-white/70 hover:text-white transition-colors"
                            title="Open competitor comparison"
                            type="button"
                          >
                            <TrendingUp className="w-3.5 h-3.5" />
                            Compare
                          </button>
                        </ButtonTooltip>

                        {/* Icon actions */}
                        <div className="flex items-center gap-1.5 ml-1">
                          <ButtonTooltip
                            tip="Open export options: client report, workflow data, or ongoing monitoring"
                            position="bottom"
                          >
                            <button
                              onClick={() => openExportWorkflow(report)}
                              disabled={report.status !== 'completed' || exportingId === report.id}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-charcoal hover:bg-charcoal-light transition-colors px-2 py-1.5 text-[11px] font-semibold text-white/65 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed"
                              title="Export"
                              type="button"
                            >
                              {exportingId === report.id ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <Download className="w-4 h-4" />
                              )}
                              Export
                              <ChevronDown className="w-3.5 h-3.5" />
                            </button>
                          </ButtonTooltip>
                          <ButtonTooltip
                            tip="Generate a shareable public link for this audit"
                            position="bottom"
                          >
                            <button
                              onClick={() => handleShare(report)}
                              disabled={report.status !== 'completed' || sharingId === report.id}
                              className="p-1.5 rounded-lg bg-charcoal hover:bg-charcoal-light transition-colors text-white/45 hover:text-[color:var(--accent-text)] disabled:opacity-30 disabled:cursor-not-allowed"
                              title="Share public link"
                              aria-label="Share public link"
                              type="button"
                            >
                              {sharingId === report.id ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <Share2 className="w-4 h-4" />
                              )}
                            </button>
                          </ButtonTooltip>
                          <ButtonTooltip
                            tip="Copy a text summary of key findings to your clipboard"
                            position="bottom"
                          >
                            <button
                              onClick={() => copyExecutiveSummary(report)}
                              disabled={report.status !== 'completed'}
                              className="p-1.5 rounded-lg bg-charcoal hover:bg-charcoal-light transition-colors text-white/45 hover:text-[color:var(--accent-text)] disabled:opacity-30 disabled:cursor-not-allowed"
                              title="Copy executive summary"
                              aria-label="Copy executive summary"
                              type="button"
                            >
                              <Copy className="w-4 h-4" />
                            </button>
                          </ButtonTooltip>
                          <ButtonTooltip tip="Permanently remove this report" position="bottom">
                            <button
                              onClick={() => void deleteReport(report)}
                              disabled={deletingId === report.id}
                              className="p-1.5 rounded-lg bg-charcoal hover:bg-red-900/20 transition-colors text-white/35 hover:text-red-300/80 disabled:opacity-30 disabled:cursor-not-allowed"
                              title="Delete report"
                              aria-label="Delete report"
                              type="button"
                            >
                              {deletingId === report.id ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <Trash2 className="w-4 h-4" />
                              )}
                            </button>
                          </ButtonTooltip>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </motion.div>

              <SubtlePagination
                page={reportPage}
                totalPages={reportTotalPages}
                onPageChange={setReportPage}
                itemLabel="reports"
              />

              {cursorScopedDisplayedReports.length === 0 && (
                <div className="text-center py-16">
                  <FileText className="w-12 h-12 text-white/70 mx-auto mb-4" />
                  <p className="text-white/55 text-lg font-medium">No reports yet</p>
                  <p className="text-white/60 text-sm mt-1">
                    Reports are created from completed audits. Each report turns scan evidence into a readable summary you can revisit, share, or use as a remediation plan. Run an analysis from the{' '}
                    <button
                      onClick={() => navigate('/app/analyze')}
                      className="ui-accent-text-strong hover:underline"
                      type="button"
                    >
                      audit page
                    </button>{' '}
                    to generate your first report.
                  </p>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {(reauditLoading || reauditResult || reauditError) && reauditTarget && (
        <>
          <div className="fixed inset-0 z-[95] bg-black/72 backdrop-blur-sm" aria-hidden="true" />

          <div className="fixed left-4 top-4 z-[111] w-full max-w-md rounded-2xl border border-cyan-400/20 bg-slate-950/92 p-4 shadow-2xl shadow-cyan-950/30 lg:left-6 lg:top-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-2 rounded-full border border-cyan-400/20 bg-cyan-400/10 px-3 py-1 text-[11px] uppercase tracking-[0.22em] text-cyan-200">
                  <Cpu className="h-3.5 w-3.5" />
                  AI Interpretability &amp; Citation Readiness Re-audit
                </div>
                <p className="mt-3 text-sm font-semibold text-white">{reauditNarrative.eyebrow}</p>
                <p className="mt-1 break-all text-xs text-white/45">{reauditTarget.url}</p>
              </div>
              <button
                onClick={resetReauditOverlay}
                className="rounded-full border border-white/10 p-2 text-white/55 transition-colors hover:border-white/20 hover:text-white"
                title="Close re-audit overlay"
                aria-label="Close re-audit overlay"
                type="button"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
              <div className="flex items-center justify-between gap-3 text-xs text-white/55">
                <span>Live progress</span>
                <span className="font-mono text-cyan-200">
                  {Math.round(reauditProgressPercent)}%
                </span>
              </div>
              <progress
                className="mt-2 h-2 w-full rounded-full accent-cyan-300"
                max={100}
                value={Math.max(4, Math.min(100, Math.round(reauditProgressPercent)))}
              />
            </div>

            <ol className="mt-4 space-y-2 text-sm text-white/78">
              {reauditNarrative.detail.map((item, index) => (
                <li key={`${reauditNarrative.eyebrow}-${index}`} className="flex items-start gap-2">
                  <span className="mt-[2px] inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-cyan-400/12 text-[11px] font-semibold text-cyan-200">
                    {index + 1}
                  </span>
                  <span>{item}</span>
                </li>
              ))}
            </ol>

            <div className="mt-4 rounded-2xl border ui-accent-border-subtle ui-accent-bg-subtle px-3 py-2.5 text-sm italic ui-accent-text-faint">
              <div className="flex items-start gap-2">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 ui-accent-text-soft" />
                <p>{reauditNarrative.quote}</p>
              </div>
            </div>

            {reauditError && !reauditLoading && !reauditResult && (
              <div className="mt-4 rounded-2xl border border-rose-400/20 bg-rose-500/10 p-3 text-sm text-rose-100">
                <p className="font-semibold">Re-audit failed</p>
                <p className="mt-1 text-rose-100/85">{reauditError}</p>
                <div className="mt-3 flex items-center gap-2">
                  <button
                    onClick={() => void startDirectReaudit(reauditTarget)}
                    className="inline-flex items-center gap-2 rounded-xl border border-rose-300/25 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-100 transition-colors hover:bg-rose-500/20"
                    type="button"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Retry re-audit
                  </button>
                  <button
                    onClick={resetReauditOverlay}
                    className="rounded-xl border border-white/10 px-3 py-2 text-xs font-semibold text-white/70 transition-colors hover:text-white"
                    type="button"
                  >
                    Close
                  </button>
                </div>
              </div>
            )}
          </div>

          {!reauditError || reauditLoading || reauditResult ? (
            <div className="relative z-[110]">
              <AnalyzeCognitionView
                loading={reauditLoading}
                step={reauditProgress.step}
                progressPercent={reauditProgressPercent}
                result={reauditResult}
                error={reauditError}
                onSubmit={() => {
                  // Reports triggers re-audits directly; no idle form entry here.
                }}
                onReset={resetReauditOverlay}
                progressArtifacts={reauditProgress.artifacts}
                timelineScanId={reauditResult?.timeline_scan_id || reauditProgress.requestId}
                timelineEvents={reauditTimelineEvents}
              />
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

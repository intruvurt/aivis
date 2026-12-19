import React, { useEffect, useMemo, useState } from 'react';
import { EmptyStateDashboard, EmptyStateScanHistory } from '../components/EmptyState.js';
import AeoContextPanel from '../components/AeoContextPanel.js';
import ScoreRing from '../components/ScoreRing.js';
import ScoringCoverageNote, { type ScoringCoverageInput } from '../components/scoring/ScoringCoverageNote.js';
import CategoryBreakdown, { deriveCategoryGrades } from '../components/CategoryBreakdown.js';
import { useAnalysisStore } from '../stores/analysisStore.js';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  BarChart3,
  Check,
  ClipboardList,
  Clock3,
  Copy,
  Gauge,
  Globe,
  Loader2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import Spinner from '../components/Spinner.js';
import AppPageFrame from '../components/AppPageFrame.js';
import ConversionCTA from '../components/ConversionCTA.js';
import FeatureInstruction, { InfoTip } from '../components/FeatureInstruction.js';
import OptimizedImage from '../components/OptimizedImage.js';
import { useAuthStore } from '../stores/authStore.js';
import useFeatureStatus from '../hooks/useFeatureStatus.js';
import { useScrollReveal } from '../hooks/useScrollReveal.js';
import { useCountUp } from '../hooks/useCountUp.js';
import { apiFetch } from '../utils/api.js';
import { useActiveSite, withSiteId } from '../utils/siteScope.js';
import { uiTierFromCanonical } from '@aivis/shared-types';
import { getClientTierLimits } from '../lib/clientTierLimits.js';
import { usePageMeta } from '../hooks/usePageMeta.js';
import PageQASection from '../components/PageQASection.js';
import { buildFaqSchema, buildWebPageSchema } from '../lib/seoSchema.js';
import { CITE_LEDGER_WEIGHT_SUMMARY } from '../config/citeLedgerDimensions.js';

const DASHBOARD_FAQ = [
  {
    question: 'What does AI visibility mean and why does it matter?',
    answer:
      'AI visibility measures how likely your website, brand, or content is to appear in AI-generated answers from platforms like ChatGPT, Perplexity, Claude, and Google AI Overview. Unlike traditional search rankings which track click positions, AI visibility tracks whether your content is being cited, mentioned, or used as source material when users ask questions in conversational AI interfaces. As AI-generated answers increasingly answer queries without a search click, brands invisible to AI answer engines lose discovery channels entirely \u2014 even if their SEO rankings remain strong.',
  },
  {
    question: 'How is my AI visibility score calculated?',
    answer: `Your score is a composite of ten evidence-backed scoring families: ${CITE_LEDGER_WEIGHT_SUMMARY}. Each dimension maps to specific evidence items detected during the live page crawl. Hard-blocker caps apply when critical signals are missing - for example, a single hard blocker caps the score at 79, and three or more hard blockers cap it at 59. The deterministic scoring engine produces the same result for the same page state every time.`,
  },
  {
    question: 'What should I do first after my initial audit?',
    answer:
      'Start with the highest-impact recommendations in your audit report \u2014 typically the top three items flagged as Critical or High priority. These usually relate to entity clarity (does your homepage clearly state what your business does, for whom, and with what outcomes), answer block presence (do you have dedicated sections that directly answer common questions about your product or service), and evidence specificity (do your claims include numbers, comparisons, or verifiable facts that AI can extract as authoritative specifics). Fixing these three categories typically produces the largest score improvement in the shortest time.',
  },
  {
    question: 'How many scans do I get and when do they reset?',
    answer:
      'Your monthly scan allocation resets on your billing cycle date. The exact count depends on your plan: Observer (free) gets 3 scans per month, Starter gets 30, Alignment gets 100, and Signal gets 400. Each scan runs the full AI visibility pipeline against one URL. Credits are not carried over between months. You can monitor your remaining scans in the dashboard header usage indicator at any time.',
  },
  {
    question: 'Can I scan the same URL multiple times?',
    answer:
      'Yes. Re-scanning the same URL after making content or structural changes is how you measure improvement. Each scan runs a fresh analysis against the live URL, so changes you make to your page between scans are reflected in subsequent results. Running a baseline scan before making changes and a follow-up scan after is the recommended workflow for validating the impact of specific AEO improvements.',
  },
  {
    question: 'Where can I find my past audit results?',
    answer:
      'Your audit history appears in the Recent Audits section of the dashboard and in the full Audit History view (linked from the sidebar). Each audit shows the URL, the date analyzed, and the visibility score at the time of the scan. Clicking into any past audit opens the full report with the original analysis, recommendations, and evidence breakdown \u2014 even if the page has changed since. Report history retention depends on your plan tier.',
  },
];

const DASHBOARD_VISUALS = [
  {
    src: '/images/platform/aivis-cite-ledger-dashboard.webp',
    srcSet:
      '/images/platform/aivis-cite-ledger-dashboard-960.webp 960w, /images/platform/aivis-cite-ledger-dashboard.webp 1200w',
    alt: 'AiVIS dashboard evidence overview with visibility diagnostics.',
    width: 930,
    height: 674,
    label: 'Command center snapshot',
  },
  {
    src: '/images/platform/aivis-cite-ledger-entity-clarity.webp',
    srcSet:
      '/images/platform/aivis-cite-ledger-entity-clarity-960.webp 960w, /images/platform/aivis-cite-ledger-entity-clarity.webp 1200w',
    alt: 'Entity clarity confidence bar used for citation readiness scoring.',
    width: 1079,
    height: 236,
    label: 'Entity clarity lane',
  },
  {
    src: '/images/platform/aivis-cite-ledger-web-presence.webp',
    srcSet:
      '/images/platform/aivis-cite-ledger-web-presence-960.webp 960w, /images/platform/aivis-cite-ledger-web-presence.webp 1200w',
    alt: 'Web presence matrix used to identify weak citation surfaces.',
    width: 1168,
    height: 784,
    label: 'Web presence evidence map',
  },
];

type AuditRecord = {
  _id?: string;
  id?: string;
  url?: string;
  createdAt?: string;
  created_at?: string;
  status?: string;
  overallScore?: number;
  visibility_score?: number;
  visibilityStatus?: string;
  scoring_coverage?: ScoringCoverageInput | null;
};

function normalizeAudits(payload: any): AuditRecord[] {
  const raw = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.audits)
      ? payload.audits
      : Array.isArray(payload?.data)
        ? payload.data
        : [];

  return raw.map((item: any) => ({
    _id: item?._id || item?.id,
    id: item?.id || item?._id,
    url: item?.url,
    createdAt: item?.createdAt || item?.created_at,
    created_at: item?.created_at || item?.createdAt,
    status: item?.status || 'completed',
    overallScore:
      typeof item?.overallScore === 'number'
        ? item.overallScore
        : typeof item?.visibility_score === 'number'
          ? item.visibility_score
          : undefined,
    visibility_score:
      typeof item?.visibility_score === 'number'
        ? item.visibility_score
        : typeof item?.overallScore === 'number'
          ? item.overallScore
          : undefined,
    visibilityStatus: item?.visibilityStatus || item?.summary,
    scoring_coverage: item?.scoring_coverage ?? null,
  }));
}

const DOMAIN_COLORS = [
  'bg-orange-400',
  'ui-accent-bg-bar',
  'ui-accent-bg-bar',
  'ui-accent-bg-bar',
  'bg-rose-400',
  'ui-accent-bg-bar',
  'bg-sky-400',
  'bg-fuchsia-400',
  'bg-lime-400',
  'ui-accent-bg-bar',
  'bg-teal-400',
  'bg-pink-400',
];

function domainColor(url: string): string {
  try {
    const host = new URL(url.startsWith('http') ? url : `https://${url}`).hostname.replace(
      /^www\./,
      ''
    );
    let hash = 0;
    for (let i = 0; i < host.length; i++) hash = ((hash << 5) - hash + host.charCodeAt(i)) | 0;
    return DOMAIN_COLORS[Math.abs(hash) % DOMAIN_COLORS.length];
  } catch {
    return DOMAIN_COLORS[0];
  }
}

function domainLabel(url: string): string {
  try {
    return new URL(url.startsWith('http') ? url : `https://${url}`).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function getCurrentQuarterSlug(date = new Date()): string {
  const quarter = Math.floor(date.getMonth() / 3) + 1;
  return `q${quarter}-${date.getFullYear()}`;
}

function extractShareSlugFromPath(pathOrUrl: string): string {
  if (!pathOrUrl) return '';
  const value = String(pathOrUrl).trim();
  if (!value) return '';

  const parsePath = (pathname: string): string => {
    const parts = pathname.split('/').filter(Boolean);
    if (parts.length === 0) return '';
    if (parts[0] === 'audits') return parts[1] || '';
    if (parts[0] === 's' && parts[1] === 'observe') return parts[2] || '';
    return parts[parts.length - 1] || '';
  };

  try {
    if (/^https?:\/\//i.test(value)) {
      return parsePath(new URL(value).pathname);
    }
    return parsePath(value.startsWith('/') ? value : `/${value}`);
  } catch {
    return '';
  }
}

function buildVanityShareUrl(
  origin: string,
  slug: string,
  _track?: string,
  _period?: string
): string {
  const safeOrigin = origin.replace(/\/$/, '');
  const safeSlug = encodeURIComponent(slug);
  return `${safeOrigin}/reports/public/${safeSlug}`;
}

function buildShareTemplatePack(args: {
  brandName: string;
  linkBase: string;
  period: string;
}): string {
  const { brandName, linkBase, period } = args;
  const visibilityAuditUrl = buildVanityShareUrl(linkBase, brandName, 'visibility-audit', period);
  const fixpackUrl = buildVanityShareUrl(linkBase, brandName, 'fixpack-structural-cleanup', period);
  const driftAlertUrl = buildVanityShareUrl(linkBase, brandName, 'drift-alert', period);
  const integrityUrl = buildVanityShareUrl(linkBase, brandName, 'brand-integrity', period);
  const readinessUrl = buildVanityShareUrl(linkBase, brandName, 'brand-readiness', period);

  return [
    'LinkedIn/X (Proof-of-Work):',
    `Just ran a forensic AI visibility audit for ${brandName}.`,
    'Most audits tell you how you rank. Our engine tells you how AI models actually understand your brand.',
    'Found entity drift impacting citation rates. Full audit, evidence ledger, and active fixpack below:',
    visibilityAuditUrl,
    '#AEO #AISearch #VisibilityEngineering',
    '',
    'Slack/Discord (Technical Insight):',
    `Team update for ${brandName}: forensic scan complete.`,
    'Mapped structural bottlenecks blocking citation rates in Perplexity/ChatGPT.',
    'BRAG identifiers + JSON-LD remediation path:',
    fixpackUrl,
    '',
    'SMS (Urgency Check-in):',
    `Just audited ${brandName} for AI citation readiness.`,
    'Found entity-mapping gaps impacting visibility. Evidence + fix path:',
    driftAlertUrl,
    '',
    'LinkedIn/Social (Brand Integrity, non-technical):',
    `AI Reputation Scan complete for ${brandName}.`,
    'We audited how AI synthesizes and trusts your brand representation, then mapped correction paths.',
    'Live evidence:',
    integrityUrl,
    '#BrandReputation #AI #DigitalStrategy #AnswerEngine',
    '',
    'Client Update (non-technical):',
    `Hi team, we completed a representation check for ${brandName} across ChatGPT/Perplexity.`,
    'Core identity is strong, and we identified a clear brand correction path where model output was vague.',
    'Clean report + correction path:',
    readinessUrl,
  ].join('\n');
}

export default function Dashboard() {
  const [audits, setAudits] = useState<AuditRecord[]>([]);
  // Picked site in the top bar; null means no site picked (all audits).
  const activeSite = useActiveSite();
  const activeSiteId = activeSite?.id ?? null;
  const [loading, setLoading] = useState(true);
  const [platformStats, setPlatformStats] = useState<{
    total_audits: number;
    avg_score: number;
  } | null>(null);
  const userTier = useAuthStore((state) => state.user?.tier || 'observer');
  const uiTier = uiTierFromCanonical(userTier as any);
  const canLoadHistory = getClientTierLimits(uiTier).scoreHistory;
  const { status: featureStatus } = useFeatureStatus();
  const scansUsed = Number(featureStatus?.usage?.usedThisMonth ?? 0);
  const scansLimit = Number(
    featureStatus?.usage?.monthlyLimit ?? getClientTierLimits(uiTier).auditsPerMonth
  );

  usePageMeta({
    title: 'Your AI Visibility Dashboard',
    description:
      'Everything about how AI sees your business in one place, recent audits, current scores, scans remaining, and quick access to every tool that fixes what AI misses.',
    path: '/dashboard',
    structuredData: [
      buildWebPageSchema({
        path: '/dashboard',
        name: 'AI Visibility Dashboard | Workspace',
        description:
          'Monitor your AI visibility scores, manage audits, track usage, and access citation testing, competitor tracking, and answer engineering tools.',
      }),
      buildFaqSchema(DASHBOARD_FAQ, { path: '/dashboard' }),
    ],
  });

  useEffect(() => {
    const run = async () => {
      if (!canLoadHistory) {
        setAudits([]);
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        const response = await apiFetch(withSiteId('/api/audits?limit=20', activeSiteId));
        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
          const isFeatureLocked = response.status === 403 && data?.code === 'FEATURE_LOCKED';
          if (isFeatureLocked) {
            setAudits([]);
            return;
          }
          throw new Error(data?.error || 'Failed to load audit history');
        }

        setAudits(normalizeAudits(data));
      } catch {
        toast.error('Failed to load audits');
      } finally {
        setLoading(false);
      }
    };

    void run();
  }, [canLoadHistory, activeSiteId]);

  useEffect(() => {
    apiFetch('/api/public/benchmarks')
      .then((r) => r.json())
      .then((d) => {
        if (d?.benchmarks)
          setPlatformStats({
            total_audits: d.benchmarks.total_audits || 0,
            avg_score: d.benchmarks.avg_score || 0,
          });
      })
      .catch(() => {});
  }, []);

  const sortedAudits = useMemo(() => {
    return [...audits].sort((left, right) => {
      const leftTime = left.createdAt ? new Date(left.createdAt).getTime() : 0;
      const rightTime = right.createdAt ? new Date(right.createdAt).getTime() : 0;
      return rightTime - leftTime;
    });
  }, [audits]);

  const primaryAudit = sortedAudits[0] || null;

  const metrics = useMemo(() => {
    const completed = audits.filter((audit) => audit.status === 'completed').length;
    const processing = audits.filter((audit) => audit.status === 'processing').length;
    const scored = audits.filter((audit) => typeof audit.overallScore === 'number');
    const averageScore = scored.length
      ? Math.round(
          scored.reduce((total, audit) => total + (audit.overallScore || 0), 0) / scored.length
        )
      : 0;
    const needsAttention = audits.filter((audit) => (audit.overallScore || 0) < 70).length;
    return [
      { label: 'Total audits', value: audits.length, icon: ClipboardList },
      { label: 'Completed', value: completed, icon: Gauge },
      { label: 'Average score', value: averageScore, icon: Activity },
      { label: 'Needs attention', value: needsAttention + processing, icon: Clock3 },
    ];
  }, [audits]);

  const priorityPages = useMemo(() => {
    return [...audits]
      .filter((audit) => typeof audit.overallScore === 'number')
      .sort((left, right) => (left.overallScore || 0) - (right.overallScore || 0))
      .slice(0, 3);
  }, [audits]);

  const primaryVerdict = useMemo(() => {
    const score = primaryAudit?.overallScore || 0;
    if (!primaryAudit || typeof primaryAudit.overallScore !== 'number')
      return 'No completed audit yet';
    if (score >= 80) return 'Citation-ready with minor gaps';
    if (score >= 65) return 'Readable, but still missing trust signals';
    if (score >= 40) return 'Not citation-ready yet';
    return 'Critical visibility blockers detected';
  }, [primaryAudit]);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [templateCopiedId, setTemplateCopiedId] = useState<string | null>(null);
  const [tab, setTab] = useState<'overview' | 'activity'>('overview');
  const scrollRef = useScrollReveal<HTMLDivElement>();
  const animatedScore = useCountUp(primaryAudit?.overallScore ?? 0, 850);
  const latestAnalysisResult = useAnalysisStore((s) => s.result);
  const categoryGrades = useMemo(
    () => (latestAnalysisResult ? deriveCategoryGrades(latestAnalysisResult) : []),
    [latestAnalysisResult]
  );

  const recentScans = useMemo(() => sortedAudits.slice(0, 8), [sortedAudits]);

  const createPublicShareLink = async (
    audit: AuditRecord
  ): Promise<{ shareUrl: string; slug: string } | null> => {
    const auditId = String(audit._id || audit.id || '').trim();
    const targetUrl = String(audit.url || '').trim();
    if (!auditId || !targetUrl) return null;

    const response = await apiFetch('/api/audits/share-link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: targetUrl,
        analyzedAt: audit.createdAt || audit.created_at,
        auditId,
      }),
    });

    if (!response.ok) return null;
    const payload = await response.json().catch(() => null);
    const raw = String(payload?.share_path || payload?.public_url || '').trim();
    if (!raw) return null;

    const origin = window.location.origin.replace(/\/$/, '');
    const shareUrl = /^https?:\/\//i.test(raw)
      ? raw
      : `${origin}${raw.startsWith('/') ? raw : `/${raw}`}`;
    const slug = extractShareSlugFromPath(shareUrl);
    return { shareUrl, slug };
  };

  const copyAuditShareLink = async (audit: AuditRecord) => {
    const id = String(audit._id || audit.id || '');
    if (!id) return;
    try {
      const data = await createPublicShareLink(audit);
      if (!data?.slug) throw new Error('share-link-missing');
      const prettyUrl = buildVanityShareUrl(window.location.origin, data.slug, 'visibility-audit');
      const scoreText =
        typeof audit.overallScore === 'number' ? ` · ${audit.overallScore}/100 citation score` : '';
      const domain = audit.url ? domainLabel(String(audit.url)) : data.slug;
      const shareMessage = `Workspace AI Visibility Audit, ${domain}${scoreText}\nSee how this entity is understood and cited by AI answer engines:`;
      await navigator.clipboard.writeText(`${shareMessage}\n${prettyUrl}`);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
      toast.success('Share link + message copied');
    } catch {
      toast.error('Could not generate share URL');
    }
  };

  const copyAuditShareTemplates = async (audit: AuditRecord) => {
    const id = String(audit._id || audit.id || '');
    if (!id) return;
    try {
      const data = await createPublicShareLink(audit);
      if (!data?.slug) throw new Error('share-template-missing');
      const host = domainLabel(String(audit.url || '')).split('.')[0] || 'brand-name';
      const pack = buildShareTemplatePack({
        brandName: data.slug || host,
        linkBase: window.location.origin,
        period: getCurrentQuarterSlug(),
      });
      await navigator.clipboard.writeText(pack);
      setTemplateCopiedId(id);
      setTimeout(() => setTemplateCopiedId((prev) => (prev === id ? null : prev)), 1800);
      toast.success('Share template pack copied');
    } catch {
      toast.error('Could not generate share template pack');
    }
  };

  return (
    <AppPageFrame
      icon={<Gauge className="h-5 w-5 text-orange-300" />}
      title="AI Command Center"
      subtitle="Your AI visibility intelligence hub. Run audits, track citation readiness, and fix what AI answer engines get wrong."
      actions={
        <Link
          to="/app/analyze"
          className="inline-flex items-center gap-2 rounded-2xl bg-orange-400 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-orange-300"
        >
          New audit
          <ArrowRight className="h-4 w-4" />
        </Link>
      }
    >
      <div ref={scrollRef}>
        <FeatureInstruction
          headline="How the AI Command Center works"
          steps={[
            "Click 'New audit' to scan any URL. The scoring engine evaluates ten weighted scoring families: schema, content, trust, readability, security, and more.",
            'Each audit maps findings to evidence IDs, traceable proof of what AI answer engines see (and miss) on your page.',
            'Hard-blocker caps flag critical gaps: missing robots.txt, blocked AI crawlers, or absent schema that prevent citation.',
            'Apply fixes directly from the report, or use Score Fix to generate automated pull requests with code patches.',
          ]}
          benefit="The AI Command Center connects audits, citations, competitors, and fixes into one evidence-backed pipeline."
          defaultCollapsed
        />

        <section className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {DASHBOARD_VISUALS.map((visual) => (
            <figure
              key={visual.src}
              className="rounded-2xl border border-slate-700 bg-slate-900/80 p-2.5"
            >
              <OptimizedImage
                src={visual.src}
                srcSet={visual.srcSet}
                sizes="(max-width: 1024px) 94vw, 30vw"
                width={visual.width}
                height={visual.height}
                alt={visual.alt}
                className="w-full h-auto rounded-xl"
              />
              <figcaption className="pt-2 text-[11px] text-white/45 px-1">
                {visual.label}
              </figcaption>
            </figure>
          ))}
        </section>

        {activeSite && canLoadHistory && (
          <p className="mb-3 text-xs text-white/60">
            Showing audits of <span className="font-semibold text-white/80">{activeSite.domain}</span>.
            Pick another site in the top bar.
          </p>
        )}
        {/* ── First-run empty state — no audits at all ─────────────────── */}
        {!loading && audits.length === 0 && <EmptyStateDashboard className="mb-6" />}

        {/* ── Tab bar ─────────────────────────────────────────────────── */}
        <div className="inline-flex rounded-2xl border border-slate-700 bg-slate-950 p-1">
          <button
            type="button"
            onClick={() => setTab('overview')}
            className={`rounded-xl px-4 py-2 text-xs font-semibold transition-colors ${
              tab === 'overview'
                ? 'bg-orange-400/20 text-orange-100'
                : 'text-white/60 hover:text-white'
            }`}
          >
            Overview
          </button>
          <button
            type="button"
            onClick={() => setTab('activity')}
            className={`rounded-xl px-4 py-2 text-xs font-semibold transition-colors ${
              tab === 'activity'
                ? 'bg-orange-400/20 text-orange-100'
                : 'text-white/60 hover:text-white'
            }`}
          >
            Activity
          </button>
        </div>

        {platformStats && platformStats.total_audits > 0 && (
          <section className="rounded-3xl border border-slate-700 bg-slate-900 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-center gap-x-8 gap-y-2 text-sm">
              <div className="flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-orange-300" />
                <span className="font-semibold text-orange-300">
                  {platformStats.total_audits.toLocaleString()}+ platform audits
                </span>
              </div>
              <span className="hidden sm:block h-4 w-px bg-white/12" />
              <span className="text-white/58">
                Avg score:{' '}
                <span className="font-medium text-white/80">{platformStats.avg_score}/100</span>
              </span>
              <span className="hidden sm:block h-4 w-px bg-white/12" />
              <Link
                to="/app/analytics"
                className="ui-accent-text-soft hover:text-white transition text-sm font-medium"
              >
                View benchmarks →
              </Link>
            </div>
          </section>
        )}

        {/* ── Observer usage nudge ──────────────────────────────────── */}
        {uiTier === 'observer' && (
          <ConversionCTA variant="usage-nudge" scansUsed={scansUsed} scansLimit={scansLimit} />
        )}

        {primaryAudit && typeof primaryAudit.overallScore === 'number' && (
          <section className="reveal rounded-3xl border ui-accent-border-soft ui-accent-bg-soft p-5 sm:p-6">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] ui-accent-text-soft mb-4">
              Latest verdict{' '}
              <InfoTip text="Your most recent visibility score across ten weighted scoring families. Hard-blocker caps flag critical gaps that prevent AI citation." />
            </p>
            <ScoringCoverageNote coverage={primaryAudit.scoring_coverage} />

            <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
              {/* Score ring */}
              <ScoreRing
                score={primaryAudit.overallScore}
                size={128}
                sublabel={
                  primaryAudit.url
                    ? new URL(
                        primaryAudit.url.startsWith('http')
                          ? primaryAudit.url
                          : `https://${primaryAudit.url}`
                      ).hostname
                    : undefined
                }
                className="shrink-0 self-center sm:self-start"
              />

              {/* Category breakdown or verdict text */}
              <div className="flex-1 min-w-0">
                {categoryGrades.length > 0 ? (
                  <CategoryBreakdown grades={categoryGrades} showLift />
                ) : (
                  <>
                    <p className="text-sm font-semibold text-white/80 mb-1">{primaryVerdict}</p>
                    <p className="text-sm text-white/50">
                      Focus on the highest-weight dimension gaps first. Re-scan after fixes to prove
                      the score lift with evidence.
                    </p>
                  </>
                )}
              </div>
            </div>

            {/* Actions */}
            <div className="flex flex-wrap gap-3 mt-5 pt-4 border-t border-white/6">
              {primaryAudit._id && (
                <Link
                  to={`/app/audits/${primaryAudit._id}`}
                  className="inline-flex items-center gap-2 rounded-2xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-slate-800"
                >
                  Open latest report
                  <ArrowRight className="h-4 w-4" />
                </Link>
              )}
              <Link
                to="/app/score-fix"
                className="inline-flex items-center gap-2 rounded-2xl bg-orange-400 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-orange-300"
              >
                Fix these now
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </section>
        )}

        {/* ── AEO context panel ────────────────────────────────────────── */}
        <AeoContextPanel
          score={primaryAudit?.overallScore}
          collapsed
          dismissible
          className="reveal"
        />

        {/* ── Next fix (overview tab) ──────────────────────────────────── */}
        {tab === 'overview' && priorityPages.length > 0 && (
          <section className="rounded-3xl border ui-accent-border-soft ui-accent-bg-subtle p-5 sm:p-6">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] ui-accent-text-soft">
              Next fix
            </p>
            <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-white">
                  {priorityPages[0].url || 'Untitled'}
                </p>
                <p className="mt-1 text-sm text-white/60">
                  Score: {priorityPages[0].overallScore ?? '-'} - lowest in your recent audits
                </p>
              </div>
              <div className="flex flex-wrap gap-3">
                {priorityPages[0]._id && (
                  <Link
                    to={`/app/audits/${priorityPages[0]._id}`}
                    className="inline-flex items-center gap-2 rounded-2xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-slate-800"
                  >
                    Open report
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                )}
                <Link
                  to="/app/score-fix"
                  className="inline-flex items-center gap-2 rounded-2xl bg-orange-400 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-orange-300"
                >
                  Fix this
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>
          </section>
        )}

        {tab === 'activity' && (
          <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {metrics.map((metric, i) => (
              <article
                key={metric.label}
                className="reveal card-lift rounded-3xl border border-slate-700 bg-slate-900 p-5"
                data-delay={i + 1}
              >
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-white/46">
                    {metric.label}
                  </p>
                  <metric.icon className="h-4 w-4 ui-accent-text-soft" />
                </div>
                <p className="mt-4 text-3xl font-semibold tracking-tight text-white">
                  {metric.value}
                </p>
              </article>
            ))}
          </section>
        )}

        {/* ── Recent scans ──────────────────────────────────────────────── */}
        {tab === 'activity' && canLoadHistory && recentScans.length > 0 && (
          <section className="reveal rounded-3xl border border-slate-700 bg-slate-900 p-5 sm:p-6">
            <h2 className="text-lg font-semibold text-white">Recent scans</h2>
            <p className="mt-1 text-sm text-white/56">
              Your latest audited URLs. Copy the report link or open the full analysis.
            </p>

            <div className="mt-5 space-y-2">
              {recentScans.map((audit) => {
                const id = audit._id || audit.id || '';
                const color = audit.url ? domainColor(audit.url) : DOMAIN_COLORS[0];
                const host = audit.url ? domainLabel(audit.url) : '-';
                const score = audit.overallScore;

                return (
                  <div
                    key={id || audit.url}
                    className="flex items-center gap-3 rounded-2xl border border-slate-700 bg-slate-900 px-4 py-3 transition hover:bg-slate-800"
                  >
                    {/* color dot */}
                    <span className={`h-3 w-3 shrink-0 rounded-full ${color}`} />

                    {/* url + host */}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-white">
                        {audit.url || 'Untitled'}
                      </p>
                      <p className="truncate text-xs text-white/46">{host}</p>
                    </div>

                    {/* score pill */}
                    {typeof score === 'number' && (
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          score >= 80
                            ? 'ui-accent-bg-strong ui-accent-text'
                            : score >= 50
                              ? 'ui-accent-bg-strong ui-accent-text'
                              : 'bg-rose-400/15 text-rose-300'
                        }`}
                      >
                        {score}
                      </span>
                    )}

                    {/* copy link */}
                    {id && (
                      <button
                        type="button"
                        onClick={() => void copyAuditShareLink(audit)}
                        className="shrink-0 rounded-lg p-1.5 text-white/40 transition hover:bg-white/8 hover:text-white/70"
                        title="Copy branded share URL"
                      >
                        {copiedId === id ? (
                          <Check className="h-3.5 w-3.5 ui-accent-text-strong" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                    )}

                    {id && (
                      <button
                        type="button"
                        onClick={() => void copyAuditShareTemplates(audit)}
                        className="shrink-0 rounded-lg p-1.5 text-white/40 transition hover:bg-white/8 hover:text-white/70"
                        title="Copy social/text/client share templates"
                      >
                        {templateCopiedId === id ? (
                          <Check className="h-3.5 w-3.5 ui-accent-text-strong" />
                        ) : (
                          <ClipboardList className="h-3.5 w-3.5" />
                        )}
                      </button>
                    )}

                    {/* open */}
                    {id ? (
                      <Link
                        to={`/app/audits/${id}`}
                        className="shrink-0 rounded-lg p-1.5 ui-accent-text-soft transition hover:bg-white/8 hover:text-white"
                        title="Open report"
                      >
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    ) : (
                      <span className="h-3.5 w-3.5 shrink-0" />
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {tab === 'activity' && (
          <section className="rounded-3xl border border-slate-700 bg-slate-900 p-5 sm:p-6">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold text-white">Priority pages</h2>
                <p className="mt-1 text-sm text-white/56">
                  {canLoadHistory
                    ? 'These are the lowest-scoring recent pages. Use the full report to inspect issue-level evidence.'
                    : 'Audit history unlocks on Alignment. Run a scan to see your latest score, then upgrade when you need retained history and evidence trails.'}
                </p>
              </div>
            </div>

            {loading ? (
              <div className="flex items-center justify-center py-14 text-white/60">
                <Spinner className="h-5 w-5" />
              </div>
            ) : audits.length === 0 ? (
              <EmptyStateScanHistory className="mt-2" />
            ) : (
              <div className="mt-6 overflow-hidden rounded-3xl border border-white/10">
                <table className="min-w-full divide-y divide-white/10 text-left text-sm">
                  <thead className="bg-slate-900 text-white/46">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Site</th>
                      <th className="px-4 py-3 font-semibold">Status</th>
                      <th className="px-4 py-3 font-semibold">Score</th>
                      <th className="px-4 py-3 font-semibold">Created</th>
                      <th className="px-4 py-3 font-semibold">Open</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {(priorityPages.length > 0 ? priorityPages : sortedAudits.slice(0, 12)).map(
                      (audit) => (
                        <tr key={audit._id || audit.url} className="bg-transparent text-white/76">
                          <td className="px-4 py-4">
                            <div className="max-w-[26rem] truncate font-medium text-white">
                              {audit.url || 'Untitled audit'}
                            </div>
                          </td>
                          <td className="px-4 py-4">
                            <span className="inline-flex rounded-full border border-slate-700 bg-slate-900 px-3 py-1 text-xs font-medium capitalize text-white/72">
                              {audit.status || 'pending'}
                            </span>
                          </td>
                          <td className="px-4 py-4">
                            {typeof audit.overallScore === 'number' ? audit.overallScore : '-'}
                          </td>
                          <td className="px-4 py-4 text-white/58">
                            {audit.createdAt ? new Date(audit.createdAt).toLocaleDateString() : '-'}
                          </td>
                          <td className="px-4 py-4">
                            {audit._id ? (
                              <Link
                                to={`/app/audits/${audit._id}`}
                                className="inline-flex items-center gap-1 text-sm font-medium ui-accent-text-soft transition hover:text-white"
                              >
                                View
                                <ArrowRight className="h-3.5 w-3.5" />
                              </Link>
                            ) : (
                              <span className="text-white/40">Unavailable</span>
                            )}
                          </td>
                        </tr>
                      )
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
        <PageQASection
          items={DASHBOARD_FAQ}
          heading="Understanding AI visibility for your site"
          className="mt-6"
        />
      </div>
    </AppPageFrame>
  );
}

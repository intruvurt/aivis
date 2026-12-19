import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  CheckCircle2,
  ArrowRight,
  Sparkles,
  Search,
  BadgeCheck,
  Link2,
  Workflow,
  ClipboardList,
  Users,
  Home,
  Briefcase,
} from 'lucide-react';
import useFeatureStatus from '../hooks/useFeatureStatus.js';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { useAuthStore } from '../stores/authStore.js';
import { useWorkspaceStore } from '../stores/workspaceStore.js';
import { API_URL } from '../config.js';
import apiFetch from '../utils/api.js';
import { Card, CardContent } from '../components/ui/Card.js';
import { ScoreFixIcon, ContentBlueprintIcon, AuditEngineIcon } from '../components/icons/index.js';
import {
  buildBreadcrumbSchema,
  buildFaqSchema,
  buildOrganizationRef,
  buildWebPageSchema,
} from '../lib/seoSchema.js';
import {
  dismissOnboarding,
  getOnboardingStep,
  setOnboardingStep,
} from '../utils/onboardingTour.js';
import UpgradeWall from '../components/UpgradeWall.js';
import ScoreFixWizard from '../components/ScoreFixWizard.js';
import { emitGrowthBrainEvent } from '../services/growthBrainService.js';

const blockerRows = [
  {
    blocker: 'Weak entity clarity',
    evidence:
      'AI systems cannot confidently resolve what the business is, who it serves, or what exact service the page represents.',
    fix: 'Automated PR: rewrites hero, H1, intro copy, and service framing with exact category language and audience definition.',
    lift: 'Higher extraction confidence and better citation eligibility',
    liftPct: 28,
    rank: 1,
  },
  {
    blocker: 'Thin answer blocks',
    evidence:
      'Critical buyer questions are buried in long-form copy instead of concise retrieval-friendly sections.',
    fix: 'Automated PR: adds direct answers, structured FAQs, comparison blocks, and concise extraction sections.',
    lift: 'Better answer-engine summarization and snippet reuse',
    liftPct: 24,
    rank: 2,
  },
  {
    blocker: 'Schema-content mismatch',
    evidence: 'Structured data is absent, incomplete, or disconnected from visible page content.',
    fix: 'Automated PR: deploys aligned JSON-LD for Organization, WebSite, WebPage, Service, BreadcrumbList, FAQPage.',
    lift: 'More reliable machine-readable interpretation',
    liftPct: 18,
    rank: 3,
  },
  {
    blocker: 'Missing proof layer',
    evidence:
      'Claims exist without enough visible evidence such as examples, diff notes, validation, or remediation detail.',
    fix: 'Automated PR: adds proof strips, issue-level notes, remediation details, and before/after examples.',
    lift: 'Stronger trust signals and claim credibility',
    liftPct: 14,
    rank: 4,
  },
  {
    blocker: 'Weak topical reinforcement',
    evidence:
      'The page is not sufficiently supported by internal links to related entities, methods, pricing, or proof pages.',
    fix: 'Automated PR: adds internal links to pricing, audits, reports, FAQ, methodology using exact topical anchors.',
    lift: 'Stronger topic graph and contextual support',
    liftPct: 10,
    rank: 5,
  },
  {
    blocker: 'No freshness signal',
    evidence:
      'There is no visible recency marker, update signal, or change log to reinforce active maintenance.',
    fix: 'Automated PR: adds last-updated notes, validation timestamps, and optional revision history.',
    lift: 'Improved trust and temporal relevance',
    liftPct: 6,
    rank: 6,
  },
];

const deliverables = [
  'Before/after ledger checks: re-audits each fixed page for citation presence, entity clarity, and schema integrity',
  'Citation decay findings from your audits: shows where AI systems stop citing your entity',
  'Entity graph findings from your audits: flags missing @id continuity and broken schema links',
  'Evidence delta tracking: compares repair cycle outcomes over time',
  'Automated GitHub PR with entity rewrites tied to ledger evidence IDs',
  'Automated GitHub PR with schema patches, FAQ blocks, and answer-section additions',
  'Structured implementation exports for non-GitHub stacks (WordPress, headless CMS, page builders)',
  'PR regression rollback: auto-flags PRs that lowered your visibility score',
  'Up to 5 fix PRs per week, each one started by you from an audit',
  '250 one-time repair credits per purchase',
];

const bestFor = [
  'Agencies running AI visibility operations across multiple client sites',
  'Multi-brand or multi-domain teams that need one remediation layer across several properties',
  'Teams that need continuous brand integrity monitoring with self-healing remediation',
  'Teams closing competitor gaps where citation decay, entity drift, and schema regressions cannot sit unresolved',
];

const proofCards = [
  {
    label: 'Before',
    title: 'Invisible and decaying',
    text: 'Citations fading. Entity clarity drifting. Schema @id broken. No signal that it is happening.',
  },
  {
    label: 'After',
    title: 'Maintained and stable',
    text: 'Audit findings turned into an evidence-linked PR. You review and merge it. Score re-checked after merge.',
  },
  {
    label: 'Example lift',
    title: '54 → 91',
    text: 'Representative score movement after structural edits, schema alignment, entity clarity repairs, and internal reinforcement.',
  },
  {
    label: 'Brand integrity moat',
    title: 'Rollback on regression',
    text: 'If a merged PR lowers your visibility score, Score Fix flags it for rollback automatically.',
  },
];

const faq = [
  {
    q: 'What is Score Fix?',
    a: 'Score Fix is an evidence repair add-on for AI visibility. You pick an audit and a repository, and Score Fix turns the audit findings (citation decay, entity graph drift, schema @id breaks) into an evidence-linked pull request for you to review and merge. It is purchased as a $299 one-time add-on pack with 250 repair credits.',
  },
  {
    q: 'Does Score Fix watch my site and open PRs on its own?',
    a: 'Not yet. Today you start each fix from an audit, and Score Fix opens the pull request. Scheduled monitoring that queues fixes automatically is not available yet, and we will say so on this page when it is.',
  },
  {
    q: 'How many credits does each fix use?',
    a: 'Each fix job costs 10 credits, so the 250 credits in the one-time pack cover up to 25 fix PRs. Credits are refunded if a job fails before any code reaches your repository.',
  },
  {
    q: 'What is the rollback guarantee?',
    a: 'After every PR is merged, Score Fix runs a post-merge rescan. If the new visibility score is lower than the score before the PR, Score Fix flags the job as a regression and marks it for rollback. This is the trust moat: Score Fix only keeps changes that demonstrably improve citation eligibility.',
  },
  {
    q: 'Who is this for?',
    a: 'Score Fix is best for agencies, multi-site teams, and organizations that need continuous brand integrity monitoring with self-healing remediation. For a single SaaS site, it is usually more system than you need unless competitor gap closure and continuous repair are business-critical.',
  },
  {
    q: 'Can Score Fix guarantee citations?',
    a: 'No legitimate service can guarantee citations. What Score Fix does is maintain the underlying clarity, evidence structure, and machine-readable integrity that make a page citation-eligible, and continuously repair drift before it becomes disappearance.',
  },
  {
    q: 'Do I need a GitHub repository to use Score Fix?',
    a: 'GitHub integration powers the automated PR workflow, the system opens evidence-linked pull requests directly against your codebase. This is the intended path for technical teams, agencies, and developer-managed sites. If your stack is not GitHub-connected (WordPress, page builders, CMS-managed sites), Score Fix still runs the full ledger monitoring and drift detection loop and exports structured implementation guides instead of PRs. The monitoring value is the same; the delivery format adapts to your workflow.',
  },
];

const scoreModel = [
  ['Entity clarity', '15/15'],
  ['Heading structure', '14/15'],
  ['Answer blocks', '15/15'],
  ['Evidence depth', '14/15'],
  ['Schema alignment', '12/15'],
  ['Internal links', '10/10'],
  ['Freshness', '5/5'],
  ['Trust signals', '10/10'],
];

const SITE_URL = 'https://aivis.biz';
const PAGE_URL = `${SITE_URL}/score-fix`;
const PAGE_TITLE = 'Fix audit gaps in your GitHub repo | AiVIS.biz ScoreFix';
const PAGE_DESCRIPTION =
  'Connect a GitHub repository so that our ScoreFix agents and system can locate and access the files, specifically behind your website visibility gaps. Our deterministic scorfix agent system is closing the audit loop and prepare real, clean and reviewable pull requests.';
const OG_IMAGE = `${SITE_URL}/og/aivis-score-fix.jpg`;

const scoreFixFaqEntities = faq.map((item) => ({
  question: item.q,
  answer: item.a,
}));

const scoreFixJsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      ...buildWebPageSchema({
        path: '/score-fix',
        name: PAGE_TITLE,
        description: PAGE_DESCRIPTION,
        mainEntityId: `${PAGE_URL}#service`,
      }),
      breadcrumb: {
        '@id': `${PAGE_URL}#breadcrumb`,
      },
      inLanguage: 'en-US',
      dateModified: '2026-03-11',
    },
    {
      '@context': 'https://schema.org',
      '@type': 'Service',
      '@id': `${PAGE_URL}#service`,
      name: 'Score Fix, Evidence Repair Add-on',
      serviceType: 'AI Visibility Remediation via Evidence-Linked GitHub Pull Requests',
      description:
        'An evidence repair add-on for website owners, agencies, and multi-site teams. It turns audit findings on entity drift and citation decay into evidence-linked GitHub pull requests that the site owner reviews and merges, to help maintain AI answer visibility and brand integrity',
      provider: buildOrganizationRef(),
      areaServed:
        'USA, Canada, UK, Australia, New Zealand, EU, Singapore, Hong Kong, Japan, South Korea, India, and other English-speaking markets',
      audience: {
        '@type': 'Audience',
        audienceType: 'Agencies, multi-site teams, developer teams, and service teams',
      },
      url: PAGE_URL,
    },
    {
      ...buildFaqSchema(scoreFixFaqEntities),
      '@id': `${PAGE_URL}#faq`,
    },
    {
      ...buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Score Fix', path: '/score-fix' },
      ]),
      '@id': `${PAGE_URL}#breadcrumb`,
    },
  ],
};

const sectionFade = {
  initial: { opacity: 0, y: 18 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, amount: 0.18 },
  transition: { duration: 0.45 },
};

// Audience type used by the selector and CTA helpers
// Audience type used by the selector and CTA helpers
type Audience = 'single' | 'agency' | 'multi';

// Top-level UI components (declare outside render so hooks are stable)
function SectionStepper({
  currentStep,
  setCurrentStep,
}: {
  currentStep: number;
  setCurrentStep: (n: number) => void;
}) {
  const steps = [
    { id: 'audience', label: 'Choose workflow' },
    { id: 'what-it-does', label: 'Preview evidence' },
    { id: 'fix-plan', label: 'Generate plan' },
    { id: 'delivery', label: 'Delivery' },
  ];

  const goTo = (id: string, idx: number) => {
    try {
      const el = document.getElementById(id);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch {
      /* ignore */
    }
    setCurrentStep(idx + 1);
  };

  return (
    <div className="mt-4 hidden sm:flex items-center gap-3">
      {steps.map((s, idx) => (
        <button
          key={s.id}
          onClick={() => goTo(s.id, idx)}
          className={`flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium transition-all ${
            currentStep === idx + 1
              ? 'bg-white/10 border ui-accent-border-soft text-white'
              : 'text-slate-300'
          }`}
        >
          <span className="uppercase tracking-wide">{idx + 1}</span>
          <span>{s.label}</span>
        </button>
      ))}
    </div>
  );
}

function Accordion({
  title,
  defaultOpen = false,
  children,
  action,
}: {
  title: string;
  defaultOpen?: boolean;
  children?: any;
  action?: any;
}) {
  const [open, setOpen] = useState<boolean>(defaultOpen);
  return (
    <div className="rounded-xl border border-white/10 bg-slate-950/55 p-3">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="text-left flex-1 text-sm font-semibold text-white"
        >
          {title}
        </button>
        <div className="flex items-center gap-2">
          {action}
          <button
            onClick={() => setOpen((v) => !v)}
            className="rounded px-2 py-1 text-xs text-slate-300 hover:bg-white/5"
            aria-expanded={open}
          >
            {open ? 'Hide' : 'Show'}
          </button>
        </div>
      </div>
      {open && <div className="mt-2 text-sm text-slate-300">{children}</div>}
    </div>
  );
}

function AudienceSelectorBlock({
  audience,
  setAudience,
  getPrimaryCtaLink,
}: {
  audience: Audience;
  setAudience: (a: Audience) => void;
  getPrimaryCtaLink: (a: Audience, source?: string) => string;
}) {
  const options: Array<{ id: Audience; title: string; desc: string; Icon: any }> = [
    {
      id: 'single',
      title: 'Single site owner',
      desc: 'Simple site, one property to maintain',
      Icon: Home,
    },
    {
      id: 'agency',
      title: 'Agency / white-label',
      desc: 'Manage multiple client sites and deliver fixes',
      Icon: Briefcase,
    },
    {
      id: 'multi',
      title: 'Multi-site team',
      desc: 'Portfolio and enterprise multi-domain workflows',
      Icon: Users,
    },
  ];

  const audienceCopy: Record<Audience, string> = {
    single:
      'Tailored fix plans for a single site owner; easier export paths for CMS and page-builder workflows.',
    agency: 'White-label delivery and GitHub PR automation for client-facing teams and agencies.',
    multi:
      'Orchestrate cross-domain fixes, bulk exports, and portfolio-level visibility governance.',
  };

  return (
    <motion.section
      {...sectionFade}
      id="audience"
      className="mt-6 rounded-[20px] border border-white/10 bg-white/5 p-4"
    >
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold">Choose your workflow</h3>
        <span className="text-xs text-slate-400">Selected: {audience}</span>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        {options.map((opt) => (
          <button
            key={opt.id}
            onClick={() => setAudience(opt.id)}
            className={`flex flex-col items-start gap-2 rounded-xl border p-4 text-left transition-all ${audience === opt.id ? 'border-cyan-400/60 bg-cyan-500/6 text-white' : 'border-white/10 bg-slate-950/45 text-slate-300'}`}
          >
            <div className="flex items-center gap-3">
              <div className="rounded-md bg-white/5 p-2">
                <opt.Icon className="h-5 w-5 ui-accent-text" />
              </div>
              <div>
                <div className="text-sm font-semibold">{opt.title}</div>
                <div className="mt-1 text-xs text-slate-400">{opt.desc}</div>
              </div>
            </div>
          </button>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Link
          to={getPrimaryCtaLink(audience, 'score-fix-audience-cta')}
          className="inline-flex items-center rounded-xl bg-white px-4 py-2 text-sm font-medium text-black hover:bg-slate-100"
        >
          Start Score Fix
          <ArrowRight className="ml-2 h-4 w-4" />
        </Link>
        <Link
          to="/guide#score-fix-workflow"
          className="inline-flex items-center rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-sm text-white hover:bg-white/10"
        >
          See how it works
        </Link>
      </div>
      <p className="mt-3 text-sm text-slate-400">{audienceCopy[audience]}</p>
    </motion.section>
  );
}

type LiveRecommendation = {
  title?: string;
  description?: string;
  priority?: string;
  category?: string;
  implementation?: string;
  evidence_ids?: string[];
};

type LiveEvidenceItem = {
  id?: string;
  label?: string;
  status?: string;
  value?: string;
  source?: string;
};

type ScoreFixStatus = {
  eligible?: boolean;
  available_credits?: number;
  required_credits?: number;
  locked?: boolean;
  execution_mode?: string;
  screenshot_capture_eligible?: boolean;
  screenshot_mode_default?: 'off' | 'on' | 'auto';
  model_picker?: { available: boolean; default: string; choices: Array<{ id: string; label: string }> };
  pipeline?: {
    redis_configured?: boolean;
    github_app_configured?: boolean;
    pr_worker_ready?: boolean;
  };
  ai_generation?: {
    codegen_chain?: string[];
    active_codegen_model?: string | null;
    includes_requested_model?: boolean;
    cross_reference_enabled?: boolean;
    cross_reference_models?: string[];
  };
};

/** True when an audit URL belongs to the given site domain (www-insensitive). */
function hostMatchesSite(auditUrl: string, siteDomain: string): boolean {
  if (!auditUrl || !siteDomain) return false;
  try {
    const host = new URL(auditUrl).hostname.toLowerCase().replace(/^www\./, '');
    return host === siteDomain.toLowerCase().replace(/^www\./, '');
  } catch {
    return false;
  }
}

export default function ScoreFixPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const activeSiteDomain = useWorkspaceStore(
    (s) => s.sites.find((x) => x.id === s.activeSiteId)?.domain ?? ''
  );
  const token = useAuthStore((s) => s.token);
  const user = useAuthStore((s) => s.user);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const { status: featureStatus } = useFeatureStatus();
  const packCreditsBalance = Math.max(0, Number(featureStatus?.credits?.packCreditsRemaining ?? 0));
  const canExecuteFixes = isAuthenticated && packCreditsBalance > 0;
  const [liveRecommendations, setLiveRecommendations] = useState<LiveRecommendation[]>([]);
  const [liveEvidenceById, setLiveEvidenceById] = useState<Record<string, LiveEvidenceItem>>({});
  const [liveEvidenceState, setLiveEvidenceState] = useState<
    'idle' | 'loading' | 'ready' | 'unavailable'
  >('idle');
  const [liveAuditId, setLiveAuditId] = useState('');
  const [liveTargetUrl, setLiveTargetUrl] = useState('');
  const [liveVisibilityScore, setLiveVisibilityScore] = useState(0);
  const [scoreFixStatus, setScoreFixStatus] = useState<ScoreFixStatus | null>(null);
  const [onboardingStep, setLocalOnboardingStep] = useState(() => getOnboardingStep());
  const [wizardModalOpen, setWizardModalOpen] = useState(false);

  // Audience selector (persisted)
  const [audience, setAudience] = useState<Audience>(() => 'agency');
  const [currentStep, setCurrentStep] = useState<number>(1);

  useEffect(() => {
    try {
      const stored = localStorage.getItem('scorefix_audience');
      if (stored === 'single' || stored === 'agency' || stored === 'multi') {
        setAudience(stored);
      }
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('scorefix_audience', audience);
    } catch {
      /* ignore */
    }
  }, [audience]);

  const getPrimaryCtaLink = (aud: Audience, source = 'score-fix-page') => {
    switch (aud) {
      case 'single':
        return `/pricing?intent=score-fix&plan=starter&source=${encodeURIComponent(source)}`;
      case 'agency':
        return `/pricing?intent=score-fix&plan=agency&source=${encodeURIComponent(source)}`;
      case 'multi':
        return `/pricing?intent=score-fix&plan=alignment&source=${encodeURIComponent(source)}`;
      default:
        return `/pricing?intent=score-fix&plan=score-fix&source=${encodeURIComponent(source)}`;
    }
  };

  const primaryCtaLink = getPrimaryCtaLink(audience);

  const statusPill = canExecuteFixes ? 'Live' : isAuthenticated ? 'Ready' : 'Locked';

  usePageMeta({
    title: PAGE_TITLE,
    description: PAGE_DESCRIPTION,
    path: '/score-fix',
    structuredData: scoreFixJsonLd,
  });

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const source = (params.get('source') || '').toLowerCase();
    const shouldOpenWizard =
      params.get('wizard') === '1' ||
      source === 'bix' ||
      params.has('report') ||
      params.has('alert') ||
      params.has('audit');
    setWizardModalOpen(shouldOpenWizard);
  }, [location.search]);

  useEffect(() => {
    void emitGrowthBrainEvent({
      eventType: 'scorefix_viewed',
      source: 'scorefix_page',
      tier: String(user?.tier || 'observer').toLowerCase(),
      metadata: {
        path: '/score-fix',
      },
    });

    let cancelled = false;

    const fetchScoreFixStatus = async () => {
      if (!isAuthenticated) {
        if (!cancelled) setScoreFixStatus(null);
        return;
      }
      try {
        const res = await apiFetch(`${API_URL}/api/auto-score-fix/status`, {
          method: 'GET',
        });
        if (!res.ok) return;
        const data = (await res.json().catch(() => null)) as ScoreFixStatus | null;
        if (!cancelled) setScoreFixStatus(data);
      } catch {
        if (!cancelled) setScoreFixStatus(null);
      }
    };

    const fetchLiveEvidence = async () => {
      if (!isAuthenticated || !token) {
        setLiveEvidenceState('unavailable');
        setLiveRecommendations([]);
        setLiveEvidenceById({});
        return;
      }

      // Score Fix works on the site the user picked, not on whichever site was
      // audited last. Without a picked site there is nothing to fix yet.
      if (!activeSiteDomain) {
        setLiveRecommendations([]);
        setLiveEvidenceById({});
        setLiveTargetUrl('');
        setLiveAuditId('');
        setLiveEvidenceState('unavailable');
        return;
      }

      setLiveEvidenceState('loading');

      try {
        // Newest audit of the picked site. The list is newest-first; the server
        // caps a page at 100 rows, so search one page.
        const auditsRes = await apiFetch(`${API_URL}/api/audits?limit=100`);

        if (!auditsRes.ok) {
          setLiveEvidenceState('unavailable');
          return;
        }

        const auditsPayload = (await auditsRes.json().catch(() => ({}))) as {
          audits?: Array<{ id?: string; url?: string; target_url?: string }>;
        };
        const siteAudit = (auditsPayload?.audits ?? []).find((a) =>
          hostMatchesSite(a.url || a.target_url || '', activeSiteDomain)
        );
        const latestAuditId = String(siteAudit?.id || '').trim();
        const auditUrl = (siteAudit?.url || siteAudit?.target_url || '').trim();
        if (!latestAuditId) {
          setLiveEvidenceState('unavailable');
          return;
        }

        const detailRes = await apiFetch(
          `${API_URL}/api/audits/${encodeURIComponent(latestAuditId)}`
        );

        if (!detailRes.ok) {
          setLiveEvidenceState('unavailable');
          return;
        }

        const detail = (await detailRes.json().catch(() => ({}))) as {
          url?: string;
          target_url?: string;
          result?: {
            recommendations?: LiveRecommendation[];
            evidence_ledger?: Record<string, LiveEvidenceItem>;
            visibility_score?: number;
            url?: string;
          };
        };

        if (cancelled) return;

        const recommendations = Array.isArray(detail?.result?.recommendations)
          ? detail.result!.recommendations!
          : [];
        const evidenceLedger =
          detail?.result?.evidence_ledger && typeof detail.result.evidence_ledger === 'object'
            ? detail.result.evidence_ledger
            : {};

        setLiveRecommendations(recommendations);
        setLiveEvidenceById(evidenceLedger as Record<string, LiveEvidenceItem>);
        setLiveEvidenceState(recommendations.length > 0 ? 'ready' : 'unavailable');
        setLiveAuditId(latestAuditId);
        setLiveTargetUrl(
          auditUrl || detail?.url || detail?.target_url || detail?.result?.url || ''
        );
        setLiveVisibilityScore(detail?.result?.visibility_score ?? 0);
      } catch {
        if (!cancelled) setLiveEvidenceState('unavailable');
      }
    };

    void fetchScoreFixStatus();
    void fetchLiveEvidence();
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, token, user?.tier, activeSiteDomain]);

  const liveEvidenceRows = useMemo(() => {
    return liveRecommendations.map((rec, idx) => {
      const evidenceIds = Array.isArray(rec.evidence_ids) ? rec.evidence_ids.slice(0, 3) : [];
      const evidence = evidenceIds
        .map((id) => ({ id, item: liveEvidenceById[id] }))
        .filter((row) => Boolean(row.item));

      return {
        key: `${rec.title || rec.category || 'rec'}-${idx}`,
        recommendation: rec,
        evidence,
      };
    });
  }, [liveRecommendations, liveEvidenceById]);

  const scoreFixPipelineReady = Boolean(scoreFixStatus?.pipeline?.pr_worker_ready);
  const activeCodeGenModel = String(
    scoreFixStatus?.ai_generation?.active_codegen_model || 'not-resolved'
  );
  const requestedModelIncluded = scoreFixStatus?.ai_generation?.includes_requested_model !== false;
  const crossReferenceEnabled = scoreFixStatus?.ai_generation?.cross_reference_enabled !== false;
  const crossReferenceModels = (scoreFixStatus?.ai_generation?.cross_reference_models || []).join(
    ' • '
  );
  const scoreFixReadinessText = scoreFixPipelineReady
    ? 'Automatic PR creation is ready on this server.'
    : 'Remediation plans are ready. Automatic PR creation is not available on this server yet.';

  const finishOnboarding = () => {
    setOnboardingStep('done');
    setLocalOnboardingStep('done');
  };

  const skipOnboarding = () => {
    dismissOnboarding();
    setLocalOnboardingStep('done');
  };

  const closeWizardModal = () => {
    setWizardModalOpen(false);
    const params = new URLSearchParams(location.search);
    params.delete('wizard');
    const nextSearch = params.toString();
    navigate(
      {
        pathname: location.pathname,
        search: nextSearch ? `?${nextSearch}` : '',
      },
      { replace: true }
    );
  };

  const openWizardModal = () => {
    setWizardModalOpen(true);
    const params = new URLSearchParams(location.search);
    params.set('wizard', '1');
    const nextSearch = params.toString();
    navigate(
      {
        pathname: location.pathname,
        search: nextSearch ? `?${nextSearch}` : '',
      },
      { replace: true }
    );
  };

  return (
    <>
      {/* JSON-LD is injected into <head> by usePageMeta({ structuredData }) above. */}
      <div>
        <h1 className="text-xl font-semibold text-white flex items-center gap-2">
          <Sparkles className="h-5 w-5 ui-accent-text-strong" />
          Score Fix
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          24/7 evidence repair for agencies, multi-site teams, and small teams that need brand
          integrity, protection and automatic citation-readiness fixes
        </p>
        <SectionStepper currentStep={currentStep} setCurrentStep={setCurrentStep} />
      </div>
      {isAuthenticated && onboardingStep === 'scorefix' && (
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ type: 'spring', stiffness: 240, damping: 22 }}
          className="overflow-hidden rounded-2xl border border-[#f4b860]/30 bg-[#0f0f0f]/95"
        >
          <motion.div
            className="h-0.5 bg-gradient-to-r from-[#f4b860] via-[#f4b860]/70 to-transparent"
            initial={{ width: '0%' }}
            animate={{ width: '100%' }}
            transition={{ duration: 0.9, ease: 'easeOut' }}
          />
          <div className="p-4">
            <p className="text-[10px] uppercase tracking-[0.22em] text-[#f4b860]/80">
              Guided onboarding · step 3 of 3
            </p>
            <p className="mt-1 text-sm font-semibold text-[#fff3df]">Apply your first fix</p>
            <p className="mt-1 text-xs leading-5 text-[#ffe5c1]/65">
              Score Fix converts evidence into action. Start the fix flow on your latest audit, then
              mark onboarding complete.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={finishOnboarding}
                className="rounded-lg bg-[#f4b860] px-3 py-1.5 text-xs font-semibold text-[#0f0f0f] hover:bg-[#ffe5c1]"
              >
                Finish onboarding
              </button>
              <button
                type="button"
                onClick={skipOnboarding}
                className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-[#ffe5c1]/70 hover:text-[#fff3df]"
              >
                Dismiss
              </button>
            </div>
          </div>
        </motion.div>
      )}
      <div className="space-y-6">
        <section className="rounded-[24px] border border-white/10 bg-white/5 p-4 shadow-2xl sm:p-6">
          {canExecuteFixes ? (
            liveTargetUrl ? (
              <>
                <div className="mb-4 flex items-center justify-between rounded-xl border border-white/10 bg-white/5 px-4 py-3">
                  <p className="text-xs text-white/70">
                    Open the Score Fix wizard to connect GitHub, generate fixes and ship PRs.
                  </p>
                  <button
                    type="button"
                    onClick={openWizardModal}
                    className="rounded-lg border border-cyan-400/30 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20"
                  >
                    Open Wizard
                  </button>
                </div>

                {!wizardModalOpen && (
                  <ScoreFixWizard
                    token={token || ''}
                    auditSnapshot={{
                      audit_id: liveAuditId,
                      target_url: liveTargetUrl,
                      visibility_score: liveVisibilityScore,
                      recommendations: liveRecommendations
                        .filter(
                          (r): r is typeof r & { title: string } => typeof r.title === 'string'
                        )
                        .map((r) => ({
                          title: r.title,
                          description: r.description ?? '',
                          priority: r.priority ?? 'medium',
                          category: r.category,
                          implementation: r.implementation,
                          evidence_ids: r.evidence_ids,
                        })),
                      evidence_ledger: liveEvidenceById,
                    }}
                    packCreditsBalance={packCreditsBalance}
                    creditCost={10}
                    screenshotCaptureEligible={
                      scoreFixStatus?.screenshot_capture_eligible !== false
                    }
                    defaultScreenshotMode={scoreFixStatus?.screenshot_mode_default || 'auto'}
                    modelPicker={scoreFixStatus?.model_picker}
                  />
                )}
              </>
            ) : liveEvidenceState === 'loading' ? (
              <div className="flex items-center justify-center gap-2 py-20 text-white/40">
                <span>Loading your latest audit…</span>
              </div>
            ) : (
              <div className="rounded-2xl border border-white/10 bg-white/5 p-10 text-center">
                <p className="text-sm text-white/60">
                  No audit found.{' '}
                  <Link to="/app/scan" className="ui-accent-text underline">
                    Run a fresh audit
                  </Link>
                  , then return here to apply fixes automatically.
                </p>
              </div>
            )
          ) : (
            <div className="space-y-5">
              <div className="rounded-2xl border ui-accent-border-soft ui-accent-bg-soft p-4 sm:p-5">
                <p className="text-[11px] uppercase tracking-[0.22em] ui-accent-text-soft">
                  Public product view · execution locked
                </p>
                <h2 className="mt-2 text-xl font-semibold text-white sm:text-2xl">
                  View the fix system now. Unlock automated fixes only when the Score Fix tier is
                  active.
                </h2>
                <p className="mt-3 max-w-4xl text-sm leading-7 ui-accent-text-faint sm:text-base">
                  Score Fix is intentionally overbuilt for a single site. It is recommended when you
                  manage multiple sites or clients, or when you need evidence-linked fixes focused
                  on competitor gap closure.
                </p>
              </div>
              <UpgradeWall
                feature="Score Fix"
                description="Activate Score Fix to run the fix workflow: 250 one-time credits, citation decay and entity findings turned into fixes, competitor gap closure, and evidence-linked GitHub PRs."
                requiredTier="scorefix"
                icon={<Sparkles className="w-12 h-12 ui-accent-text-strong" />}
                featurePreview={[
                  'Fixes for citation presence, entity integrity, and schema continuity from your audits',
                  'Fix PRs focused on competitor gap closure and citation decay recovery',
                  'Evidence-linked GitHub PRs with regression detection and rollback flags',
                ]}
              />
            </div>
          )}
        </section>
        {/* Reference info for context */}
        <motion.section
          {...sectionFade}
          className="relative overflow-hidden rounded-[24px] border border-white/10 bg-white/5 p-4 shadow-2xl sm:p-6 lg:p-7"
        >
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_85%_15%,rgba(251,191,36,0.14),transparent_20%),radial-gradient(circle_at_15%_85%,rgba(168,85,247,0.12),transparent_22%)]" />
          <div className="relative grid gap-8 lg:grid-cols-[1.2fr_0.8fr] lg:items-center">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full border ui-accent-border-soft ui-accent-bg-soft px-3 py-1 text-xs font-medium tracking-[0.18em] ui-accent-text-soft">
                <Sparkles className="h-3.5 w-3.5" />
                SCORE FIX
              </div>
              <div className="mt-3 flex items-center gap-3">
                <span
                  className={`text-xs font-medium px-2 py-1 rounded-full ${
                    statusPill === 'Live'
                      ? 'bg-emerald-400 text-black'
                      : statusPill === 'Ready'
                        ? 'bg-yellow-400 text-black'
                        : 'bg-slate-600 text-white'
                  }`}
                >
                  {statusPill}
                </span>
              </div>
              <h2 className="mt-3 max-w-4xl text-2xl font-semibold tracking-tight sm:text-3xl lg:text-4xl lg:leading-[1.08]">
                Score Fix AutoFix PR, Automated GitHub Fixes for Citation Readiness
              </h2>
              <p className="mt-4 max-w-3xl text-sm leading-6 text-slate-300 sm:text-[15px]">
                Score Fix turns audit findings into evidence-linked fixes for teams that need
                continuous coverage, not occasional cleanup. When the automation pipeline is
                configured, it can open GitHub pull requests with schema patches, H1 rewrites, FAQ
                blocks, and structural improvements across active properties. Each fix job costs 10
                credits.
              </p>

              <div
                className={`mt-4 rounded-2xl border px-4 py-3 text-sm leading-6 ${scoreFixPipelineReady ? 'ui-accent-border-soft ui-accent-bg-soft ui-accent-text-faint' : 'ui-accent-border-soft ui-accent-bg-soft ui-accent-text-faint'}`}
              >
                {scoreFixReadinessText}
                <div className="mt-2 text-xs leading-5 text-slate-300/90">
                  Code fix model: {activeCodeGenModel}
                </div>
                <div className="text-xs leading-5 text-slate-300/90">
                  Cohere North Mini Code included: {requestedModelIncluded ? 'yes' : 'no'}
                </div>
                <div className="text-xs leading-5 text-slate-300/90">
                  Cross-reference validators:{' '}
                  {crossReferenceEnabled ? crossReferenceModels || 'enabled' : 'disabled'}
                </div>
              </div>

              {isAuthenticated && packCreditsBalance > 0 && (
                <div className="flex items-center gap-1.5 rounded-full border ui-accent-border-soft ui-accent-bg-soft px-3 py-1.5 text-xs font-medium ui-accent-text-soft w-fit mb-4">
                  <Sparkles className="h-3 w-3" />
                  {packCreditsBalance} credit{packCreditsBalance !== 1 ? 's' : ''} remaining in your
                  Score Fix pack
                </div>
              )}
              {isAuthenticated && packCreditsBalance === 0 && (
                <div className="flex items-center gap-1.5 rounded-full border ui-accent-border-strong ui-accent-bg-soft px-3 py-1.5 text-xs font-medium ui-accent-text-soft w-fit mb-4">
                  <Sparkles className="h-3 w-3" />
                  Score Fix credits: 0, Purchase Score Fix ($299 one-time) to unlock 250 repair
                  credits
                </div>
              )}
              {!isAuthenticated && (
                <div className="flex items-center gap-1.5 rounded-full border ui-accent-border-soft ui-accent-bg-soft px-3 py-1.5 text-xs font-medium ui-accent-text-soft w-fit mb-4">
                  <Sparkles className="h-3 w-3" />
                  Public preview is open. Activation is required only when you want Score Fix to
                  execute repairs.
                </div>
              )}
              <div className="mt-5 flex flex-wrap gap-2.5">
                <Link
                  to={primaryCtaLink}
                  className="inline-flex items-center rounded-xl bg-white px-4 py-3 text-sm font-medium text-black hover:bg-slate-100"
                >
                  Start Score Fix
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Link>
                <Link
                  to="/guide#audit-criteria&source=score-fix-page"
                  className="inline-flex items-center rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-sm text-white hover:bg-white/10"
                >
                  View audit criteria
                </Link>
              </div>

              <div className="mt-6 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
                {[
                  {
                    icon: AuditEngineIcon,
                    label: 'Goal',
                    value: 'Close the gaps competitors leave open',
                  },
                  { icon: Search, label: 'Focus', value: 'Fixes for your highest-impact gaps' },
                  {
                    icon: Workflow,
                    label: 'Method',
                    value: scoreFixPipelineReady
                      ? 'Evidence to automated PR'
                      : 'Evidence to PR-ready fix plan',
                  },
                  {
                    icon: ScoreFixIcon,
                    label: 'Fit',
                    value: 'Agencies, portfolios, multi-site teams',
                  },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <Card
                      key={item.label}
                      className="rounded-[18px] border-white/10 bg-slate-950/50 text-white shadow-xl"
                    >
                      <CardContent className="p-3">
                        <div className="flex items-start gap-3">
                          <div className="rounded-2xl border border-white/10 bg-white/5 p-2.5">
                            <Icon className="h-4 w-4 ui-accent-text" />
                          </div>
                          <div>
                            <div className="text-xs uppercase tracking-[0.18em] text-slate-400">
                              {item.label}
                            </div>
                            <div className="mt-1 text-sm font-medium leading-6 text-slate-100">
                              {item.value}
                            </div>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            </div>

            <Card className="rounded-[22px] border-white/10 bg-slate-950/65 text-white shadow-2xl">
              <CardContent className="p-4 sm:p-5">
                <div className="mb-5 overflow-hidden rounded-2xl border border-white/10">
                  <img
                    src="/scorefix.png"
                    alt="Score Fix fix workflow preview"
                    className="h-64 w-full object-contain bg-slate-950/70 p-4 object-center"
                    loading="lazy"
                  />
                </div>
                <div className="flex items-center gap-3">
                  <ContentBlueprintIcon className="h-5 w-5 ui-accent-text" />
                  <BadgeCheck className="h-5 w-5 ui-accent-text" />
                  <div>
                    <div className="text-xs uppercase tracking-[0.18em] text-slate-400">
                      Target score model
                    </div>
                    <div className="mt-1 text-lg font-semibold">
                      Built for high-confidence page structure
                    </div>
                  </div>
                </div>
                <div className="mt-5 space-y-3">
                  {scoreModel.map(([label, score]) => (
                    <div
                      key={label}
                      className="flex items-center justify-between rounded-2xl border border-white/10 bg-white/5 px-4 py-3"
                    >
                      <span className="text-sm text-slate-300">{label}</span>
                      <span className="text-sm font-semibold text-white">{score}</span>
                    </div>
                  ))}
                </div>
                <div className="mt-5 rounded-2xl border ui-accent-border-soft ui-accent-bg-soft p-4 text-sm leading-6 ui-accent-text-faint">
                  Direct answer: a 90+ page is easy to identify, easy to summarize, easy to verify,
                  and easy to connect to supporting evidence.
                </div>
              </CardContent>
            </Card>
          </div>
        </motion.section>

        {/* Audience selector — choose workflow */}
        <AudienceSelectorBlock
          audience={audience}
          setAudience={setAudience}
          getPrimaryCtaLink={getPrimaryCtaLink}
        />

        <motion.section
          {...sectionFade}
          id="what-it-does"
          className="mt-6 grid gap-4 lg:grid-cols-[1.1fr_0.9fr]"
        >
          <Card className="rounded-[22px] border-white/10 bg-white/5 text-white shadow-2xl">
            <CardContent className="p-4 sm:p-5">
              <div className="flex items-center gap-3">
                <AuditEngineIcon className="h-5 w-5 ui-accent-text" />
                <ContentBlueprintIcon className="h-5 w-5 ui-accent-text" />
                <h2 className="text-2xl brand-title">What Score Fix AutoFix PR does</h2>
              </div>
              <p className="mt-4 max-w-3xl text-sm leading-7 text-slate-300 sm:text-base">
                Score Fix AutoFix PR translates audit findings into fix packages containing schema
                patches, content rewrites, and structural fixes. When the automation pipeline is
                ready, those packages can be opened as GitHub pull requests. Every change references
                evidence IDs so you can verify exactly which audit signal drove it. It is designed
                for teams that fix issues repeatedly, not a one-off cleanup page.
              </p>

              <div className="mt-6 grid gap-3 sm:grid-cols-2">
                {[
                  scoreFixPipelineReady
                    ? 'Generates PRs with schema patches'
                    : 'Generates PR-ready schema patch sets',
                  'Rewrites H1 and hero copy from audit evidence',
                  'Adds FAQ blocks and answer sections',
                  'Links evidence IDs to every change',
                  'Adds internal links via topical anchors',
                  scoreFixPipelineReady
                    ? 'Automatic PR creation is enabled'
                    : 'Automatic PR creation is not available yet',
                ].map((item) => (
                  <div
                    key={item}
                    className="flex items-start gap-3 rounded-2xl border border-white/10 bg-slate-950/55 p-4"
                  >
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 ui-accent-text" />
                    <span className="text-sm leading-6 text-slate-200">{item}</span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card className="rounded-[22px] border-white/10 bg-white/5 text-white shadow-2xl">
            <CardContent className="p-4 sm:p-5">
              <div className="flex items-center gap-3">
                <ScoreFixIcon className="h-5 w-5 ui-accent-text" />
                <AuditEngineIcon className="h-5 w-5 ui-accent-text" />
                <h2 className="text-2xl brand-title">Best fit</h2>
              </div>
              <div className="mt-6 space-y-3">
                {bestFor.map((item) => (
                  <div
                    key={item}
                    className="rounded-2xl border border-white/10 bg-slate-950/55 px-4 py-3 text-sm leading-6 text-slate-200"
                  >
                    {item}
                  </div>
                ))}
              </div>
              <p className="mt-4 text-sm leading-6 text-slate-400">
                If you run one site and only need periodic fixes, keep this as a later-stage
                upgrade. If you manage clients, multiple domains, or always-on competitive pressure,
                this is the right fix layer.
              </p>
            </CardContent>
          </Card>
        </motion.section>

        <motion.section {...sectionFade} className="mt-6">
          <Card
            id="fix-plan"
            className="rounded-[22px] border-white/10 bg-white/5 text-white shadow-2xl"
          >
            <CardContent className="p-4 sm:p-5 lg:p-6">
              <div className="flex flex-wrap items-center gap-3">
                <div className="rounded-2xl border border-white/10 bg-white/5 p-2.5">
                  <ClipboardList className="h-5 w-5 ui-accent-text" />
                </div>
                <h2 className="text-2xl brand-title">Blocker → Evidence → Fix → Expected lift</h2>
              </div>
              <p className="mt-4 max-w-3xl text-sm leading-7 text-slate-300 sm:text-base">
                This is the spine of the page. Each issue is named, each weakness is explained, and
                each fix path is tied to a practical reason it matters.
              </p>

              <div className="mt-6 hidden overflow-hidden rounded-[24px] border border-white/10 lg:block">
                <div className="grid grid-cols-[36px_1fr_1.1fr_1.1fr_140px] bg-white/5 text-sm font-medium text-slate-200">
                  <div className="border-r border-white/10 p-3 text-center">#</div>
                  <div className="border-r border-white/10 p-3">Blocker</div>
                  <div className="border-r border-white/10 p-3">Evidence</div>
                  <div className="border-r border-white/10 p-3">Fix</div>
                  <div className="p-3">Est. citation lift</div>
                </div>
                {blockerRows.map((row, idx) => (
                  <div
                    key={row.blocker}
                    className={`grid grid-cols-[36px_1fr_1.1fr_1.1fr_140px] ${idx !== blockerRows.length - 1 ? 'border-t border-white/10' : ''}`}
                  >
                    <div className="border-r border-white/10 bg-slate-950/55 p-3 text-center text-xs font-semibold text-slate-400">
                      {row.rank}
                    </div>
                    <div className="border-r border-white/10 bg-slate-950/55 p-3 text-sm font-medium text-white">
                      {row.blocker}
                    </div>
                    <div className="border-r border-white/10 bg-slate-950/35 p-3 text-sm leading-6 text-slate-300">
                      {row.evidence}
                    </div>
                    <div className="border-r border-white/10 bg-slate-950/35 p-3 text-sm leading-6 text-slate-300">
                      {row.fix}
                    </div>
                    <div className="bg-slate-950/35 p-3">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-sm font-semibold ui-accent-text">
                          +{row.liftPct}%
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                        <div
                          className="h-1.5 rounded-full"
                          style={{
                            width: `${(row.liftPct / 30) * 100}%`,
                            background: 'var(--signal, #22ff6e)',
                          }}
                        />
                      </div>
                      <p className="text-[11px] leading-4 text-slate-400 mt-1">{row.lift}</p>
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-6 grid gap-4 lg:hidden">
                {blockerRows.map((row) => (
                  <div
                    key={row.blocker}
                    className="rounded-[20px] border border-white/10 bg-slate-950/55 p-4"
                  >
                    <div className="flex items-center gap-3 mb-3">
                      <span className="text-xs font-semibold text-slate-500 w-5">#{row.rank}</span>
                      <h3 className="text-base font-semibold text-white flex-1">{row.blocker}</h3>
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-semibold ui-accent-text">
                          +{row.liftPct}%
                        </span>
                        <div className="w-16 h-1.5 rounded-full bg-white/10 overflow-hidden">
                          <div
                            className="h-1.5 rounded-full"
                            style={{
                              width: `${(row.liftPct / 30) * 100}%`,
                              background: 'var(--signal, #22ff6e)',
                            }}
                          />
                        </div>
                      </div>
                    </div>
                    <div className="space-y-3 text-sm leading-6">
                      <p>
                        <span className="font-medium text-white">Evidence:</span>{' '}
                        <span className="text-slate-300">{row.evidence}</span>
                      </p>
                      <p>
                        <span className="font-medium text-white">Fix:</span>{' '}
                        <span className="text-slate-300">{row.fix}</span>
                      </p>
                      <p>
                        <span className="font-medium text-white">Expected lift:</span>{' '}
                        <span className="text-slate-300">{row.lift}</span>
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </motion.section>

        <motion.section {...sectionFade} className="mt-6">
          <Card className="rounded-[22px] border-white/10 bg-white/5 text-white shadow-2xl">
            <CardContent className="p-4 sm:p-5 lg:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-2xl brand-title">Live recommendation evidence linkage</h2>
                <span className="text-xs px-2.5 py-1 rounded-full border border-white/10 bg-charcoal-light text-white/70">
                  {liveEvidenceState === 'loading'
                    ? 'Loading'
                    : liveEvidenceState === 'ready'
                      ? 'Live'
                      : 'Unavailable'}
                </span>
              </div>
              <p className="mt-3 text-sm leading-6 text-slate-300">
                Score Fix recommendations are tied to evidence IDs from your latest stored audit
                whenever available. This keeps remediation grounded in measured findings, not
                generic copy edits.
              </p>

              {liveEvidenceState === 'loading' && (
                <div className="mt-4 rounded-xl border border-white/10 bg-slate-950/45 p-3 text-sm text-slate-300">
                  Pulling your latest audit evidence…
                </div>
              )}

              {liveEvidenceState !== 'loading' && liveEvidenceRows.length === 0 && (
                <div className="mt-4 rounded-xl border border-white/10 bg-slate-950/45 p-3 text-sm text-slate-300">
                  No live audit evidence is available on this account yet. Run an audit, then return
                  to map recommendations to evidence.
                </div>
              )}

              {liveEvidenceRows.length > 0 && (
                <div className="mt-4 grid gap-3">
                  {liveEvidenceRows.map((row) => (
                    <Accordion
                      key={row.key}
                      title={row.recommendation.title || 'Recommendation'}
                      defaultOpen={false}
                      action={
                        <div className="flex items-center gap-2">
                          <button className="rounded px-2 py-1 text-xs bg-white/5 text-white">
                            Show fix
                          </button>
                          <button className="rounded px-2 py-1 text-xs border border-white/10 text-slate-300">
                            View evidence
                          </button>
                        </div>
                      }
                    >
                      <p className="mt-1 text-xs leading-5 text-slate-300">
                        {row.recommendation.description ||
                          row.recommendation.implementation ||
                          'No description provided.'}
                      </p>

                      <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {(Array.isArray(row.recommendation.evidence_ids)
                          ? row.recommendation.evidence_ids.slice(0, 3)
                          : []
                        ).map((id) => {
                          const ev = liveEvidenceById[id];
                          return (
                            <div
                              key={id}
                              className="rounded-lg border border-white/10 bg-charcoal-light/40 px-2.5 py-2"
                            >
                              <div className="text-[11px] font-medium ui-accent-text-soft">
                                {id}
                              </div>
                              <div className="text-[11px] text-slate-300 mt-0.5">
                                {ev?.label || ev?.source || 'Evidence item'}
                              </div>
                              <div className="text-[11px] text-slate-400 mt-0.5">
                                {String(ev?.value || ev?.status || 'Linked')}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </Accordion>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </motion.section>

        <motion.section {...sectionFade} className="mt-6 grid gap-4 xl:grid-cols-[0.95fr_1.05fr]">
          <Card className="rounded-[22px] border-white/10 bg-white/5 text-white shadow-2xl">
            <CardContent className="p-4 sm:p-5">
              <div className="flex items-center gap-3">
                <div className="rounded-2xl border border-white/10 bg-white/5 p-2.5">
                  <Link2 className="h-5 w-5 ui-accent-text" />
                </div>
                <h2 className="text-2xl brand-title">What each automated PR contains</h2>
              </div>
              <div className="mt-6 space-y-3">
                {deliverables.map((item) => (
                  <div
                    key={item}
                    className="flex items-start gap-3 rounded-2xl border border-white/10 bg-slate-950/55 p-4"
                  >
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 ui-accent-text" />
                    <span className="text-sm leading-6 text-slate-200">{item}</span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card className="rounded-[22px] border-white/10 bg-white/5 text-white shadow-2xl">
            <CardContent className="p-4 sm:p-5">
              <div className="flex items-center gap-3">
                <div className="rounded-2xl border border-white/10 bg-white/5 p-2.5">
                  <AuditEngineIcon className="h-5 w-5 ui-accent-text" />
                </div>
                <h2 className="text-2xl brand-title">Proof structure</h2>
              </div>
              <div className="mt-6 grid gap-4 sm:grid-cols-2">
                {proofCards.map((card) => (
                  <div
                    key={card.label}
                    className="rounded-[20px] border border-white/10 bg-slate-950/55 p-4"
                  >
                    <div className="text-xs uppercase tracking-[0.18em] text-slate-400">
                      {card.label}
                    </div>
                    <div className="mt-2 text-lg font-semibold text-white">{card.title}</div>
                    <p className="mt-2 text-sm leading-6 text-slate-300">{card.text}</p>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </motion.section>

        <motion.section {...sectionFade} className="mt-6 grid gap-4 lg:grid-cols-[0.85fr_1.15fr]">
          <Card className="rounded-[22px] border-white/10 bg-white/5 text-white shadow-2xl">
            <CardContent className="p-4 sm:p-5">
              <h2 className="text-2xl brand-title">Implementation checklist</h2>
              <div className="mt-6 grid gap-3">
                {[
                  'Clear H1 that matches the service',
                  'Hero copy with audience and outcome clarity',
                  'Direct answer section near top of page',
                  'Proof-backed claim sections',
                  'Concise FAQ answers',
                  'Schema aligned to visible copy',
                  'Internal links to pricing, reports, methodology, and proof pages',
                  'Freshness marker or last updated signal',
                  'Clear next-step action button',
                ].map((item) => (
                  <div
                    key={item}
                    className="rounded-2xl border border-white/10 bg-slate-950/55 px-4 py-3 text-sm leading-6 text-slate-200"
                  >
                    {item}
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card className="rounded-[22px] border-white/10 bg-white/5 text-white shadow-2xl">
            <CardContent className="p-4 sm:p-5">
              <h2 className="text-2xl brand-title">FAQ for buyers</h2>
              <div className="mt-6 space-y-4">
                {faq.map((item) => (
                  <Accordion key={item.q} title={item.q} defaultOpen={false}>
                    <p className="mt-2 text-sm leading-7 text-slate-300">{item.a}</p>
                  </Accordion>
                ))}
              </div>
            </CardContent>
          </Card>
        </motion.section>

        <motion.section {...sectionFade} className="mt-6">
          <Card className="rounded-[22px] ui-accent-border-soft ui-accent-bg-soft text-white shadow-2xl">
            <CardContent className="p-4 sm:p-5 lg:p-6">
              <h2 className="text-2xl font-semibold tracking-tight ui-accent-text-faint">
                Structured data and trust notes
              </h2>
              <p className="mt-4 max-w-5xl text-sm leading-7 ui-accent-text-faint sm:text-base">
                Deploy Organization, WebSite, WebPage, Service, BreadcrumbList, and FAQPage schema
                where appropriate. Keep all values aligned to what the page visibly says. Do not
                claim entities, offers, or facts in JSON-LD that the page itself does not support.
                For trust posture, reinforce methodology, evidence source clarity, and visible
                last-updated signals.
              </p>
            </CardContent>
          </Card>
        </motion.section>

        <motion.section {...sectionFade} className="mt-6">
          <Card
            id="delivery"
            className="overflow-hidden rounded-[22px] border-white/10 bg-white/5 text-white shadow-2xl"
          >
            <CardContent className="relative p-4 sm:p-5 lg:p-6">
              <div className="absolute inset-0 bg-[radial-gradient(circle_at_80%_20%,rgba(251,191,36,0.16),transparent_22%),radial-gradient(circle_at_10%_90%,rgba(59,130,246,0.14),transparent_20%)]" />
              <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
                <div className="max-w-3xl">
                  <div className="text-xs uppercase tracking-[0.18em] text-slate-300">
                    Ready to fix the weak points
                  </div>
                  <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
                    Turn the audit into real page changes
                  </h2>
                  <p className="mt-3 text-sm leading-7 text-slate-200 sm:text-base">
                    Score Fix is for teams that need stronger machine-readable clarity, trust
                    posture, and evidence density maintained continuously. Connect your GitHub repo
                    via MCP and let Score Fix generate the PRs automatically when drift or
                    competitor gaps appear.
                  </p>
                </div>
                <div className="flex flex-wrap gap-3">
                  <Link
                    to={getPrimaryCtaLink(audience, 'score-fix-cta-bottom')}
                    className="inline-flex items-center justify-center rounded-2xl px-5 py-3 text-sm font-medium bg-charcoal text-white border-2 border-black/85 hover:bg-charcoal-light transition-all duration-200"
                  >
                    Get Score Fix AutoFix PR
                    <ArrowRight className="ml-2 h-4 w-4" />
                  </Link>
                  <Link
                    to="/pricing?source=score-fix-compare"
                    className="inline-flex items-center justify-center rounded-2xl border-2 border-black/85 bg-transparent hover:bg-charcoal-light text-white/80 px-5 py-3 text-sm transition-all duration-200"
                  >
                    Compare audit tiers
                  </Link>
                </div>
              </div>
            </CardContent>
          </Card>
        </motion.section>

        <footer className="px-1 pb-6 pt-8 text-sm text-slate-500">
          Last updated: March 2026 · Evidence-validated fixes for agency white-label delivery.
        </footer>
      </div>

      {canExecuteFixes && liveTargetUrl && wizardModalOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 sm:p-6">
          <button
            type="button"
            className="absolute inset-0 bg-black/70 backdrop-blur-sm"
            onClick={closeWizardModal}
            aria-label="Close Score Fix wizard modal"
          />
          <div className="relative z-[71] w-full max-w-5xl max-h-[92vh] overflow-y-auto">
            <ScoreFixWizard
              token={token || ''}
              onClose={closeWizardModal}
              auditSnapshot={{
                audit_id: liveAuditId,
                target_url: liveTargetUrl,
                visibility_score: liveVisibilityScore,
                recommendations: liveRecommendations
                  .filter((r): r is typeof r & { title: string } => typeof r.title === 'string')
                  .map((r) => ({
                    title: r.title,
                    description: r.description ?? '',
                    priority: r.priority ?? 'medium',
                    category: r.category,
                    implementation: r.implementation,
                    evidence_ids: r.evidence_ids,
                  })),
                evidence_ledger: liveEvidenceById,
              }}
              packCreditsBalance={packCreditsBalance}
              creditCost={10}
              screenshotCaptureEligible={scoreFixStatus?.screenshot_capture_eligible !== false}
              defaultScreenshotMode={scoreFixStatus?.screenshot_mode_default || 'auto'}
              modelPicker={scoreFixStatus?.model_picker}
            />
          </div>
        </div>
      )}
    </>
  );
}

export const scoreFixSeo = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  canonical: PAGE_URL,
  robots: 'index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1',
  openGraph: {
    type: 'website',
    url: PAGE_URL,
    title: PAGE_TITLE,
    description: PAGE_DESCRIPTION,
    siteName: 'AiVIS Cite Ledger',
    images: [
      {
        url: OG_IMAGE,
        alt: 'AiVIS Cite Ledger AI Visibility Score Fix page preview',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: PAGE_TITLE,
    description: PAGE_DESCRIPTION,
    image: OG_IMAGE,
  },
};

export { scoreFixJsonLd };

// client/src/views/PricingPage.tsx
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Check,
  Loader2,
  Zap,
  Shield,
  Rocket,
  ArrowRight,
  Sparkles,
  CreditCard,
  Receipt,
  WalletCards,
  ShieldCheck,
  ArrowLeft,
  Building2,
} from 'lucide-react';
import { useAuthStore } from '../stores/authStore';
import apiFetch from '../utils/api';
import { usePageMeta } from '../hooks/usePageMeta';
import { useTranslation } from 'react-i18next';
import { TIER_BRAND_PALETTE } from '../constants/uiPalette';
import {
  SOFTWARE_APPLICATION_ID,
  buildFaqSchema,
  buildOrganizationRef,
  buildOrganizationSchema,
  buildWebPageSchema,
} from '../lib/seoSchema';
import { PRICING } from '../../../shared/types';
import { getClientTierLimits } from '../lib/clientTierLimits';
import {
  CITE_LEDGER_SCORING_MANIFEST,
  CITE_LEDGER_WEIGHT_SUMMARY,
} from '../config/citeLedgerDimensions';
import TierConfirmModal from '../components/TierConfirmModal';
import { emitGrowthBrainEvent } from '../services/growthBrainService';
import { ForensicHero, ForensicStatStrip } from '../components/design/ForensicPrimitives';
import TopicClusterRail from '../components/TopicClusterRail';

type BillingPeriod = 'monthly' | 'yearly';

interface TierLimits {
  scans_per_month: number;
  pages_per_scan: number;
  competitors: number;
  cache_days: number;
  exports: boolean;
  force_refresh: boolean;
  api_access: boolean;
  white_label: boolean;
}

interface TierPrice {
  amount: number;
  formatted: string;
}

interface TierPricing {
  key: string;
  name: string;
  displayName: string;
  billingModel: 'core' | 'subscription' | 'one_time' | 'free';
  stripeReady?: boolean;
  pricing: {
    monthly: TierPrice | null;
    yearly: TierPrice | null;
    one_time?: TierPrice | null;
  };
  features: string[];
  limits: TierLimits;
  isPaid: boolean;
}

interface PricingResponse {
  success: boolean;
  tiers: TierPricing[];
  defaultTier: string;
}

interface CheckoutResponse {
  success?: boolean;
  url?: string;
  data?: string;
  error?: string;
}

const TIER_ICONS: Record<string, ReactNode> = {
  observer: <Shield className="w-6 h-6" />,
  starter: <Zap className="w-6 h-6" />,
  alignment: (
    <img
      src="/images/tier-alignment-sm.png"
      alt="Alignment"
      className="w-8 h-8 object-contain tier-icon-brand"
      loading="lazy"
      decoding="async"
    />
  ),
  signal: (
    <img
      src="/images/tier-signal-sm.png"
      alt="Signal"
      className="w-8 h-8 object-contain tier-icon-brand"
      loading="lazy"
      decoding="async"
    />
  ),
  scorefix: (
    <img
      src="/images/tier-scorefix-sm.png"
      alt="AutoFix PR"
      className="w-8 h-8 object-contain tier-icon-brand"
      loading="lazy"
      decoding="async"
    />
  ),
  agency: <Building2 className="w-6 h-6" />,
};

const TIER_COLORS: Record<string, { gradient: string; border: string; glow: string }> =
  TIER_BRAND_PALETTE;

const TIER_POSITIONING: Record<string, string> = {
  observer: 'Detect Layer: Prove whether AI systems can extract and cite your page at all.',
  starter:
    'Detect & Verify: Identify extraction failures, get evidence, and validate with consensus checks.',
  alignment:
    'Verify & Fix: Monitor citation drift over time and route verified fixes into implementation.',
  signal: 'Infrastructure: Automate the entire Detect-Verify-Remediate stack via API and webhooks.',
  agency:
    'Multi-Client Infrastructure: Run Detect-Verify-Remediate across unlimited projects at scale.',
  scorefix: 'Continuous Fixes: Evidence-triggered repairs with automated verification loops.',
};

const TIER_AUDIENCE: Record<string, string> = {
  observer: 'For teams detecting whether AI can cite you at all.',
  starter: 'For teams detecting failures and verifying extraction readiness.',
  alignment: 'For teams verifying citation stability and fixing issues at scale.',
  signal: 'For teams operating AI Citation Observability Infrastructure.',
  agency: 'For agencies and VaaS operators running branded multi-client infrastructure.',
  scorefix: 'For teams automating evidence-backed fixes and verification loops.',
};

const TIER_LAYER_LABELS: Record<string, string> = {
  observer: 'Detection Layer',
  starter: 'Detect + Verify',
  alignment: 'Verify + Fix',
  signal: 'Infrastructure Layer',
  agency: 'Multi-Client Layer',
  scorefix: 'Continuous Fixes',
};

const TIER_CORE_QUESTION: Record<string, string> = {
  observer: 'Am I visible to AI at all?',
  starter: 'Why is AI skipping me?',
  alignment: 'Who is displacing me over time?',
  signal: 'Can I automate and control this?',
  agency: 'How do I run this at scale across clients?',
  scorefix: 'Fix the gaps now — automatically.',
};

// ── Animation variants ──────────────────────────────
const STAGGER_CONTAINER = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.1 } },
};

const FADE_UP = {
  hidden: { opacity: 0, y: 20 },
  visible: {
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.42,
      ease: [0.25, 0.46, 0.45, 0.94] as [number, number, number, number],
    },
  },
};

const CARD_ITEM = {
  hidden: { opacity: 0, y: 32, scale: 0.97 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: {
      duration: 0.5,
      ease: [0.25, 0.46, 0.45, 0.94] as [number, number, number, number],
    },
  },
};


const CLIENT_PLAN_DISPLAY = {
  observer: { hasShareableLink: true, hasApiAccess: false, maxTeamMembers: 1, hasWhiteLabel: false },
  starter: { hasShareableLink: true, hasApiAccess: false, maxTeamMembers: 1, hasWhiteLabel: false },
  alignment: { hasShareableLink: true, hasApiAccess: true, maxTeamMembers: 3, hasWhiteLabel: false },
  signal: { hasShareableLink: true, hasApiAccess: true, maxTeamMembers: 10, hasWhiteLabel: true },
  agency: { hasShareableLink: true, hasApiAccess: true, maxTeamMembers: 25, hasWhiteLabel: true },
  scorefix: { hasShareableLink: true, hasApiAccess: true, maxTeamMembers: 5, hasWhiteLabel: false },
} as const;

const TIER_COPY: Record<
  string,
  { headline: string; body: string; includes: string[]; cta: string; priceLabel?: string }
> = {
  observer: {
    headline: 'Detection layer: Can AI cite you?',
    body: 'Detect whether AI systems can extract and cite your page. Observer answers the foundational question: is your content structurally extractable by AI models, or are there hidden blockers?',
    includes: [
      'extractability baseline from real AI-answer style prompts',
      'first ledger reconstruction samples',
      'citation evidence from surfaced AI responses',
    ],
    cta: 'Start free',
  },
  starter: {
    headline: "Detect + Verify: Why aren't you cited?",
    body: 'Detect extraction failures and verify readiness with consensus checks. Starter shows exactly which page structures block AI citation, ties each failure to concrete evidence, and routes verified fixes into your queue.',
    includes: [
      'full mismatch breakdown with impact labels',
      'entity-level ledger entries',
      'evidence trace per scan',
      'scan timeline replay (basic)',
      'implementation-ready corrections',
    ],
    cta: 'Get Starter',
  },
  alignment: {
    headline: 'Verify + Fix: Improve and measure.',
    body: 'Verify citation stability over time, then route fixes into implementation. Alignment tracks whether citation likelihood is improving, connects each change to its evidence impact, and surfaces drift.',
    includes: [
      'interpretation drift over time',
      'cross-scan entity graph context',
      'citation propagation history',
      'full ledger replay surface',
      'cross-model interpretation verification',
    ],
    cta: 'Get Alignment',
  },
  signal: {
    headline: 'Infrastructure: Automate the stack.',
    body: 'Signal turns the Detect-Verify-Fix stack into an operating system with higher API quotas, advanced automations, webhooks, and continuous alerting for citation decay and fix loops.',
    includes: [
      'real-time scan stream observability',
      'higher API throughput for ledger and query workloads',
      'workspace-level intelligence workflows',
      'automation and webhook operations',
      'time-travel replay of visibility states',
    ],
    cta: 'Get Signal',
  },
  agency: {
    headline: 'Multi-Client VaaS: Built for agencies.',
    body: 'Agency is built for agencies and VaaS operators. Run the full Detect-Verify-Fix stack across large client portfolios with team seats, custom domain support, and org-level automation controls.',
    includes: [
      '1,500 scans/month with multi-client orchestration',
      '30 team seats for collaboration',
      'Custom domain and org branding',
      'Agency dashboard with multi-client registry',
      'Bulk fix workflows and automation',
      'Unlimited projects under agency policy',
      'Need unlimited audits? Contact sales for a custom plan',
    ],
    cta: 'Get Agency',
  },
  scorefix: {
    headline: 'Continuous Fixes: Close the gaps.',
    body: 'Score Fix closes the Detect-Verify-Fix loop with one-time repair credits. Every gap creates a fix action that is verified automatically.',
    includes: [
      '6-hour ledger watch-mode loop',
      'Citation decay detection & entity graph repair',
      'Auto-generated GitHub PRs (up to 5/week)',
      '250 one-time repair credits per purchase',
      'Evidence delta tracking across repair cycles',
    ],
    cta: 'Get Score Fix',
  },
};

const TIER_SUMMARY: Record<
  string,
  {
    label: string;
    outcome: string;
    extractability: string;
    evidence: string[];
    bestFor: string;
  }
> = {
  observer: {
    label: 'Stage 1: Detection',
    outcome:
      'Confirms if your page can be extracted into an AI answer format and cited with confidence.',
    extractability:
      'You get a fast yes/no signal for citation eligibility before investing in deeper workflows.',
    evidence: [
      'Initial query-to-citation snapshots',
      'Top-line extractability markers',
      'First-pass evidence records',
    ],
    bestFor: 'Best for first-time validation and baseline visibility proof.',
  },
  starter: {
    label: 'Stage 2: Diagnosis',
    outcome:
      'Maps exactly why AI systems skip or weaken your mentions, with issue-level fix guidance.',
    extractability:
      'Each weakness is tied to a specific structure, entity cue, or formatting gap impacting citations.',
    evidence: [
      'Mismatch classes by severity',
      'Entity-level evidence traces',
      'Implementation-ready correction actions',
    ],
    bestFor: 'Best for teams fixing pages to increase extractable citation blocks.',
  },
  alignment: {
    label: 'Stage 3: Verification Over Time',
    outcome:
      'Shows whether your fixes are actually changing citation behavior across repeated scans.',
    extractability:
      'Tracks trend movement in extraction, mention consistency, and displacement risk over time.',
    evidence: [
      'Cross-scan citation trendlines',
      'Entity drift and competitor overlap',
      'Propagation history by query class',
    ],
    bestFor: 'Best for weekly optimization cycles and proving lift to stakeholders.',
  },
  signal: {
    label: 'Stage 4: Operations',
    outcome:
      'Turns citation intelligence into an operational loop with APIs, automations, and team workflows.',
    extractability:
      'You can route extraction failures and citation drops directly into your execution systems.',
    evidence: [
      'Live stream of visibility state changes',
      'Automation-ready ledger outputs',
      'Team workflows for response and escalation',
    ],
    bestFor: 'Best for orgs running AI visibility as an ongoing operating function.',
  },
  agency: {
    label: 'Stage 5: Operations at Scale',
    outcome:
      'Runs citation intelligence as a managed multi-client operation with org-level registries.',
    extractability:
      'Designed for agencies and VaaS operators managing AI visibility across multiple client domains.',
    evidence: [
      'Org-level citation registry aggregates',
      'Bulk scan and competitor tracking across clients',
      'Custom domain and branded ledger report exports',
    ],
    bestFor: 'Best for digital agencies, consultancies, and VaaS operators.',
  },
  scorefix: {
    label: 'Stage 6: Fix Loop',
    outcome:
      'Automates repair workflows, then verifies post-fix citation outcomes against prior evidence.',
    extractability:
      'Designed for continuous correction where extractable answer blocks must improve month over month.',
    evidence: [
      'Decay detection and repair triggers',
      'Evidence-linked Auto PR fixes',
      'Credit-metered verification cycles',
    ],
    bestFor: 'Best for teams that need always-on fixes with measurable proof.',
  },
};

const PRICING_TOPIC_CLUSTERS = [
  {
    title: 'Plan Decision Path',
    summary:
      'Compare what changes at each stage of the Detect -> Verify -> Remediate operating loop.',
    links: [
      {
        label: 'Methodology breakdown',
        to: '/methodology',
        context: 'weight model + evidence gates',
      },
      { label: 'Execution guide', to: '/guide', context: 'operator workflow by phase' },
      {
        label: 'Compare alternatives',
        to: '/compare',
        context: 'positioning against other stacks',
      },
    ],
  },
  {
    title: 'Activation And Integration',
    summary:
      'Route plan selection directly into implementation tracks for teams, APIs, and automation.',
    links: [
      { label: 'Integrations hub', to: '/integrations', context: 'alerts + workflow handoffs' },
      { label: 'API docs', to: '/api-docs', context: 'programmatic execution paths' },
      { label: 'Score Fix fixes', to: '/score-fix', context: 'evidence-linked repair loop' },
    ],
  },
] as const;

const VALUE_RAIL = [
  {
    icon: ShieldCheck,
    title: 'Depth before features',
    detail:
      'Pricing maps to interpretation depth: surface, structural, temporal, and infrastructure access to the same ledger truth.',
  },
  {
    icon: Zap,
    title: 'Ledger-native progression',
    detail:
      'Each upgrade unlocks a deeper layer of interpretation visibility, not a different scoring system.',
  },
  {
    icon: Rocket,
    title: 'Scan to upgrade loop',
    detail:
      'Run a scan, inspect proof, then unlock deeper reconstruction and control where the gaps are most visible.',
  },
] as const;

const EXTERNAL_AGENT_PRICING = [
  {
    plan: 'Starter',
    monthly: '$29/mo',
    credits: '500',
    toolsAccess: '5 tools',
    bestFor: 'Testing agents',
  },
  {
    plan: 'Builder',
    monthly: '$79/mo',
    credits: '2,000',
    toolsAccess: '15 tools',
    bestFor: 'Active dev',
  },
  {
    plan: 'Pro',
    monthly: '$199/mo',
    credits: '8,000',
    toolsAccess: 'All 20 tools',
    bestFor: 'Production agents',
  },
] as const;

type ExternalAgentPlanKey = 'starter' | 'builder' | 'pro';

const PRICING_FIGURES = {
  observerScans: getClientTierLimits('observer').auditsPerMonth,
  starterScans: getClientTierLimits('starter').auditsPerMonth,
  alignmentScans: getClientTierLimits('alignment').auditsPerMonth,
  signalScans: getClientTierLimits('signal').auditsPerMonth,
  agencyScans: getClientTierLimits('agency').auditsPerMonth,
  starterMonthly: PRICING.starter.billing.monthly,
  alignmentMonthly: PRICING.alignment.billing.monthly,
  signalMonthly: PRICING.signal.billing.monthly,
  agencyMonthly: PRICING.agency.billing.monthly,
  scoreFixOneTime: PRICING.scorefix.billing.monthly,
  scoreFixCredits: PRICING.scorefix.credits,
} as const;

const PRICING_FAQ_ITEMS = [
  {
    question: 'Is AiVIS Cite Ledger free to use?',
    answer: `Yes. Observer is permanently free and includes ${PRICING_FIGURES.observerScans} audits per month, 0-100 visibility scoring, analysis across seven weighted dimensions (${CITE_LEDGER_WEIGHT_SUMMARY}), and prioritized findings. No card is required.`,
  },
  {
    question: 'What is the difference between Observer, Starter, Alignment, and Signal?',
    answer: `Observer provides baseline scoring and a ${PRICING_FIGURES.observerScans}-scan/month probe. Starter ($${PRICING_FIGURES.starterMonthly}/mo, ${PRICING_FIGURES.starterScans} scans) adds full evidence traces, exports, and shareable reports. Alignment ($${PRICING_FIGURES.alignmentMonthly}/mo, ${PRICING_FIGURES.alignmentScans} scans) adds competitor tracking, mention digests, and deeper verification. Signal ($${PRICING_FIGURES.signalMonthly}/mo, ${PRICING_FIGURES.signalScans} scans) adds triple-model verification, alert integrations, automation webhooks, API access, and batch remediation. Agency ($${PRICING_FIGURES.agencyMonthly}/mo, ${PRICING_FIGURES.agencyScans} scans) adds multi-client orchestration controls. Score Fix is a $${PRICING_FIGURES.scoreFixOneTime} one-time add-on with ${PRICING_FIGURES.scoreFixCredits} repair credits, continuous ledger monitoring, and automated GitHub PRs.`,
  },
  {
    question: 'How are pricing and limits enforced?',
    answer:
      'Pricing display is informational. Runtime limits and eligibility are enforced server-side via /api/payment/pricing and validated at request time.',
  },
  {
    question: 'How do share links behave?',
    answer:
      'Share links create immutable snapshots of a specific audit. Access can be full or redacted depending on account policy. Links are validated at creation and only change when explicitly regenerated.',
  },
  {
    question: 'How does Score Fix billing work?',
    answer: `Score Fix is a $${PRICING_FIGURES.scoreFixOneTime} one-time add-on that includes ${PRICING_FIGURES.scoreFixCredits} repair credits, automated GitHub PR remediation, continuous ledger monitoring, and citation decay detection. Purchase Score Fix on top of any plan to unlock automated repairs. Credits do not expire on a monthly cycle.`,
  },
  {
    question: 'How does annual billing work?',
    answer:
      'Annual billing, where available, applies to subscription tiers only and is charged upfront. Observer remains free.',
  },
  {
    question: 'Can I cancel at any time?',
    answer:
      'Yes. Paid plans are managed in Billing Center and can be canceled from account settings. Access remains active through the paid period.',
  },
  {
    question: 'What is the refund policy?',
    answer:
      'Subscription payments include a 24-hour refund window from the date of payment. Refunds are not available after code has been pushed or a pull request has been confirmed through Score Fix. Observer is permanently free — no payment required.',
  },
] as const;

const REFERENCE_TIER_ORDER = [
  'observer',
  'starter',
  'alignment',
  'signal',
  'agency',
  'scorefix',
] as const;

function buildReferencePricingTiers(): TierPricing[] {
  return REFERENCE_TIER_ORDER.map((key) => {
    const pricingEntry = PRICING[key];
    const limits = getClientTierLimits(key);
    const monthlyAmount = Number(pricingEntry?.billing?.monthly ?? 0);
    const yearlyAmount = Number(pricingEntry?.billing?.yearly ?? 0);

    return {
      key,
      name: pricingEntry?.name ?? key,
      displayName: pricingEntry?.name ?? key,
      billingModel: key === 'observer' ? 'free' : key === 'scorefix' ? 'one_time' : 'subscription',
      stripeReady: false,
      pricing: {
        monthly:
          key === 'observer'
            ? null
            : {
                amount: monthlyAmount,
                formatted: formatUsd(monthlyAmount),
              },
        yearly:
          key === 'observer' || !yearlyAmount
            ? null
            : {
                amount: yearlyAmount,
                formatted: formatUsd(yearlyAmount),
              },
        one_time: null,
      },
      features: [...(TIER_COPY[key]?.includes ?? [])],
      limits: {
        scans_per_month: Number(limits?.scansPerMonth ?? 0),
        pages_per_scan: Number(limits?.pagesPerScan ?? 0),
        competitors: Number(limits?.competitors ?? 0),
        cache_days: Number(limits?.cacheDays ?? 0),
        exports: Boolean(limits?.hasExports),
        force_refresh: Boolean(limits?.hasForceRefresh),
        api_access: Boolean(limits?.hasApiAccess),
        white_label: Boolean(limits?.hasWhiteLabel),
      },
      isPaid: key !== 'observer',
    } satisfies TierPricing;
  });
}

const REFERENCE_PRICING_TIERS = enrichTiersForDisplay(buildReferencePricingTiers());

function normalizeTierPrice(input: unknown): TierPrice | null {
  if (!input || typeof input !== 'object') return null;
  const candidate = input as Record<string, unknown>;
  const amount = Number(candidate.amount ?? 0);
  const formatted = String(candidate.formatted ?? '').trim();

  if (!Number.isFinite(amount) || amount < 0) return null;

  return {
    amount,
    formatted,
  };
}

function normalizeTierLimits(input: unknown): TierLimits {
  const candidate = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};

  return {
    scans_per_month: Number(candidate.scans_per_month ?? 0),
    pages_per_scan: Number(candidate.pages_per_scan ?? 0),
    competitors: Number(candidate.competitors ?? 0),
    cache_days: Number(candidate.cache_days ?? 0),
    exports: Boolean(candidate.exports),
    force_refresh: Boolean(candidate.force_refresh),
    api_access: Boolean(candidate.api_access),
    white_label: Boolean(candidate.white_label),
  };
}

function normalizePricingTiers(input: unknown): TierPricing[] {
  if (!Array.isArray(input)) return [];

  return input
    .map((entry) => {
      if (!entry || typeof entry !== 'object') return null;
      const tier = entry as Record<string, unknown>;
      const key = String(tier.key ?? '')
        .trim()
        .toLowerCase();
      const name = String(tier.name ?? '').trim();
      const displayName = String(tier.displayName ?? tier.name ?? '').trim();

      if (!key || !name) return null;

      const pricing =
        tier.pricing && typeof tier.pricing === 'object'
          ? (tier.pricing as Record<string, unknown>)
          : {};

      const features = Array.isArray(tier.features)
        ? tier.features.map((item) => String(item ?? '').trim()).filter(Boolean)
        : [];

      return {
        key,
        name,
        displayName,
        billingModel:
          String(tier.billingModel ?? '')
            .trim()
            .toLowerCase() === 'one_time'
            ? 'one_time'
            : String(tier.billingModel ?? '')
                  .trim()
                  .toLowerCase() === 'subscription'
              ? 'subscription'
              : 'free',
        stripeReady: Boolean(tier.stripeReady),
        pricing: {
          monthly: normalizeTierPrice(pricing.monthly),
          yearly: normalizeTierPrice(pricing.yearly),
          one_time: normalizeTierPrice(pricing.one_time),
        },
        features,
        limits: normalizeTierLimits(tier.limits),
        isPaid: Boolean(tier.isPaid),
      } satisfies TierPricing;
    })
    .filter((tier) => Boolean(tier) && tier.key !== undefined) as TierPricing[];
}

function enrichTiersForDisplay(sourceTiers: TierPricing[]): TierPricing[] {
  return sourceTiers.map((tier) => {
    const nextFeatures = [...tier.features];

    const ensureFeature = (label: string, matcher: RegExp) => {
      if (nextFeatures.some((feature) => matcher.test(feature))) return;
      nextFeatures.unshift(label);
    };

    if (tier.key === 'observer') {
      ensureFeature(
        'Citation gap diagnosis',
        /citation gap|keyword intelligence|evidence clusters/i
      );
      ensureFeature('Bix AI assistant (5 messages/day)', /bix ai assistant/i);
    }

    if (tier.key === 'starter') {
      ensureFeature(
        'All recommendations with implementation code',
        /all recommendations|implementation code/i
      );
      ensureFeature('Content highlights', /content highlights/i);
      ensureFeature('PDF export', /pdf export/i);
      ensureFeature('Bix AI assistant (8 messages/day)', /bix ai assistant/i);
    }

    if (tier.key === 'alignment') {
      ensureFeature('Decision query gap analysis', /decision query gap|analytics dashboard/i);
      ensureFeature('Brand mention tracking (19 sources)', /brand mention/i);
      ensureFeature('Private exposure scan', /private exposure/i);
      ensureFeature('Competitor advantage signals', /competitor advantage|niche url/i);
      ensureFeature('MCP Server access', /mcp server/i);
      ensureFeature('Bix AI assistant (10 messages/day)', /bix ai assistant/i);
    }

    if (tier.key === 'signal') {
      ensureFeature('OpenAPI spec + OAuth 2.0 developer access', /openapi|oauth/i);
      ensureFeature(
        'Slack + Discord alerts, Zapier workflow automation',
        /slack|zapier|discord|integrations/i
      );
      ensureFeature('MCP Server for AI agent integration', /mcp server|ai agent/i);
      ensureFeature(
        'Signal+ team workflow automation (Notion/Airtable/CRM via Zapier)',
        /workflow automation|signal\+/i
      );
      ensureFeature('White-label ledger reports', /white[- ]label/i);
      ensureFeature('Bix AI assistant (30 messages/day)', /bix ai assistant/i);
    }

    if (tier.key === 'agency') {
      ensureFeature('Everything in Signal, plus:', /everything in signal/i);
      ensureFeature('Custom domain and org branding', /custom domain|org branding/i);
      ensureFeature(
        'Agency dashboard and org-level citation registry',
        /agency dashboard|org.level/i
      );
      ensureFeature('Bulk fix workflows and embed widgets', /bulk fix|embed widget/i);
    }

    if (tier.key === 'scorefix') {
      ensureFeature('Everything in Signal, plus:', /everything in signal/i);
      ensureFeature('Automated GitHub PR remediation via MCP', /automated.*pr|github.*mcp|autopr/i);
    }

    return {
      ...tier,
      features: Array.from(new Set(nextFeatures.map((f) => f.trim()))).filter(Boolean),
    };
  });
}

function formatUsd(value: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: value % 1 === 0 ? 0 : 2,
  }).format(value);
}

function PricingCard({
  tier,
  billingPeriod,
  onSelect,
  onStartTrial,
  currentTier,
  isLoading,
  isHighlighted,
  canStartTrial,
  isStartingTrial,
}: {
  tier: TierPricing;
  billingPeriod: BillingPeriod;
  onSelect: (tierKey: string) => void | Promise<void>;
  onStartTrial?: () => void | Promise<void>;
  currentTier?: string;
  isLoading?: boolean;
  isHighlighted?: boolean;
  canStartTrial?: boolean;
  isStartingTrial?: boolean;
}) {
  const pricing = tier.pricing;
  const isOneTime = tier.billingModel === 'one_time';
  const price = isOneTime
    ? (pricing.one_time ?? pricing.monthly)
    : billingPeriod === 'yearly'
      ? pricing.yearly
      : pricing.monthly;
  const isFree = tier.billingModel === 'free' || !tier.isPaid;
  const isCurrent = currentTier?.toLowerCase() === tier.key.toLowerCase();
  const stripeReady = tier.stripeReady !== false;
  const colors = TIER_COLORS[tier.key] || TIER_COLORS.observer;
  const tierCopy = TIER_COPY[tier.key];

  const yearlyEffectiveMonthly =
    pricing.yearly && pricing.yearly.amount > 0 ? pricing.yearly.amount / 12 : null;

  const yearlySavings =
    pricing.monthly && pricing.yearly
      ? Math.max(0, pricing.monthly.amount * 12 - pricing.yearly.amount)
      : 0;

  return (
    <div id={tier.key} className="relative group h-full">
      <div
        className={`absolute -inset-0.5 bg-gradient-to-r ${colors.gradient} rounded-2xl blur opacity-0 transition duration-500 ${
          isHighlighted ? 'opacity-50' : 'group-hover:opacity-35'
        }`}
      />

      <div
        className={`relative h-full bg-charcoal rounded-2xl p-7 flex flex-col transition-all duration-300 hover:translate-y-[-2px] ${
          isHighlighted
            ? `${colors.border} border-2 shadow-2xl ${colors.glow}`
            : 'border border-white/10 hover:border-white/20'
        }`}
      >
        {isHighlighted && (
          <div
            className={`absolute -top-3 left-1/2 -translate-x-1/2 px-3 py-1 bg-gradient-to-r ${colors.gradient} text-white text-xs font-bold tracking-wider rounded-full flex items-center gap-1`}
          >
            <Sparkles className="w-3 h-3" />
            RECOMMENDED
          </div>
        )}

        <div className="mb-5">
          {isFree && (
            <div className="mb-2">
              <span className="inline-flex items-center px-2.5 py-1 rounded-full border ui-accent-border-strong ui-accent-bg-soft ui-accent-text-soft text-[10px] font-black tracking-[0.11em] uppercase">
                FREE
              </span>
            </div>
          )}
          {isOneTime && (
            <div className="mb-2">
              <span className="inline-flex items-center px-2.5 py-1 rounded-full border ui-accent-border-strong ui-accent-bg-soft ui-accent-text-soft text-[10px] font-black tracking-[0.11em] uppercase">
                ONE-TIME
              </span>
            </div>
          )}

          <div className="flex items-center gap-3 mb-2">
            <div className={`p-2 rounded-lg bg-gradient-to-br ${colors.gradient} text-white`}>
              {TIER_ICONS[tier.key] || <Shield className="w-6 h-6" />}
            </div>
            <div>
              <h3 className="text-2xl font-bold text-white">{tier.name}</h3>
              <p className="text-xs text-white/45">
                {tierCopy?.headline || TIER_AUDIENCE[tier.key]}
              </p>
            </div>
          </div>
        </div>

        <div className="mb-5">
          {tierCopy?.priceLabel ? (
            <div className="flex items-baseline gap-1">
              <span className="text-4xl font-bold text-white">{tierCopy.priceLabel}</span>
            </div>
          ) : isFree ? (
            <div className="flex items-baseline gap-1">
              <span className="text-4xl font-bold text-white">$0</span>
              <span className="text-white/60">/forever</span>
            </div>
          ) : isOneTime ? (
            <div>
              <div className="flex items-baseline gap-1">
                <span className="text-4xl font-bold text-white">${price?.amount ?? 0}</span>
                <span className="text-white/60">one-time</span>
              </div>
              <p className="text-xs text-white/75 mt-1">
                One payment • no recurring subscription charge
              </p>
            </div>
          ) : billingPeriod === 'yearly' && price ? (
            <div>
              <div className="flex items-baseline gap-1">
                <span className="text-4xl font-bold text-white">
                  ${yearlyEffectiveMonthly?.toFixed(2) ?? '0.00'}
                </span>
                <span className="text-white/60">/month</span>
              </div>
              <p className="text-xs text-white/75 mt-1">
                Billed annually at {formatUsd(price.amount)}/year
              </p>
            </div>
          ) : (
            <div className="flex items-baseline gap-1">
              <span className="text-4xl font-bold text-white">${price?.amount ?? 0}</span>
              <span className="text-white/60">/month</span>
            </div>
          )}

          {!isOneTime && billingPeriod === 'yearly' && yearlySavings > 0 && (
            <p className="text-xs text-white/80 mt-1">Save {formatUsd(yearlySavings)}/year</p>
          )}
        </div>

        <p className="text-sm text-white/60 mb-6 pb-5 border-b border-white/10 min-h-[72px] leading-relaxed">
          {tierCopy?.body || `→ ${TIER_POSITIONING[tier.key]}`}
        </p>

        <ul className="space-y-3 mb-8 flex-grow min-h-[210px]">
          {(tierCopy?.includes || tier.features).map((feature, idx) => (
            <li
              key={`${tier.key}-${idx}-${feature}`}
              className="flex items-start gap-2.5 text-sm text-white/75"
            >
              <Check className="w-4 h-4 ui-accent-text-strong flex-shrink-0 mt-0.5" />
              <span>{feature}</span>
            </li>
          ))}
        </ul>

        <div
          className={`grid grid-cols-2 gap-3 mb-6 p-4 bg-charcoal-light rounded-xl border ${colors.border}`}
        >
          <div className="text-center">
            <p className="text-lg font-bold text-white">{tier.limits.scans_per_month}</p>
            <p className="text-xs text-white/60">
              {isOneTime ? 'included reconstructions' : 'ledger reconstructions/mo'}
            </p>
          </div>
          <div className="text-center">
            <p className="text-lg font-bold text-white">{tier.limits.pages_per_scan}</p>
            <p className="text-xs text-white/60">evidence window</p>
          </div>
        </div>

        {isOneTime && (
          <p className="-mt-4 mb-6 text-[11px] text-white/65">
            One-time purchase includes a fixed audit-credit allotment (not a monthly reset).
          </p>
        )}

        <button
          onClick={() => onSelect(tier.key)}
          disabled={isCurrent || isLoading || (!isFree && !stripeReady)}
          className={`w-full py-3 px-4 rounded-full font-semibold text-sm transition-all duration-200 flex items-center justify-center gap-2 ${
            isCurrent
              ? 'bg-charcoal-light text-white/50 cursor-not-allowed'
              : !isFree && !stripeReady
                ? 'bg-charcoal-light text-white/40 cursor-not-allowed border border-white/8'
                : isHighlighted
                  ? `bg-gradient-to-r ${colors.gradient} text-white hover:opacity-90 shadow-lg ${colors.glow}`
                  : isFree
                    ? 'bg-charcoal border border-white/12 text-white hover:bg-charcoal-light'
                    : 'bg-charcoal-light border border-white/10 text-white/85 hover:bg-charcoal'
          }`}
          type="button"
        >
          {isLoading ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : isCurrent ? (
            'Current Plan'
          ) : !isFree && !stripeReady ? (
            'Contact Support'
          ) : isFree ? (
            tierCopy?.cta || 'Start Free'
          ) : isOneTime ? (
            tierCopy?.cta || 'Buy One-Time'
          ) : (
            tierCopy?.cta || (
              <>
                Upgrade <ArrowRight className="w-4 h-4" />
              </>
            )
          )}
        </button>

        {canStartTrial && tier.key === 'alignment' && !isCurrent && onStartTrial && (
          <button
            onClick={onStartTrial}
            disabled={isStartingTrial}
            className="w-full mt-2 py-2.5 px-4 rounded-full text-xs font-semibold transition-all duration-200 flex items-center justify-center gap-2 border border-white/15 bg-charcoal text-white/85 hover:bg-charcoal-light hover:border-white/25"
            type="button"
          >
            {isStartingTrial ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" />
                Start 14-Day Free Trial
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );
}

function PricingPageSkeleton() {
  return (
    <div className="space-y-8">
      {[1, 2, 3, 4, 5].map((i) => (
        <div key={i} className="grid gap-5 lg:grid-cols-12">
          <div className="lg:col-span-7 bg-charcoal border border-white/10 rounded-2xl p-6 animate-pulse">
            <div className="h-3 w-28 bg-charcoal-light rounded mb-4" />
            <div className="h-8 w-2/3 bg-charcoal-light rounded mb-3" />
            <div className="h-4 w-full bg-charcoal-light rounded mb-2" />
            <div className="h-4 w-5/6 bg-charcoal-light rounded mb-4" />
            <div className="space-y-2">
              {[1, 2, 3].map((j) => (
                <div key={j} className="h-4 bg-charcoal-light rounded w-full" />
              ))}
            </div>
          </div>
          <div className="lg:col-span-5 bg-charcoal border border-white/10 rounded-2xl p-6 animate-pulse">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 bg-charcoal-light rounded-lg" />
              <div>
                <div className="h-5 w-24 bg-charcoal-light rounded mb-1" />
                <div className="h-3 w-32 bg-charcoal-light rounded" />
              </div>
            </div>
            <div className="h-10 w-28 bg-charcoal-light rounded mb-4" />
            <div className="h-4 w-full bg-charcoal-light rounded mb-4" />
            <div className="space-y-2 mb-6">
              {[1, 2, 3, 4].map((j) => (
                <div key={j} className="h-4 bg-charcoal-light rounded w-full" />
              ))}
            </div>
            <div className="h-12 bg-charcoal-light rounded-xl" />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function PricingPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { user, token, isAuthenticated, logout } = useAuthStore();

  const [billingPeriod, setBillingPeriod] = useState<BillingPeriod>('yearly');
  const [tiers, setTiers] = useState<TierPricing[]>(REFERENCE_PRICING_TIERS);
  const [isLoadingPricing, setIsLoadingPricing] = useState(false);
  const [isCheckingOutTier, setIsCheckingOutTier] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [canStartTrial, setCanStartTrial] = useState(false);
  const [isStartingTrial, setIsStartingTrial] = useState(false);
  const [isCheckingOutAgentPlan, setIsCheckingOutAgentPlan] = useState<ExternalAgentPlanKey | null>(
    null
  );
  const [pendingTierKey, setPendingTierKey] = useState<string | null>(null);
  const [searchParams] = useSearchParams();
  const [totalAudits, setTotalAudits] = useState<number | null>(null);
  const [avgScore, setAvgScore] = useState<number | null>(null);

  const copy = {
    platformBadge: t(
      'pricingPage.platformBadge',
      'AiVIS Cite Ledger - AI Visibility Intelligence Platform'
    ),
    heroTitle: t('pricingPage.heroTitle', 'Choose the plan that fixes your citation gap fastest'),
    heroBody: t(
      'pricingPage.heroBody',
      'If AI answers are sending prospects to competitors, start with the plan that matches your bottleneck: detect the blocker, verify root cause, then ship fixes with measurable lift.'
    ),
    quickAnswer: t('pricingPage.quickAnswer', 'Quick answer'),
    designedTitle: t(
      'pricingPage.designedTitle',
      'Designed for citation extraction, not vanity metrics'
    ),
    compareTitle: t('pricingPage.compareTitle', 'Compare plans at a glance'),
    pricingQuestions: t('pricingPage.pricingQuestions', 'Pricing questions'),
    architectureEyebrow: t(
      'pricingPage.architectureEyebrow',
      'AiVIS Cite Ledger plan architecture'
    ),
    architectureTitle: t(
      'pricingPage.architectureTitle',
      'Choose the operating layer, not just a price'
    ),
    architectureSubtitle: t(
      'pricingPage.architectureSubtitle',
      'Every tier maps to a clear stage of the citation loop: detect, verify, fix, and automate with evidence trails.'
    ),
    limitChip: t('pricingPage.limitChip', 'Server-authoritative limits'),
    ledgerChip: t('pricingPage.ledgerChip', 'Immutable evidence outputs'),
    noTheaterChip: t('pricingPage.noTheaterChip', 'No synthetic score theater'),
    totalAudits: t('pricingPage.totalAudits', 'Total audits completed'),
    averageScore: t('pricingPage.averageScore', 'Average visibility score'),
    annualSavings: t('pricingPage.annualSavings', 'Max annual savings'),
    freeTier: t('pricingPage.freeTier', 'Free tier live now'),
    trial: t('pricingPage.trial', '14-day Alignment trial available'),
    evidenceBacked: t(
      'pricingPage.evidenceBacked',
      `Evidence-backed by CITE LEDGER · scoring contract ${CITE_LEDGER_SCORING_MANIFEST.version}`
    ),
    quickAnswerBody: t(
      'pricingPage.quickAnswerBody',
      'Observer answers: can AI cite us at all? Starter and Alignment answer: what is broken and how do we fix it this sprint? Signal, Agency, and Score Fix answer: how do we keep citation coverage stable as we scale?'
    ),
  };

  useEffect(() => {
    apiFetch('/api/public/benchmarks')
      .then((r) => r.json())
      .then((d) => {
        if (d?.success && d.benchmarks) {
          if (d.benchmarks.total_audits) setTotalAudits(d.benchmarks.total_audits);
          if (d.benchmarks.avg_score) setAvgScore(d.benchmarks.avg_score);
        }
      })
      .catch(() => {});
  }, []);

  const currentTier = String(user?.tier || 'observer').toLowerCase();

  // Auto-open confirm modal when navigated here with ?tier=X&confirm=1 (e.g. from UpgradeWall)
  useEffect(() => {
    const tierParam = searchParams.get('tier');
    const confirmParam = searchParams.get('confirm');
    if (tierParam && confirmParam === '1' && isAuthenticated && tiers.length > 0) {
      if (['starter', 'alignment', 'signal', 'scorefix', 'agency'].includes(tierParam)) {
        void emitGrowthBrainEvent({
          eventType: 'upgrade_prompt_seen',
          source: 'pricing_confirm_deeplink',
          tier: currentTier,
          dedupeSessionKey: `upgrade_prompt_seen:pricing_confirm:${tierParam}`,
          metadata: {
            targetTier: tierParam,
          },
        });
        setPendingTierKey(tierParam);
      }
    }
  }, [searchParams, tiers.length, isAuthenticated, currentTier]);

  const yearlySavingsPercent = Math.max(
    0,
    ...tiers
      .filter((tier) => tier.pricing.monthly && tier.pricing.yearly)
      .map((tier) => {
        const monthly = tier.pricing.monthly!.amount;
        const yearly = tier.pricing.yearly!.amount;
        const annualMonthlyCost = monthly * 12;
        if (annualMonthlyCost <= 0 || yearly >= annualMonthlyCost) return 0;
        return Math.round(((annualMonthlyCost - yearly) / annualMonthlyCost) * 100);
      })
  );

  useEffect(() => {
    const hash = String(location.hash || '').trim();
    if (!hash) return;

    const anchorId = hash.replace(/^#/, '');
    if (!anchorId) return;

    const scrollToAnchor = () => {
      const node = document.getElementById(anchorId);
      if (!node) return false;
      node.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return true;
    };

    if (scrollToAnchor()) return;

    const timer = window.setTimeout(() => {
      scrollToAnchor();
    }, 220);

    return () => {
      window.clearTimeout(timer);
    };
  }, [location.hash, tiers.length, isLoadingPricing]);

  const teamRoleUseCases = [
    {
      role: 'Founder',
      fit: 'Observer / Alignment',
      outcome: 'Validate AI visibility quickly and share proof links with advisors or clients.',
    },
    {
      role: 'AI Visibility Lead',
      fit: 'Alignment / Signal',
      outcome: 'Prioritize evidence-backed fixes and monitor score momentum sprint-to-sprint.',
    },
    {
      role: 'Content Ops',
      fit: 'Alignment / Signal',
      outcome: 'Ship extractable pages with clearer entities, structure, and citation readiness.',
    },
    {
      role: 'Agency PM',
      fit: 'Signal / Score Fix',
      outcome:
        'Coordinate teams with integrations, automation, and client-ready reporting workflows.',
    },
    {
      role: 'Remediation Lead',
      fit: 'Score Fix (Managed)',
      outcome:
        'Run recurring evidence-linked remediation with monthly verification handoff and proof packets.',
    },
  ] as const;

  const surfacedFeatureLinks = [
    { label: 'JSON-LD audit', href: '/guide', kind: 'page' as const },
    { label: 'Meta tag audit', href: '/guide', kind: 'page' as const },
    { label: 'Heading structure', href: '/guide', kind: 'page' as const },
    { label: 'robots.txt check', href: '/guide', kind: 'page' as const },
    { label: 'Sitemap validation', href: '/guide', kind: 'page' as const },
    { label: 'Slack + Discord alerts (Signal+)', href: '/integrations', kind: 'page' as const },
    {
      label: 'Zapier automations (Notion, Airtable, CRM)',
      href: '/integrations',
      kind: 'page' as const,
    },
    {
      label: 'OpenAPI 3.0 + OAuth 2.0 (Alignment+)',
      href: '/api-docs',
      kind: 'page' as const,
    },
    { label: 'MCP Server for AI agents (Signal+)', href: '/mcp', kind: 'page' as const },
    {
      label: 'Automated GitHub PR remediation (Score Fix)',
      href: '/scorefix-tier',
      kind: 'page' as const,
    },
  ] as const;

  const rollingPriceValidUntil = `${new Date().getUTCFullYear() + 1}-12-31`;

  usePageMeta({
    title: 'Pricing',
    description:
      'Six plans from free detection to portfolio-scale remediation. Pick the fastest path to fix AI citation blockers with evidence-backed audits, verification, and automation.',
    path: '/pricing',
    ogTitle: 'AI Visibility Audit Pricing Plans',
    structuredData: [
      buildOrganizationSchema(),
      {
        '@context': 'https://schema.org',
        '@type': ['SoftwareApplication', 'WebApplication'],
        '@id': 'https://aivis.biz/#software-pricing',
        name: 'AiVIS Cite Ledger',
        url: 'https://aivis.biz/pricing',
        description:
          'AiVIS Cite Ledger pricing for AI visibility audits with evidence-backed scoring, competitive intelligence, citation testing, and automated remediation.',
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Web',
        publisher: buildOrganizationRef(),
        aggregateRating: {
          '@type': 'AggregateRating',
          ratingValue: '4.8',
          reviewCount: '47',
          bestRating: '5',
          worstRating: '1',
        },
        offers: [
          {
            '@type': 'Offer',
            name: 'Observer [Free]',
            price: '0',
            priceCurrency: 'USD',
            url: 'https://aivis.biz/pricing#observer',
            availability: 'https://schema.org/InStock',
            priceValidUntil: rollingPriceValidUntil,
            description:
              'Free tier with evidence-backed scoring, BRAG evidence IDs, and 3 audits per month.',
          },
          {
            '@type': 'Offer',
            name: 'Starter',
            price: String(PRICING.starter.billing.monthly),
            priceCurrency: 'USD',
            url: 'https://aivis.biz/pricing#starter',
            availability: 'https://schema.org/InStock',
            priceValidUntil: rollingPriceValidUntil,
            description:
              'Manual remediation playbooks, exports, and shareable reporting for growing teams.',
          },
          {
            '@type': 'Offer',
            name: 'Alignment [Core]',
            price: String(PRICING.alignment.billing.monthly),
            priceCurrency: 'USD',
            url: 'https://aivis.biz/pricing#alignment',
            availability: 'https://schema.org/InStock',
            priceValidUntil: rollingPriceValidUntil,
            description:
              'Competitor tracking, brand mention scanning, reverse-engineer tools, and recurring intelligence workflows.',
          },
          {
            '@type': 'Offer',
            name: 'Signal [Pro]',
            price: String(PRICING.signal.billing.monthly),
            priceCurrency: 'USD',
            url: 'https://aivis.biz/pricing#signal',
            availability: 'https://schema.org/InStock',
            priceValidUntil: rollingPriceValidUntil,
            description:
              'Triple-check AI validation, citation testing, developer access, team workflows, and white-label reporting.',
          },
          {
            '@type': 'Offer',
            name: 'Score Fix [AutoFix PR]',
            price: String(PRICING.scorefix.billing.monthly),
            priceCurrency: 'USD',
            url: 'https://aivis.biz/pricing#scorefix',
            availability: 'https://schema.org/InStock',
            priceValidUntil: rollingPriceValidUntil,
            description:
              'One-time AutoFix PR remediation add-on with 250 repair credits and evidence-linked GitHub remediation.',
          },
        ],
      },
      buildWebPageSchema({
        path: '/pricing',
        name: 'AI Visibility Audit Pricing Plans',
        description:
          'Compare Observer, Starter, Alignment, Signal, Agency, and Score Fix plans for AI visibility audits, competitive intelligence, and automated remediation.',
        mainEntityId: SOFTWARE_APPLICATION_ID,
      }),
      {
        ...buildFaqSchema([...PRICING_FAQ_ITEMS]),
        '@id': 'https://aivis.biz/pricing#faq',
      },
    ],
  });

  useEffect(() => {
    const controller = new AbortController();

    async function fetchPricing() {
      try {
        if (tiers.length === 0) {
          setIsLoadingPricing(true);
        }
        setError(null);

        const response = await apiFetch('/api/payment/pricing', {
          method: 'GET',
          signal: controller.signal,
          timeoutMs: 12_000,
        });

        if (!response.ok) {
          throw new Error(`Failed to load pricing (${response.status})`);
        }

        const data = (await response.json()) as PricingResponse;
        const normalized = normalizePricingTiers(data?.tiers || []);

        if (data?.success && normalized.length > 0) {
          setTiers(enrichTiersForDisplay(normalized));
        } else {
          setTiers(REFERENCE_PRICING_TIERS);
        }
      } catch (err: any) {
        if (controller.signal.aborted) return;
        console.warn('Pricing fetch unavailable:', err);
        setTiers((current) => (current.length > 0 ? current : REFERENCE_PRICING_TIERS));
      } finally {
        if (!controller.signal.aborted) {
          setIsLoadingPricing(false);
        }
      }
    }

    fetchPricing();

    return () => controller.abort();
  }, [tiers.length]);

  // Check trial eligibility when authenticated
  useEffect(() => {
    if (!isAuthenticated || !token) {
      // Show trial CTA to anonymous visitors — clicking will redirect to signup
      setCanStartTrial(true);
      return;
    }
    // Only observers who haven't trialed are eligible
    if (currentTier !== 'observer') {
      setCanStartTrial(false);
      return;
    }

    const controller = new AbortController();
    (async () => {
      try {
        const res = await apiFetch('/api/trial/status', {
          signal: controller.signal,
        });
        if (!res.ok) {
          console.warn('[PricingPage] Trial status check failed:', res.status);
          setCanStartTrial(false);
          return;
        }
        const data = await res.json();
        // Can start trial only if not currently active and not already used
        setCanStartTrial(!data.active && !data.trialUsed);
      } catch (err: any) {
        if (!controller.signal.aborted) {
          console.warn('[PricingPage] Trial status check error:', err?.message);
        }
        setCanStartTrial(false);
      }
    })();
    return () => controller.abort();
  }, [isAuthenticated, token, currentTier]);

  async function handleStartTrial() {
    if (!isAuthenticated || !token) {
      navigate('/auth?mode=signup&redirect=/pricing');
      return;
    }
    setIsStartingTrial(true);
    setError(null);
    try {
      const res = await apiFetch('/api/billing/start-trial', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || 'Failed to start trial');
        return;
      }
      // Navigate to welcome page so user sees what they just unlocked
      navigate('/app/welcome?tier=alignment');
    } catch (err: any) {
      console.error('[PricingPage] Start trial error:', err);
      setError('Failed to start trial. Please try again.');
    } finally {
      setIsStartingTrial(false);
    }
  }

  async function handleSelectTier(tierKey: string) {
    if (tierKey === 'observer') {
      navigate('/');
      return;
    }

    if (!isAuthenticated || !token) {
      navigate('/auth?mode=signin&redirect=/pricing');
      return;
    }

    // Show tier intro + confirmation modal before proceeding to Stripe checkout
    void emitGrowthBrainEvent({
      eventType: 'upgrade_prompt_seen',
      source: 'pricing_tier_select',
      tier: currentTier,
      dedupeSessionKey: `upgrade_prompt_seen:pricing_select:${tierKey}`,
      metadata: {
        targetTier: tierKey,
      },
    });
    setPendingTierKey(tierKey);
  }

  async function handleConfirmCheckout(tierKey: string) {
    void emitGrowthBrainEvent({
      eventType: 'upgrade_clicked',
      source: 'pricing_checkout_confirm',
      tier: currentTier,
      metadata: {
        targetTier: tierKey,
        billingPeriod,
      },
    });
    setIsCheckingOutTier(tierKey);
    setError(null);

    try {
      const response = await apiFetch('/api/payment/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          tier: tierKey,
          billingPeriod,
        }),
      });

      if (response.status === 401) {
        logout();
        navigate('/auth?mode=signin');
        return;
      }

      const data = (await response.json()) as CheckoutResponse;
      const checkoutUrl = data.url || data.data;

      if (!response.ok || !checkoutUrl) {
        setError(data.error || `Failed to create checkout session (${response.status})`);
        return;
      }

      // Store pending tier so PaymentSuccessPage can redirect to the welcome intro
      sessionStorage.setItem('aivis_pending_tier', tierKey);
      window.location.assign(checkoutUrl);
    } catch (err) {
      console.error('Checkout error:', err);
      setError('Failed to start checkout. Please try again.');
    } finally {
      setIsCheckingOutTier(null);
    }
  }

  async function handleExternalAgentCheckout(planKey: ExternalAgentPlanKey) {
    if (!isAuthenticated || !token) {
      navigate('/auth?mode=signin&redirect=/pricing#external-agent-pricing');
      return;
    }

    setIsCheckingOutAgentPlan(planKey);
    setError(null);
    try {
      const response = await apiFetch('/api/payment/agent-suite/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          planKey,
        }),
      });

      if (response.status === 401) {
        logout();
        navigate('/auth?mode=signin&redirect=/pricing#external-agent-pricing');
        return;
      }

      const data = (await response.json()) as CheckoutResponse;
      const checkoutUrl = data.url || data.data;
      if (!response.ok || !checkoutUrl) {
        setError(
          data.error || `Failed to create external agent plan checkout (${response.status})`
        );
        return;
      }

      sessionStorage.setItem('aivis_pending_agent_plan', planKey);
      window.location.assign(checkoutUrl);
    } catch (err) {
      console.error('External agent checkout error:', err);
      setError('Failed to start external agent plan checkout. Please try again.');
    } finally {
      setIsCheckingOutAgentPlan(null);
    }
  }

  async function handleModalStartTrial() {
    if (!isAuthenticated || !token) {
      navigate('/auth?mode=signup&redirect=/pricing');
      return;
    }
    void emitGrowthBrainEvent({
      eventType: 'upgrade_clicked',
      source: 'pricing_trial_start',
      tier: currentTier,
      metadata: {
        action: 'start_trial',
        targetTier: 'signal',
      },
    });
    setIsStartingTrial(true);
    setError(null);
    try {
      const res = await apiFetch('/api/billing/start-trial', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || 'Failed to start trial');
        return;
      }
      navigate('/app/welcome?tier=signal');
    } catch (err: any) {
      console.error('[PricingPage] Start trial error:', err);
      setError('Failed to start trial. Please try again.');
    } finally {
      setIsStartingTrial(false);
    }
  }

  return (
    <div className="text-white forensic-frame forensic-frame--pricing">
      <div className="max-w-6xl mx-auto px-4 py-16 relative">
        <ForensicHero
          eyebrow={copy.architectureEyebrow}
          title={copy.architectureTitle}
          subtitle={copy.architectureSubtitle}
          className="mb-10"
          actions={
            <>
              <span className="forensic-chip">{copy.limitChip}</span>
              <span className="forensic-chip">{copy.ledgerChip}</span>
              <span className="forensic-chip">{copy.noTheaterChip}</span>
            </>
          }
        >
          <ForensicStatStrip
            items={[
              {
                label: copy.totalAudits,
                value: totalAudits ? `${totalAudits.toLocaleString()}+` : '...',
              },
              {
                label: copy.averageScore,
                value: avgScore ? `${avgScore}/100` : '...',
              },
              {
                label: copy.annualSavings,
                value: yearlySavingsPercent > 0 ? `${yearlySavingsPercent}%` : '0%',
              },
            ]}
          />
        </ForensicHero>

        <div id="overview" className="section-anchor text-center mb-20">
          <div className="inline-flex items-center gap-2 px-4 py-2 bg-charcoal-light border border-white/10 rounded-full text-sm text-white/70 mb-8">
            <Sparkles className="w-4 h-4" />
            {copy.platformBadge}
          </div>

          <div className="lonely-text">
            <h1 className="text-5xl md:text-7xl brand-title-lg mb-6 leading-tight tracking-tight">
              {copy.heroTitle}
            </h1>
            <p className="text-xl text-white/65 max-w-2xl mx-auto leading-relaxed">
              {copy.heroBody}
            </p>

            <div className="mt-10 flex flex-wrap justify-center gap-2 text-[11px] text-white/65">
              <span className="px-2.5 py-1 rounded-full border ui-accent-border-strong ui-accent-bg-soft ui-accent-text-soft font-black tracking-[0.1em] uppercase">
                {copy.freeTier}
              </span>
              {canStartTrial && (
                <span className="px-2.5 py-1 rounded-full border border-[#c8a96e]/35 bg-[#c8a96e]/12 text-[#f0e4c8] font-black tracking-[0.1em] uppercase">
                  {copy.trial}
                </span>
              )}
              <span className="px-2.5 py-1 rounded-full border ui-accent-border-soft ui-accent-bg-soft ui-accent-text">
                {copy.evidenceBacked}
              </span>
            </div>
          </div>

          <div className="mt-8 max-w-3xl mx-auto rounded-2xl border border-cyan-400/20 bg-cyan-500/[0.08] p-5 text-left">
            <h2 className="text-lg font-semibold text-white mb-2">{copy.quickAnswer}</h2>
            <p className="text-sm text-white/75 leading-relaxed">{copy.quickAnswerBody}</p>
          </div>

          <div className="mt-4 max-w-3xl mx-auto rounded-2xl border border-emerald-400/20 bg-emerald-500/[0.08] p-5 text-left">
            <h2 className="text-lg font-semibold text-white mb-2">How purchase actually works</h2>
            <div className="space-y-1.5 text-sm text-white/75 leading-relaxed">
              <p>1. Select your tier and confirm your choice in-app.</p>
              <p>2. You are redirected to Stripe Checkout for secure payment.</p>
              <p>3. After payment, you return to AiVIS with your new tier entitlements active.</p>
            </div>
          </div>

          <TopicClusterRail
            className="mt-8 text-left"
            eyebrow="Pricing navigation clusters"
            heading="Choose a tier with implementation context"
            description="These clusters route pricing decisions into the exact operating surfaces teams use after checkout."
            clusters={PRICING_TOPIC_CLUSTERS}
          />
        </div>

        {/* ── Social proof strip ──────────────────────────── */}
        <div className="forensic-social-strip flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-[11px] text-white/50 mb-12">
          <span className="flex items-center gap-1.5">
            <Shield className="w-3.5 h-3.5 ui-accent-text-strong" />
            <strong className="text-white/70">
              {totalAudits ? `${totalAudits.toLocaleString()}+` : '…'}
            </strong>{' '}
            audits completed
          </span>
          <span className="text-white/15">|</span>
          <span className="flex items-center gap-1.5">
            <Zap className="w-3.5 h-3.5 text-[#c8a96e]/70" />
            {avgScore ? `${avgScore}/100` : '…'} avg visibility score
          </span>
          <span className="text-white/15">|</span>
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 ui-accent-text-strong" />
            256-bit encrypted
          </span>
          <span className="text-white/15">|</span>
          <span className="flex items-center gap-1.5">
            <CreditCard className="w-3.5 h-3.5 text-[#ffb830]/70" />
            Stripe-secured billing
          </span>
        </div>

        <div className="text-center mb-10 rounded-2xl border border-white/8 bg-charcoal-light/40 p-7">
          <h2 className="text-3xl font-bold text-white mb-4 tracking-tight">
            {copy.designedTitle}
          </h2>
          <p className="text-white/60 max-w-3xl mx-auto text-[15px] leading-relaxed">
            AiVIS Cite Ledger measures whether AI systems can pull a usable answer from your
            content, attribute it correctly, and keep citing you as competition evolves.
          </p>
        </div>

        <div
          id="plans"
          className="section-anchor forensic-pricing-toggle-row flex justify-center mb-10"
        >
          <div className="forensic-pricing-toggle relative bg-charcoal-light border border-white/10 rounded-full p-1.5 flex items-center">
            <button
              onClick={() => setBillingPeriod('monthly')}
              className={`forensic-pricing-toggle-btn relative px-6 py-2.5 rounded-full text-sm font-medium transition-all duration-300 ${
                billingPeriod === 'monthly' ? 'text-white' : 'text-white/60 hover:text-white'
              }`}
              type="button"
            >
              {billingPeriod === 'monthly' && (
                <div className="absolute inset-0 bg-charcoal rounded-full" />
              )}
              <span className="relative">{t('pricing.monthly')}</span>
            </button>

            <button
              onClick={() => setBillingPeriod('yearly')}
              className={`forensic-pricing-toggle-btn relative px-6 py-2.5 rounded-full text-sm font-medium transition-all duration-300 ${
                billingPeriod === 'yearly' ? 'text-white' : 'text-white/60 hover:text-white'
              }`}
              type="button"
            >
              {billingPeriod === 'yearly' && (
                <div className="absolute inset-0 bg-gradient-to-r from-white/35 to-white/22 rounded-full" />
              )}
              <span className="relative flex items-center gap-2">
                {t('pricing.yearly')}
                {yearlySavingsPercent > 0 && (
                  <span className="px-2 py-0.5 bg-charcoal text-white/80 text-xs font-semibold rounded-full border border-white/10">
                    Save {yearlySavingsPercent}%
                  </span>
                )}
              </span>
            </button>
          </div>
        </div>

        {/* ── Staggered tier narratives + cards ─────────────────────────── */}
        {isLoadingPricing ? (
          <PricingPageSkeleton />
        ) : error && tiers.length === 0 ? (
          <div className="text-center py-12">
            <p className="text-white/60 text-sm">{error}</p>
            <button
              onClick={() => window.location.reload()}
              className="mt-4 px-4 py-2 rounded-full text-sm bg-charcoal-light border border-white/10 text-white/80 hover:text-white transition-colors"
              type="button"
            >
              Retry
            </button>
          </div>
        ) : (
          <motion.div
            className="space-y-7 mt-10 mb-10"
            initial="hidden"
            whileInView="visible"
            viewport={{ once: true, margin: '-40px' }}
            variants={STAGGER_CONTAINER}
          >
            {tiers.map((tier, idx) => {
              const isOdd = idx % 2 === 1;
              const summary = TIER_SUMMARY[tier.key] || TIER_SUMMARY.observer;
              const colors = TIER_COLORS[tier.key] || TIER_COLORS.observer;

              return (
                <motion.div
                  key={tier.key}
                  variants={CARD_ITEM}
                  className={`relative grid gap-5 lg:grid-cols-12 items-stretch ${
                    isOdd ? 'lg:translate-y-5' : ''
                  }`}
                >
                  <section
                    className={`relative rounded-2xl border border-white/10 bg-charcoal-light/55 p-6 lg:p-7 ${
                      isOdd ? 'lg:order-2 lg:col-span-7' : 'lg:col-span-7'
                    }`}
                  >
                    <div
                      className={`absolute left-0 top-0 bottom-0 w-[4px] rounded-l-2xl bg-gradient-to-b ${colors.gradient}`}
                    />
                    <p className="text-[11px] uppercase tracking-[0.14em] font-bold text-white/55 mb-3">
                      {summary.label}
                    </p>
                    <h3 className="text-2xl md:text-3xl font-bold text-white leading-tight mb-3">
                      {tier.name}: {TIER_CORE_QUESTION[tier.key]}
                    </h3>
                    <p className="text-base text-white/75 leading-relaxed mb-4">
                      {summary.outcome}
                    </p>
                    <p className="text-sm text-white/65 leading-relaxed mb-5">
                      {summary.extractability}
                    </p>

                    <div className="rounded-xl border border-white/10 bg-charcoal/45 p-4 mb-4">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-white/60 mb-2">
                        Evidence produced in this tier
                      </p>
                      <ul className="space-y-2">
                        {summary.evidence.map((item) => (
                          <li key={item} className="flex items-start gap-2 text-sm text-white/78">
                            <Check className="w-4 h-4 ui-accent-text mt-0.5 flex-shrink-0" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <p className="text-sm text-white/72 font-medium">{summary.bestFor}</p>
                  </section>

                  <div className={isOdd ? 'lg:order-1 lg:col-span-5' : 'lg:col-span-5'}>
                    <PricingCard
                      tier={tier}
                      billingPeriod={billingPeriod}
                      onSelect={handleSelectTier}
                      onStartTrial={handleStartTrial}
                      currentTier={currentTier}
                      isLoading={isCheckingOutTier === tier.key}
                      isHighlighted={tier.key === 'signal'}
                      canStartTrial={canStartTrial}
                      isStartingTrial={isStartingTrial}
                    />
                  </div>
                </motion.div>
              );
            })}
          </motion.div>
        )}

        {error && tiers.length > 0 && (
          <p className="text-center ui-accent-text text-xs mb-4">{error}</p>
        )}

        <section className="mt-16 rounded-2xl border border-white/10 bg-charcoal-light/60 p-6 surface-structured-muted">
          <h2 className="text-lg font-semibold text-white">System Rules (Authoritative)</h2>
          <ul className="mt-4 space-y-2.5 text-sm text-white/65">
            <li>All pricing and limits resolve from /api/payment/pricing.</li>
            <li>Feature access is enforced server-side at request time.</li>
            <li>UI can display features, but backend determines eligibility.</li>
            <li>Exports and share links are immutable snapshot artifacts, not live documents.</li>
            <li>Score Fix operates as remediation credits independent of tier names.</li>
          </ul>
        </section>

        <section className="mt-6 rounded-2xl border border-white/10 bg-charcoal-light/60 p-6 surface-structured-muted">
          <h2 className="text-lg font-semibold text-white">Feature Access Model</h2>
          <p className="mt-2 text-sm text-white/55">
            Capability resolution is flag-based, not label-based. Requests resolve user, tier,
            feature flags, then runtime enforcement.
          </p>
          <div className="mt-3 rounded-xl border border-white/10 bg-charcoal/50 p-4">
            <pre className="text-xs text-white/75 overflow-x-auto">{`user -> tier -> feature flags -> runtime enforcement`}</pre>
          </div>
          <div className="mt-3 flex flex-wrap gap-2 text-xs text-white/70">
            {[
              'audits_per_month',
              'pdf_export',
              'share_links',
              'multi_model_validation',
              'api_access',
              'remediation_credits',
            ].map((flag) => (
              <span
                key={flag}
                className="px-2 py-1 rounded-full border border-white/12 bg-charcoal text-white/80"
              >
                {flag}
              </span>
            ))}
          </div>
        </section>

        {/* ── Quick comparison table ──────────────────────── */}
        <div className="mt-16 mb-12 rounded-2xl border border-white/10 bg-charcoal-light/60 overflow-hidden">
          <div className="p-6 border-b border-white/8">
            <h2 className="text-lg font-semibold text-white">{copy.compareTitle}</h2>
            <p className="text-xs text-white/45 mt-1">
              Key capabilities by tier - check marks show included features
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/8 text-white/50">
                  <th className="px-5 py-3 font-medium">Capability</th>
                  <th className="px-3 py-3 font-medium text-center">Observer</th>
                  <th className="px-3 py-3 font-medium text-center">Starter</th>
                  <th className="px-3 py-3 font-medium text-center">Alignment</th>
                  <th className="px-3 py-3 font-medium text-center">Signal</th>
                  <th className="px-3 py-3 font-medium text-center">Agency</th>
                  <th className="px-3 py-3 font-medium text-center">Score Fix</th>
                </tr>
              </thead>
              <tbody className="text-white/70">
                {[
                  [
                    'Ledger reconstructions / month',
                    `${PRICING.observer.limits.scans}/mo`,
                    `${PRICING.starter.limits.scans}/mo`,
                    `${PRICING.alignment.limits.scans}/mo`,
                    `${PRICING.signal.limits.scans}/mo`,
                    `${PRICING.agency.limits.scans}/mo`,
                    `${PRICING.scorefix.limits.scans}/mo`,
                  ],
                  [
                    'Score Fix repair credits (one-time)',
                    '-',
                    '-',
                    '-',
                    '-',
                    '-',
                    String(PRICING.scorefix.credits),
                  ],
                  ['Visibility score + recs', true, true, true, true, true, true],
                  ['BRAG evidence IDs', true, true, true, true, true, true],
                  ['Implementation-ready guidance', false, true, true, true, true, true],
                  [
                    'Shareable report links',
                    CLIENT_PLAN_DISPLAY.observer.hasShareableLink,
                    CLIENT_PLAN_DISPLAY.starter.hasShareableLink,
                    CLIENT_PLAN_DISPLAY.alignment.hasShareableLink,
                    CLIENT_PLAN_DISPLAY.signal.hasShareableLink,
                    CLIENT_PLAN_DISPLAY.agency.hasShareableLink,
                    CLIENT_PLAN_DISPLAY.scorefix.hasShareableLink,
                  ],
                  ['Export (PDF / JSON)', false, true, true, true, true, true],
                  ['Competitor tracking', false, false, true, true, true, true],
                  ['Brand mention tracking', false, false, true, true, true, true],
                  ['Reverse-engineer workflows', false, false, true, true, true, true],
                  ['Analytics dashboard', true, true, true, true, true, true],
                  [
                    'API + OAuth access',
                    false,
                    false,
                    CLIENT_PLAN_DISPLAY.alignment.hasApiAccess,
                    CLIENT_PLAN_DISPLAY.signal.hasApiAccess,
                    CLIENT_PLAN_DISPLAY.agency.hasApiAccess,
                    CLIENT_PLAN_DISPLAY.scorefix.hasApiAccess,
                  ],
                  ['Triple-check AI validation', false, false, false, true, true, true],
                  ['Citation testing', false, false, false, true, true, true],
                  ['MCP Server (AI agents)', false, false, true, true, true, true],
                  [
                    'Team seats',
                    '0',
                    '0',
                    String(CLIENT_PLAN_DISPLAY.alignment.maxTeamMembers),
                    String(CLIENT_PLAN_DISPLAY.signal.maxTeamMembers),
                    String(CLIENT_PLAN_DISPLAY.agency.maxTeamMembers),
                    String(CLIENT_PLAN_DISPLAY.scorefix.maxTeamMembers),
                  ],
                  [
                    'White-label reports',
                    CLIENT_PLAN_DISPLAY.observer.hasWhiteLabel,
                    CLIENT_PLAN_DISPLAY.starter.hasWhiteLabel,
                    CLIENT_PLAN_DISPLAY.alignment.hasWhiteLabel,
                    CLIENT_PLAN_DISPLAY.signal.hasWhiteLabel,
                    CLIENT_PLAN_DISPLAY.agency.hasWhiteLabel,
                    CLIENT_PLAN_DISPLAY.scorefix.hasWhiteLabel,
                  ],
                  ['Auto GitHub PRs via MCP', false, false, false, false, false, true],
                ].map(([label, ...vals], idx) => (
                  <tr
                    key={idx}
                    className="border-b border-white/5 hover:bg-white/[0.02] transition-colors"
                  >
                    <td className="px-5 py-3 text-white/80">{label}</td>
                    {vals.map((v, vi) => (
                      <td key={vi} className="px-4 py-3 text-center">
                        {v === true ? (
                          <Check className="h-3.5 w-3.5 ui-accent-text-strong mx-auto" />
                        ) : v === false ? (
                          <span className="text-white/20">-</span>
                        ) : (
                          <span className="text-white/70 font-medium">{v}</span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <section
          id="external-agent-pricing"
          className="section-anchor mb-12 rounded-2xl border border-white/10 bg-charcoal-light/60 overflow-hidden"
        >
          <div className="p-6 border-b border-white/8">
            <h2 className="text-lg font-semibold text-white">External Agent Pricing</h2>
            <p className="text-xs text-white/55 mt-1">
              Single tool = utility pricing. Full suite = SaaS pricing with monthly credit limits.
            </p>
          </div>
          <div className="grid gap-3 p-5 md:grid-cols-3">
            <div className="rounded-xl border border-white/10 bg-charcoal/50 p-4">
              <p className="text-[11px] uppercase tracking-[0.12em] text-white/55">Utility model</p>
              <p className="mt-2 text-sm text-white/80 leading-relaxed">
                Pay per tool action with deterministic per-call credit costs.
              </p>
            </div>
            <div className="rounded-xl border border-white/10 bg-charcoal/50 p-4">
              <p className="text-[11px] uppercase tracking-[0.12em] text-white/55">Suite model</p>
              <p className="mt-2 text-sm text-white/80 leading-relaxed">
                Buy monthly access bands that cap credits and available tools.
              </p>
            </div>
            <div className="rounded-xl border border-white/10 bg-charcoal/50 p-4">
              <p className="text-[11px] uppercase tracking-[0.12em] text-white/55">
                Commercial frame
              </p>
              <p className="mt-2 text-sm text-white/80 leading-relaxed">
                Structured like SaaS with usage ceilings, not pure commodity API billing.
              </p>
            </div>
          </div>
          <div className="overflow-x-auto border-t border-white/8">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/8 text-white/50">
                  <th className="px-5 py-3 font-medium">Plan</th>
                  <th className="px-5 py-3 font-medium">Monthly</th>
                  <th className="px-5 py-3 font-medium">Credits</th>
                  <th className="px-5 py-3 font-medium">Tools Access</th>
                  <th className="px-5 py-3 font-medium">Best For</th>
                  <th className="px-5 py-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="text-white/75">
                {EXTERNAL_AGENT_PRICING.map((row) => (
                  <tr key={row.plan} className="border-b border-white/5 hover:bg-white/[0.02]">
                    <td className="px-5 py-3 text-white/90 font-semibold">{row.plan}</td>
                    <td className="px-5 py-3">{row.monthly}</td>
                    <td className="px-5 py-3">{row.credits}</td>
                    <td className="px-5 py-3">{row.toolsAccess}</td>
                    <td className="px-5 py-3">{row.bestFor}</td>
                    <td className="px-5 py-3 text-right">
                      <button
                        onClick={() =>
                          handleExternalAgentCheckout(
                            row.plan.toLowerCase() as ExternalAgentPlanKey
                          )
                        }
                        disabled={isCheckingOutAgentPlan !== null}
                        className="inline-flex items-center justify-center gap-2 rounded-full border border-white/15 bg-charcoal px-3.5 py-1.5 text-[11px] font-semibold text-white/85 transition-colors hover:bg-charcoal-light hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
                        type="button"
                      >
                        {isCheckingOutAgentPlan === row.plan.toLowerCase() ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            Redirecting...
                          </>
                        ) : (
                          <>Buy {row.plan}</>
                        )}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-12 mb-12">
          {VALUE_RAIL.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="rounded-2xl border border-white/10 bg-charcoal-light/60 p-5 surface-structured-muted"
              >
                <div className="flex items-center gap-2 mb-2">
                  <Icon className="w-4 h-4 text-white/80" />
                  <p className="text-sm font-semibold text-white">{item.title}</p>
                </div>
                <p className="text-xs text-white/65 leading-relaxed">{item.detail}</p>
              </div>
            );
          })}
        </div>

        <div
          id="preview"
          className="section-anchor mt-10 mb-10 rounded-2xl border border-white/10 bg-charcoal-light p-4 sm:p-5 shadow-sm surface-structured-muted"
        >
          <h2 className="text-lg brand-title-muted mb-4">What buyers get after the score</h2>
          <div className="rounded-xl border border-white/10 bg-charcoal/50 p-3">
            <img
              src="/images/fix-pack-preview.svg"
              alt="Fix Pack preview showing implementation-ready outputs"
              className="w-full h-auto rounded-lg"
              loading="lazy"
            />
          </div>
          <p className="text-xs text-white/60 mt-3">
            The redesign pushes the product toward outcomes, not abstract scoring. This preview
            shows the handoff: evidence, priority, and implementation-ready fixes.
          </p>
        </div>

        <div
          id="audience"
          className="section-anchor mb-10 rounded-2xl border border-white/10 bg-charcoal-light p-5 shadow-sm surface-structured-muted"
        >
          <h2 className="text-lg brand-title-muted mb-4">Best fit by workflow</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {teamRoleUseCases.map((item) => (
              <div
                key={item.role}
                className="rounded-xl border border-white/10 bg-charcoal/55 p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-white/90">{item.role}</p>
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-charcoal border border-white/12 text-white/70">
                    {item.fit}
                  </span>
                </div>
                <p className="text-xs text-white/65 mt-1.5 leading-relaxed">{item.outcome}</p>
              </div>
            ))}
          </div>
        </div>

        <div id="features" className="section-anchor mt-20 text-center">
          <div className="inline-flex flex-wrap justify-center gap-4 p-4 bg-charcoal-light border border-white/10 rounded-2xl shadow-sm surface-structured-muted">
            {surfacedFeatureLinks.map((feature) => (
              <Link
                key={feature.label}
                to={feature.href}
                className="flex items-center gap-2 text-sm text-white/75 hover:text-white transition-colors"
              >
                <Check className="w-4 h-4 text-white/80" />
                <span className="underline underline-offset-2 decoration-white/25">
                  {feature.label}
                </span>
              </Link>
            ))}
          </div>
          <p className="mt-8 text-white/50 text-sm lonely-text inline-block">
            Every plan covers core visibility analysis. Higher tiers change execution depth,
            coordination, and remediation support.
          </p>
        </div>

        <div
          id="proof"
          className="section-anchor mt-8 rounded-2xl border border-white/10 bg-charcoal-light p-6 shadow-sm surface-structured-muted"
        >
          <h2 className="text-lg brand-title mb-2">How the tiers progress</h2>
          <p className="text-sm text-white/60 mb-5 leading-relaxed">
            AiVIS Cite Ledger measures whether AI systems can extract, validate, and cite your site.
            Each tier expands operational depth while keeping the same evidence model.
          </p>
          <ul className="space-y-2.5 text-sm text-white/75">
            <li>
              <span className="font-semibold text-white">Observer</span> — Am I visible?
            </li>
            <li>
              <span className="font-semibold text-white">Starter</span> — Why am I missing?
            </li>
            <li>
              <span className="font-semibold text-white">Alignment</span> — Who is replacing me?
            </li>
            <li>
              <span className="font-semibold text-white">Signal</span> — Can I control this?
            </li>
            <li>
              <span className="font-semibold text-white">Score Fix</span> — Fix it now.
            </li>
          </ul>
        </div>

        <div className="mt-8 text-center">
          <button
            onClick={() => navigate('/auth?mode=signup&redirect=/pricing')}
            className="inline-flex items-center justify-center gap-2 bg-white text-black px-8 py-3 rounded-xl text-base font-semibold hover:bg-white/90 transition"
            type="button"
          >
            Run Free Audit
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div
          id="billing-center"
          className="section-anchor mt-6 rounded-2xl border border-white/10 bg-charcoal/45 p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 surface-structured"
        >
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg border border-white/10 bg-charcoal-light">
              <WalletCards className="w-4 h-4 text-white/80" />
            </div>
            <div>
              <p className="text-sm font-semibold text-white">Ready to scale with confidence?</p>
              <p className="text-xs text-white/65 mt-1">
                Checkout creates a secure session and activates your selected plan immediately after
                payment confirmation.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              to="/app/billing?section=pricing"
              className="inline-flex items-center gap-2 text-xs px-3.5 py-2 rounded-full bg-charcoal-light border border-white/10 text-white/85 hover:text-white transition-colors"
            >
              <Receipt className="w-3.5 h-3.5" />
              Open Billing Center
            </Link>
            <button
              onClick={() => navigate('/')}
              className="text-xs px-3.5 py-2 rounded-full bg-charcoal-light border border-white/10 text-white/75 hover:text-white transition-colors"
              type="button"
            >
              ← Back
            </button>
          </div>
        </div>

        <div
          id="pricing-faq"
          className="section-anchor mt-12 rounded-2xl border border-white/10 bg-charcoal-light p-6 shadow-sm surface-structured-muted"
        >
          <h2 className="text-xl brand-title mb-5">{copy.pricingQuestions}</h2>
          <dl className="space-y-4">
            {PRICING_FAQ_ITEMS.map((item) => (
              <div
                key={item.question}
                className="rounded-xl border border-white/10 bg-charcoal/45 p-4"
              >
                <dt className="text-sm font-semibold text-white">{item.question}</dt>
                <dd className="text-sm text-white/75 mt-2 leading-relaxed">{item.answer}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="mt-6 text-center text-sm text-white/55">
          Enterprise or volume pricing?{' '}
          <a
            href="mailto:sales@aivis.biz"
            className="text-white/80 hover:text-white underline underline-offset-2 transition-colors"
          >
            sales@aivis.biz
          </a>
        </div>

        <div className="mt-10">
          <h3 className="text-lg font-semibold text-white/80 mb-4 text-center">
            Learn More About AiVIS Cite Ledger
          </h3>
          <div className="flex flex-wrap justify-center gap-3">
            <Link
              to="/methodology"
              className="rounded-lg border border-white/10 bg-white/[0.03] px-4 py-2 text-sm text-white/70 hover:text-white hover:bg-white/[0.06] transition"
            >
              Methodology
            </Link>
            <Link
              to="/compliance"
              className="rounded-lg border border-white/10 bg-white/[0.03] px-4 py-2 text-sm text-white/70 hover:text-white hover:bg-white/[0.06] transition"
            >
              Compliance
            </Link>
            <Link
              to="/guide"
              className="rounded-lg border border-white/10 bg-white/[0.03] px-4 py-2 text-sm text-white/70 hover:text-white hover:bg-white/[0.06] transition"
            >
              Implementation Guide
            </Link>
            <Link
              to="/why-ai-visibility"
              className="rounded-lg border border-white/10 bg-white/[0.03] px-4 py-2 text-sm text-white/70 hover:text-white hover:bg-white/[0.06] transition"
            >
              Why AI Visibility?
            </Link>
          </div>
        </div>

        <div className="mt-4 text-center">
          <Link
            to="/app/billing"
            className="inline-flex items-center gap-2 text-white/60 hover:text-white text-sm transition-colors px-5 py-2 rounded-full bg-charcoal-light border border-white/10 hover:bg-charcoal"
          >
            <CreditCard className="w-4 h-4" />
            Manage subscription and invoices
          </Link>
        </div>
      </div>

      {/* Tier intro + confirmation modal — intercepts direct checkout flow */}
      {pendingTierKey && (
        <TierConfirmModal
          tierKey={pendingTierKey}
          billingPeriod={billingPeriod}
          priceMonthly={
            tiers.find((t) => t.key === pendingTierKey)?.pricing.monthly?.amount ?? null
          }
          priceYearly={tiers.find((t) => t.key === pendingTierKey)?.pricing.yearly?.amount ?? null}
          isOpen={pendingTierKey !== null}
          onClose={() => setPendingTierKey(null)}
          onConfirm={() => handleConfirmCheckout(pendingTierKey)}
          canStartTrial={canStartTrial && pendingTierKey === 'alignment'}
          onStartTrial={handleModalStartTrial}
          isCheckingOut={isCheckingOutTier === pendingTierKey}
          isStartingTrial={isStartingTrial}
        />
      )}
    </div>
  );
}

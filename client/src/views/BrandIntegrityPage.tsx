import React, { useState, useCallback, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';
import { useEffectiveTheme } from '../stores/settingsStore';
import { useAnalysisStore } from '../stores/analysisStore';
import {
  ShieldCheck,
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
  Brain,
  Globe,
  Loader2,
  XCircle,
  RefreshCw,
  FileText,
  Users,
} from 'lucide-react';
import { meetsMinimumTier } from '@shared/types';
import { usePageMeta } from '../hooks/usePageMeta';
import UpgradeWall from '../components/UpgradeWall';
import PlatformProofLoopCard from '../components/PlatformProofLoopCard';
import { normalizePublicUrlInput } from '../utils/targetKey';
import apiFetch from '../utils/api';
import { API_URL } from '../config';
import type {
  BrandMentionScanResponse,
  BrandMentionTimelinePoint,
  MentionKPIData,
  CanonicalFact,
  FactCategory,
} from '../../../shared/types';
import PageQASection from '../components/PageQASection';
import { buildFaqSchema, buildWebPageSchema } from '../lib/seoSchema';

/* ── FAQ data ────────────────────────────────────────── */
const BRAND_INTEGRITY_FAQ = [
  {
    question: 'What is brand integrity monitoring?',
    answer:
      'Brand integrity monitoring tracks what AI platforms and public sources say about your brand. It detects misrepresentations, alias drift, and inaccurate information across 19 sources including Reddit, Hacker News, Google News, and GitHub.',
  },
  {
    question: 'How does brand mention scanning work?',
    answer:
      'The monitor scans 19 free public sources for mentions of your brand name and URL. Each mention is categorised by sentiment, source, and accuracy so you can detect and respond to misrepresentations before they spread.',
  },
  {
    question: 'Why does brand consistency matter for AI visibility?',
    answer:
      'AI language models learn from public text. If your brand is cited inconsistently — with variant names, wrong descriptions, or conflicting facts — models build a fragmented or inaccurate entity profile. Consistent, accurate public mentions are prerequisite for reliable AI citations.',
  },
  {
    question: 'Which sources are scanned for brand mentions?',
    answer:
      'The monitor checks Reddit, Hacker News, Mastodon, DuckDuckGo/Bing dorks, Google News, GitHub, Quora, Product Hunt, Stack Overflow, Wikipedia, Dev.to, Medium, YouTube, Lobsters, Bluesky, Twitter/X, Lemmy, GitHub Discussions, and more — all without requiring API keys.',
  },
  {
    question: 'Who needs this feature?',
    answer:
      'Any brand seeking to control how AI systems represent them. This is especially critical for companies in technical markets where product descriptions, feature sets, or pricing are frequently discussed in forums and aggregators that feed AI training and retrieval pipelines.',
  },
];

/* ── Static data ────────────────────────────────────── */
const MENTION_SOURCES = [
  { name: 'Reddit', desc: 'Community discussion threads' },
  { name: 'Hacker News', desc: 'Tech community mentions' },
  { name: 'Mastodon', desc: 'Federated social discussion' },
  { name: 'DuckDuckGo', desc: 'Web search dork results' },
  { name: 'Bing', desc: 'Web search dork results' },
  { name: 'Google News', desc: 'News source mentions' },
  { name: 'GitHub', desc: 'Open-source references' },
  { name: 'Quora', desc: 'Q&A platform mentions' },
  { name: 'Product Hunt', desc: 'Product launch mentions' },
  { name: 'Stack Overflow', desc: 'Developer Q&A mentions' },
  { name: 'Wikipedia', desc: 'Encyclopedia references' },
  { name: 'Dev.to', desc: 'Developer blog mentions' },
  { name: 'Medium', desc: 'Publishing platform articles' },
  { name: 'YouTube', desc: 'Video content mentions' },
  { name: 'Lobsters', desc: 'Tech link aggregator' },
  { name: 'Bluesky', desc: 'Decentralised social posts' },
  { name: 'Twitter / X', desc: 'Social media mentions' },
  { name: 'Lemmy', desc: 'Federated community discussions' },
  { name: 'GitHub Discussions', desc: 'Product and repo discussion threads' },
];

const INTEGRITY_SIGNALS = [
  {
    icon: CheckCircle2,
    label: 'Accurate mention',
    color: 'ui-accent-text-strong',
    detail: 'Brand described correctly with factual claims.',
  },
  {
    icon: AlertTriangle,
    label: 'Misrepresentation risk',
    color: 'ui-accent-text-strong',
    detail: 'Brand mentioned with potentially inaccurate context or outdated information.',
  },
  {
    icon: XCircle,
    label: 'Absence',
    color: 'text-red-400',
    detail: 'Brand not found where it should appear based on query relevance.',
  },
  {
    icon: Users,
    label: 'Competitor substitution',
    color: 'text-violet-400',
    detail: 'A competitor appears in the answer space that should reference your brand.',
  },
];

const VALUE_CARDS = [
  {
    icon: ShieldCheck,
    title: 'Monitor brand accuracy across AI',
    detail:
      'Track what AI platforms and public sources actually say about your business - and whether it is factually correct.',
  },
  {
    icon: Eye,
    title: 'Detect misrepresentations early',
    detail:
      'Catch inaccurate claims, outdated information, or incorrect associations before they propagate through AI training data.',
  },
  {
    icon: Search,
    title: 'Scan 19 public sources',
    detail:
      'Brand mentions are tracked across Reddit, Hacker News, Mastodon, DuckDuckGo, Bing, Google News, GitHub, Quora, Product Hunt, Stack Overflow, Wikipedia, Dev.to, Medium, YouTube, Lobsters, Bluesky, Twitter/X, Lemmy, and GitHub Discussions - no API keys needed.',
  },
  {
    icon: TrendingUp,
    title: 'Track integrity over time',
    detail:
      'See how brand accuracy and mention sentiment change as you publish corrections, update schema, and improve content.',
  },
];

const WORKFLOW_STEPS = [
  {
    step: 1,
    label: 'Enter your brand URL',
    detail:
      'Paste your business URL - brand name, domain, and entity signals are extracted automatically.',
  },
  {
    step: 2,
    label: 'Multi-source scan',
    detail:
      '19 public sources are queried simultaneously for recent brand mentions and references.',
  },
  {
    step: 3,
    label: 'Integrity analysis',
    detail:
      'Each mention is classified: accurate, potentially inaccurate, absent, or displaced by a competitor.',
  },
  {
    step: 4,
    label: 'Timeline tracking',
    detail:
      'View mention history, detect emerging issues, and verify that corrections are propagating.',
  },
];

const TIER_PATH = [
  {
    tier: 'Alignment',
    title: 'Brand Integrity monitoring',
    detail:
      'Run brand mention scans across 19 public sources. See mention history, source breakdown, and integrity timeline.',
  },
  {
    tier: 'Signal',
    title: 'Deep integrity analytics',
    detail:
      'Cross-reference brand mentions with AI citation data. Detect consistency gaps between what AI says and what public sources confirm.',
  },
  {
    tier: 'Score Fix',
    title: 'Automated integrity remediation',
    detail:
      'Generate schema corrections, entity disambiguation patches, and factual claim updates - pushed as evidence-linked PRs.',
  },
];

const FACT_CATEGORY_OPTIONS: Array<{ value: FactCategory; label: string }> = [
  { value: 'founding_date', label: 'Founding date' },
  { value: 'founder_name', label: 'Founder name' },
  { value: 'product_description', label: 'Product description' },
  { value: 'pricing', label: 'Pricing' },
  { value: 'feature_capability', label: 'Feature capability' },
  { value: 'company_identity', label: 'Company identity' },
  { value: 'methodology', label: 'Methodology' },
];

type BrandIntegrityConfigResponse = {
  monitoringEnabled: boolean;
  checkIntervalMinutes: number;
  nextCheckAt: string | null;
  alertChannels: string[];
  canonicalFacts: CanonicalFact[];
};

type EditableCanonicalFact = {
  id: string;
  claim: string;
  category: FactCategory;
  sourceUrl: string;
};

function makeEditableFact(fact?: Partial<CanonicalFact>): EditableCanonicalFact {
  return {
    id: globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`,
    claim: String(fact?.claim || ''),
    category: (fact?.category as FactCategory) || 'company_identity',
    sourceUrl: String(fact?.sourceUrl || ''),
  };
}

function toEditableFacts(facts: CanonicalFact[]): EditableCanonicalFact[] {
  return facts.length > 0 ? facts.map((fact) => makeEditableFact(fact)) : [makeEditableFact()];
}

function serializeFacts(facts: EditableCanonicalFact[]): CanonicalFact[] {
  return facts
    .map((fact) => ({
      claim: fact.claim.trim(),
      category: fact.category,
      sourceUrl: fact.sourceUrl.trim(),
      verifiedAt: new Date().toISOString(),
      bragId: '',
    }))
    .filter((fact) => fact.claim && fact.sourceUrl);
}

export default function BrandIntegrityPage() {
  const navigate = useNavigate();
  const { token, isAuthenticated, isHydrated, user } = useAuthStore();
  const effectiveTheme = useEffectiveTheme();
  const isLightTheme = effectiveTheme === 'light';
  const latestResult = useAnalysisStore((s) => s.result);

  usePageMeta({
    title: 'Brand Integrity Monitor - User Evidence Workspace',
    description:
      'Monitor what AI platforms and public sources say about your brand, verify citation-critical facts, and run corrective actions from one workspace.',
    path: '/brand-integrity',
    structuredData: [
      buildWebPageSchema({
        path: '/brand-integrity',
        name: 'Brand Integrity Monitor | Workspace',
        description:
          'Brand integrity workspace for monitoring mention accuracy across 19 public sources, verifying canonical facts, and executing corrective actions.',
      }),
      buildFaqSchema(BRAND_INTEGRITY_FAQ, { path: '/brand-integrity' }),
    ],
  });

  React.useEffect(() => {
    if (!isHydrated) return;
    if (!isAuthenticated) navigate('/auth?mode=signin');
  }, [isAuthenticated, isHydrated, navigate]);

  const userTier = (user?.tier as any) || 'observer';
  const hasAccess = meetsMinimumTier(userTier, 'alignment');

  const defaultUrl = latestResult?.url || '';
  const [urlInput, setUrlInput] = useState(defaultUrl);
  const [brandInput, setBrandInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [scanResult, setScanResult] = useState<BrandMentionScanResponse | null>(null);
  const [mentionKPI, setMentionKPI] = useState<MentionKPIData | null>(null);
  const [mentionTimeline, setMentionTimeline] = useState<BrandMentionTimelinePoint[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [configLoading, setConfigLoading] = useState(false);
  const [configSaving, setConfigSaving] = useState(false);
  const [configError, setConfigError] = useState<string | null>(null);
  const [configSavedMessage, setConfigSavedMessage] = useState<string | null>(null);
  const [monitoringEnabled, setMonitoringEnabled] = useState(false);
  const [checkIntervalMinutes, setCheckIntervalMinutes] = useState(60);
  const [nextCheckAt, setNextCheckAt] = useState<string | null>(null);
  const [alertChannels, setAlertChannels] = useState<string[]>(['email']);
  const [canonicalFacts, setCanonicalFacts] = useState<EditableCanonicalFact[]>([
    makeEditableFact(),
  ]);
  const resultsRef = useRef<HTMLDivElement>(null);

  const profileTargetUrl = React.useMemo(() => {
    const normalized = normalizePublicUrlInput(urlInput.trim());
    if (normalized) return normalized;
    return normalizePublicUrlInput(defaultUrl) || '';
  }, [defaultUrl, urlInput]);

  const profileHost = React.useMemo(() => {
    if (!profileTargetUrl) return '';
    try {
      return new URL(profileTargetUrl).hostname.replace(/^www\./i, '');
    } catch {
      return profileTargetUrl.replace(/^https?:\/\//i, '').replace(/\/.*/, '');
    }
  }, [profileTargetUrl]);

  const canonicalFactsSnapshot = React.useMemo(
    () => serializeFacts(canonicalFacts),
    [canonicalFacts]
  );

  const profileDescription = React.useMemo(() => {
    const factDescription = canonicalFactsSnapshot.find(
      (fact) => fact.category === 'product_description'
    )?.claim;
    return (
      factDescription ||
      latestResult?.domain_intelligence?.page_description ||
      'No description detected yet. Add a product_description canonical fact or run a scan.'
    );
  }, [canonicalFactsSnapshot, latestResult?.domain_intelligence?.page_description]);

  const detectedBrandLabel = React.useMemo(() => {
    return (
      brandInput.trim() ||
      scanResult?.brand ||
      latestResult?.brand_entities?.[0] ||
      profileHost ||
      'Unresolved brand'
    );
  }, [brandInput, scanResult?.brand, latestResult?.brand_entities, profileHost]);

  const codeLevelSignals = React.useMemo(
    () => [
      {
        label: 'Page title',
        value: latestResult?.domain_intelligence?.page_title || 'Unavailable',
      },
      {
        label: 'Canonical URL',
        value:
          latestResult?.domain_intelligence?.canonical_url || profileTargetUrl || 'Unavailable',
      },
      {
        label: 'Schema types',
        value: latestResult?.schema_markup?.schema_types?.slice(0, 4).join(', ') || 'None detected',
      },
      {
        label: 'Entity signals',
        value: latestResult?.brand_entities?.slice(0, 4).join(', ') || 'None detected',
      },
    ],
    [
      latestResult?.brand_entities,
      latestResult?.domain_intelligence?.canonical_url,
      latestResult?.domain_intelligence?.page_title,
      latestResult?.schema_markup?.schema_types,
      profileTargetUrl,
    ]
  );

  const loadConfig = useCallback(async () => {
    if (!isHydrated || !isAuthenticated || !token || !hasAccess) return;

    setConfigLoading(true);
    setConfigError(null);
    try {
      const res = await apiFetch(`${API_URL}/api/brand-integrity/config`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        if (res.status === 401) {
          setConfigError('Sign in again to load Brand Integrity monitoring settings.');
          return;
        }
        const errData = await res.json().catch(() => null);
        throw new Error(errData?.error || 'Failed to load Brand Integrity config');
      }

      const data = (await res.json()) as { config?: BrandIntegrityConfigResponse };
      const config = data.config;
      if (!config) return;

      setMonitoringEnabled(Boolean(config.monitoringEnabled));
      setCheckIntervalMinutes(Number(config.checkIntervalMinutes || 60));
      setNextCheckAt(config.nextCheckAt || null);
      setAlertChannels(
        Array.isArray(config.alertChannels) && config.alertChannels.length > 0
          ? config.alertChannels
          : ['email']
      );
      setCanonicalFacts(
        toEditableFacts(Array.isArray(config.canonicalFacts) ? config.canonicalFacts : [])
      );

      const firstFactUrl = config.canonicalFacts?.find((fact) => fact.sourceUrl)?.sourceUrl || '';
      const firstFactBrand =
        config.canonicalFacts
          ?.find((fact) => fact.claim)
          ?.claim?.split(
            /\s+(?:is|was|offers|provides|helps|builds|delivers|enables|allows)\s+/i
          )[0] || '';
      setUrlInput((current) => current || firstFactUrl);
      setBrandInput((current) => current || firstFactBrand);
    } catch (err: any) {
      setConfigError(err.message || 'Failed to load Brand Integrity config');
    } finally {
      setConfigLoading(false);
    }
  }, [isHydrated, isAuthenticated, token, hasAccess]);

  React.useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const handleSaveConfig = useCallback(async () => {
    if (!isAuthenticated || !token) {
      setConfigError('Sign in again to save Brand Integrity settings.');
      return;
    }

    const factsPayload = serializeFacts(canonicalFacts);
    if (factsPayload.length === 0) {
      setConfigError('Add at least one canonical fact with a source URL before saving.');
      return;
    }

    setConfigSaving(true);
    setConfigError(null);
    setConfigSavedMessage(null);
    try {
      const res = await apiFetch(`${API_URL}/api/brand-integrity/config`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          monitoringEnabled,
          checkIntervalMinutes,
          alertChannels,
          canonicalFacts: factsPayload,
        }),
      });

      if (!res.ok) {
        if (res.status === 401) {
          setConfigError('Session expired. Sign in again to save settings.');
          return;
        }
        const errData = await res.json().catch(() => null);
        throw new Error(errData?.error || 'Failed to save Brand Integrity config');
      }

      const data = (await res.json()) as { config?: BrandIntegrityConfigResponse };
      const config = data.config;
      if (config) {
        setMonitoringEnabled(Boolean(config.monitoringEnabled));
        setCheckIntervalMinutes(Number(config.checkIntervalMinutes || 60));
        setNextCheckAt(config.nextCheckAt || null);
        setAlertChannels(
          Array.isArray(config.alertChannels) && config.alertChannels.length > 0
            ? config.alertChannels
            : ['email']
        );
        setCanonicalFacts(
          toEditableFacts(Array.isArray(config.canonicalFacts) ? config.canonicalFacts : [])
        );
      }
      setConfigSavedMessage('Brand Integrity settings saved.');
    } catch (err: any) {
      setConfigError(err.message || 'Failed to save Brand Integrity config');
    } finally {
      setConfigSaving(false);
    }
  }, [
    isAuthenticated,
    token,
    monitoringEnabled,
    checkIntervalMinutes,
    alertChannels,
    canonicalFacts,
  ]);

  const updateFact = useCallback(
    (id: string, field: keyof EditableCanonicalFact, value: string) => {
      setCanonicalFacts((current) =>
        current.map((fact) => (fact.id === id ? { ...fact, [field]: value } : fact))
      );
    },
    []
  );

  const addFact = useCallback(() => {
    setCanonicalFacts((current) => [...current, makeEditableFact()]);
  }, []);

  const removeFact = useCallback((id: string) => {
    setCanonicalFacts((current) => {
      const next = current.filter((fact) => fact.id !== id);
      return next.length > 0 ? next : [makeEditableFact()];
    });
  }, []);

  const handleScan = useCallback(
    async (e?: React.FormEvent) => {
      e?.preventDefault();
      const brand = brandInput.trim();
      if (!brand || brand.length < 2) {
        setError('Brand name is required (at least 2 characters)');
        return;
      }
      const normalized = normalizePublicUrlInput(urlInput.trim());
      if (!isAuthenticated || !token) {
        setError('Sign in again to run a brand integrity scan.');
        return;
      }
      // Extract domain from URL input (optional but helpful)
      let domain = '';
      if (normalized) {
        try {
          domain = new URL(normalized.startsWith('http') ? normalized : `https://${normalized}`)
            .hostname;
        } catch {
          domain = normalized;
        }
      }
      setLoading(true);
      setError(null);
      setMentionKPI(null);
      setMentionTimeline(null);
      try {
        const res = await apiFetch(`${API_URL}/api/mentions/scan`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ brand, domain }),
        });
        if (!res.ok) {
          if (res.status === 401) {
            throw new Error('Session expired. Sign in again to run scans.');
          }
          const errData = await res.json().catch(() => null);
          throw new Error(errData?.error || 'Brand mention scan failed');
        }
        const data: BrandMentionScanResponse = await res.json();
        setScanResult(data);
        setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: 'smooth' }), 100);

        // Load KPI + timeline in parallel (non-fatal — scan result already shown)
        const encodedBrand = encodeURIComponent(brand);
        const [tlRes, kpiRes] = await Promise.all([
          apiFetch(`${API_URL}/api/mentions/timeline?brand=${encodedBrand}&days=30`),
          apiFetch(`${API_URL}/api/mentions/kpi?brand=${encodedBrand}`),
        ]);
        if (tlRes.ok) {
          const tlData = await tlRes.json();
          setMentionTimeline(tlData.timeline || []);
        }
        if (kpiRes.ok) {
          const kpiData = await kpiRes.json();
          if (kpiData.kpi) setMentionKPI(kpiData.kpi);
        }
      } catch (err: any) {
        setError(err.message || 'Something went wrong');
      } finally {
        setLoading(false);
      }
    },
    [brandInput, urlInput, isAuthenticated, token]
  );

  if (!isHydrated) {
    return (
      <div
        className={`brand-integrity-page space-y-4 ${isLightTheme ? 'brand-integrity-page--light' : ''}`}
      >
        <div className="rounded-2xl border border-slate-700 bg-slate-900/70 p-6">
          <p className="text-sm text-white/70">Loading Brand Integrity workspace…</p>
        </div>
      </div>
    );
  }

  /* ── Upgrade wall for observer tier ── */
  if (!hasAccess) {
    return (
      <div className={`brand-integrity-page ${isLightTheme ? 'brand-integrity-page--light' : ''}`}>
        <div className="py-16">
          <h1 className="text-2xl font-semibold text-white mb-4">Brand Integrity Monitor</h1>
          <p className="text-white/60 text-lg mb-8 max-w-2xl">
            Monitor what AI platforms and public sources say about your business. Detect
            misrepresentations, track accuracy, and protect your brand narrative across 19 free
            sources.
          </p>
          <UpgradeWall
            feature="Brand Integrity Monitor"
            description="Monitor brand accuracy across public sources."
            requiredTier="alignment"
          />

          {/* Sources grid */}
          <div className="mt-12">
            <h2 className="text-lg font-bold text-white mb-4">19 sources monitored</h2>
            <div className="grid grid-cols-3 gap-3">
              {MENTION_SOURCES.map((source) => (
                <div
                  key={source.name}
                  className="rounded-xl border border-slate-700 bg-slate-900 p-3 text-center"
                >
                  <p className="text-white text-sm font-semibold">{source.name}</p>
                  <p className="text-white/40 text-[10px] mt-0.5">{source.desc}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Integrity signal types */}
          <div className="mt-10">
            <h2 className="text-lg font-bold text-white mb-4">Integrity signals</h2>
            <div className="grid sm:grid-cols-2 gap-4">
              {INTEGRITY_SIGNALS.map((signal) => (
                <div
                  key={signal.label}
                  className="flex gap-3 rounded-xl border border-slate-700 bg-slate-900 p-4"
                >
                  <signal.icon className={`w-5 h-5 ${signal.color} flex-shrink-0 mt-0.5`} />
                  <div>
                    <p className="text-white font-semibold text-sm">{signal.label}</p>
                    <p className="text-white/45 text-xs leading-relaxed">{signal.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Value cards */}
          <div className="mt-10 grid sm:grid-cols-2 gap-6">
            {VALUE_CARDS.map((card) => (
              <div key={card.title} className="rounded-xl border border-slate-700 bg-slate-900 p-6">
                <card.icon className="w-8 h-8 ui-accent-text-strong mb-3" />
                <h3 className="text-white font-semibold mb-2">{card.title}</h3>
                <p className="text-white/50 text-sm leading-relaxed">{card.detail}</p>
              </div>
            ))}
          </div>

          {/* Tier progression */}
          <div className="mt-12">
            <h2 className="text-xl font-bold text-white mb-6">Tier progression</h2>
            <div className="space-y-4">
              {TIER_PATH.map((t, i) => (
                <div key={t.tier} className="flex gap-4 items-start">
                  <div className="flex-shrink-0 w-8 h-8 rounded-full ui-accent-bg-strong border ui-accent-border-soft flex items-center justify-center ui-accent-text text-sm font-bold">
                    {i + 1}
                  </div>
                  <div>
                    <p className="text-white font-semibold">
                      {t.tier} - {t.title}
                    </p>
                    <p className="text-white/50 text-sm">{t.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* ── Main page for Alignment+ ── */
  return (
    <div
      className={`brand-integrity-page space-y-6 ${isLightTheme ? 'brand-integrity-page--light' : ''}`}
    >
      <div>
        {/* Header */}
        <div className="flex items-center gap-3 mb-2">
          <h1 className="text-xl font-semibold text-white">Brand Integrity Monitor</h1>
          <span className="ml-auto px-2 py-0.5 rounded-full ui-accent-bg-strong border ui-accent-border-soft ui-accent-text text-[10px] font-bold uppercase tracking-widest">
            Alignment+
          </span>
        </div>
        <p className="text-white/50 text-sm mb-8 max-w-2xl">
          Workspace members use this page to verify brand claims, detect misrepresentation risk, and
          run corrective actions tied to citation evidence.
        </p>

        <section className="rounded-2xl border border-slate-700 bg-slate-900/90 p-5 mb-8">
          <p className="text-[10px] uppercase tracking-[0.22em] text-white/45">Start here</p>
          <div className="mt-2 space-y-1.5 text-xs text-white/75">
            <p>1. Define the canonical brand identity and source URLs for this workspace.</p>
            <p>
              2. Save monitoring settings so every scheduled check validates against that source of
              truth.
            </p>
            <p>3. Review evidence and execute corrections for inaccurate or risky mentions.</p>
          </div>
          <p className="mt-3 text-[11px] text-white/50">
            Data shown here is workspace-scoped, so each account only sees its own monitored facts.
          </p>
        </section>

        <section className="rounded-2xl border border-slate-700 bg-slate-900/90 p-5 mb-8 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[10px] uppercase tracking-wider text-emerald-300">
              Brand monitoring profile
            </span>
            {scanResult ? (
              <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 text-[10px] uppercase tracking-wider text-cyan-200">
                Latest scan result available
              </span>
            ) : (
              <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[10px] uppercase tracking-wider text-amber-200">
                Monitoring config only
              </span>
            )}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-700 bg-slate-950 p-4">
              <p className="text-[10px] uppercase tracking-wider text-white/45 mb-2">
                Workspace brand profile
              </p>
              <p className="text-white text-base font-semibold">{detectedBrandLabel}</p>
              <p className="text-xs text-white/55 mt-2 leading-relaxed">{profileDescription}</p>
              <p className="text-[11px] text-white/45 mt-3">
                Target URL: <span className="text-white/75">{profileTargetUrl || 'Not set'}</span>
              </p>
            </div>

            <div className="rounded-xl border border-slate-700 bg-slate-950 p-4">
              <p className="text-[10px] uppercase tracking-wider text-white/45 mb-2">
                Code-level signals currently detected
              </p>
              <div className="space-y-2">
                {codeLevelSignals.map((signal) => (
                  <div
                    key={signal.label}
                    className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2"
                  >
                    <p className="text-[10px] uppercase tracking-wider text-white/40">
                      {signal.label}
                    </p>
                    <p className="text-xs text-white/75 mt-1 break-words">{signal.value}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <p className="text-xs text-white/45">
            This panel blends saved facts with latest analysis evidence so each workspace member can
            validate their own brand profile against real source traces.
          </p>
        </section>

        <div className="rounded-2xl border border-slate-700 bg-slate-900/90 p-5 mb-8 space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-[10px] uppercase tracking-widest text-white/40 mb-2">
                Monitoring Configuration
              </p>
              <h2 className="text-white font-semibold">Configure Brand Integrity monitoring</h2>
              <p className="text-white/45 text-sm mt-1 max-w-2xl">
                Save monitoring cadence and canonical facts to define what accuracy means for this
                brand. These facts power misrepresentation detection and corrective evidence checks.
              </p>
              <p className="text-[11px] text-white/45 mt-2">
                Scope: <span className="text-white/75">Continuous monitoring configuration</span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadConfig()}
              disabled={configLoading}
              className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-700 bg-slate-950 text-white/70 text-sm hover:text-white disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${configLoading ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>

          {configError && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
              {configError}
            </div>
          )}

          {configSavedMessage && !configError && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300">
              {configSavedMessage}
            </div>
          )}

          <div className="grid lg:grid-cols-[1.2fr,0.8fr] gap-5">
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-700 bg-slate-950 p-4 space-y-4">
                <label className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-white text-sm font-medium">Enable continuous monitoring</p>
                    <p className="text-white/45 text-xs mt-1">
                      When enabled, scheduled checks continuously validate mention accuracy for this
                      workspace profile.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={monitoringEnabled}
                    onClick={() => setMonitoringEnabled((current) => !current)}
                    className={`relative inline-flex h-7 w-12 items-center rounded-full transition ${monitoringEnabled ? 'bg-emerald-500/80' : 'bg-slate-700'}`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white transition ${monitoringEnabled ? 'translate-x-6' : 'translate-x-1'}`}
                    />
                  </button>
                </label>

                <div className="grid sm:grid-cols-2 gap-4">
                  <label className="space-y-2 text-sm text-white/70">
                    <span>Check interval</span>
                    <select
                      value={checkIntervalMinutes}
                      onChange={(e) => setCheckIntervalMinutes(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-white focus:outline-none focus:border-orange-400"
                    >
                      <option value={15}>Every 15 minutes</option>
                      <option value={30}>Every 30 minutes</option>
                      <option value={60}>Every hour</option>
                      <option value={180}>Every 3 hours</option>
                      <option value={360}>Every 6 hours</option>
                      <option value={720}>Every 12 hours</option>
                      <option value={1440}>Every 24 hours</option>
                    </select>
                  </label>

                  <div className="space-y-2 text-sm text-white/70">
                    <span>Next scheduled check</span>
                    <div className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-white/70 min-h-[46px] flex items-center">
                      {nextCheckAt ? new Date(nextCheckAt).toLocaleString() : 'Not scheduled yet'}
                    </div>
                  </div>
                </div>

                <div className="space-y-2 text-sm text-white/70">
                  <span>Alert channels</span>
                  <div className="flex flex-wrap gap-3">
                    {[
                      { value: 'email', label: 'Email' },
                      { value: 'webhook', label: 'Webhook' },
                    ].map((channel) => {
                      const checked = alertChannels.includes(channel.value);
                      return (
                        <label
                          key={channel.value}
                          className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white/75"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setAlertChannels((current) =>
                                checked
                                  ? current.filter((item) => item !== channel.value)
                                  : [...current, channel.value]
                              )
                            }
                            className="rounded border-slate-600 bg-slate-950"
                          />
                          {channel.label}
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-700 bg-slate-950 p-4 space-y-3">
              <p className="text-sm font-medium text-white">Monitoring status</p>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-xl border border-slate-700 bg-slate-900 p-3">
                  <p className="text-white/40 text-[10px] uppercase tracking-wider mb-1">Mode</p>
                  <p
                    className={`font-semibold ${monitoringEnabled ? 'text-emerald-300' : 'text-white/75'}`}
                  >
                    {monitoringEnabled ? 'Monitoring enabled' : 'Monitoring paused'}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-700 bg-slate-900 p-3">
                  <p className="text-white/40 text-[10px] uppercase tracking-wider mb-1">
                    Canonical facts
                  </p>
                  <p className="font-semibold text-white">
                    {serializeFacts(canonicalFacts).length}
                  </p>
                </div>
              </div>
              <p className="text-white/45 text-xs leading-relaxed">
                Monitoring quality depends on explicit, current facts tied to canonical source URLs.
                Keep these updated so alerts and remediation stay evidence-backed.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-white font-semibold">Canonical facts</h3>
                <p className="text-white/45 text-xs mt-1">
                  Add the facts that must remain stable across AI answers. Each fact needs a claim,
                  category, and canonical URL.
                </p>
              </div>
              <button
                type="button"
                onClick={addFact}
                className="px-3 py-2 rounded-xl border border-slate-700 bg-slate-950 text-white/75 text-sm hover:text-white"
              >
                Add fact
              </button>
            </div>

            <div className="space-y-3">
              {canonicalFacts.map((fact, index) => (
                <div
                  key={fact.id}
                  className="rounded-xl border border-slate-700 bg-slate-950 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-white/70 text-xs uppercase tracking-widest">
                      Fact {index + 1}
                    </p>
                    <button
                      type="button"
                      onClick={() => removeFact(fact.id)}
                      className="text-xs text-white/45 hover:text-white"
                    >
                      Remove
                    </button>
                  </div>
                  <input
                    type="text"
                    value={fact.claim}
                    onChange={(e) => updateFact(fact.id, 'claim', e.target.value)}
                    placeholder="Claim to defend, e.g. Acme is an enterprise AI observability platform"
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-white placeholder-white/25 focus:outline-none focus:border-orange-400"
                  />
                  <div className="grid sm:grid-cols-2 gap-3">
                    <select
                      value={fact.category}
                      onChange={(e) => updateFact(fact.id, 'category', e.target.value)}
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-white focus:outline-none focus:border-orange-400"
                    >
                      {FACT_CATEGORY_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="url"
                      value={fact.sourceUrl}
                      onChange={(e) => updateFact(fact.id, 'sourceUrl', e.target.value)}
                      placeholder="Canonical source URL"
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-white placeholder-white/25 focus:outline-none focus:border-orange-400"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void handleSaveConfig()}
              disabled={configSaving || configLoading}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-[color:var(--accent-primary)] to-cyan-600 text-white font-semibold hover:from-[color:var(--accent-primary-hover)] hover:to-cyan-500 disabled:opacity-50"
            >
              {configSaving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ShieldCheck className="w-4 h-4" />
              )}
              Save monitoring config
            </button>
            <p className="text-white/45 text-xs">
              Saving here updates the persisted monitoring profile used for future checks and
              alerts.
            </p>
          </div>
        </div>

        {/* Source badges */}
        <div className="flex flex-wrap gap-2 mb-8">
          {MENTION_SOURCES.map((source) => (
            <span
              key={source.name}
              className="px-2.5 py-1 rounded-full border border-slate-700 bg-slate-900 text-white/60 text-xs font-medium"
            >
              {source.name}
            </span>
          ))}
        </div>

        {/* Scan form */}
        <form onSubmit={handleScan} className="mb-10 space-y-3">
          <div className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-[11px] text-white/55">
            Scope: <span className="text-white/75">On-demand scan result</span> for this brand. This
            does not overwrite monitoring config unless you save changes above.
          </div>
          <div className="flex gap-3">
            <div className="flex-1 relative">
              <Brain className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/30" />
              <input
                type="text"
                value={brandInput}
                onChange={(e) => setBrandInput(e.target.value)}
                enterKeyHint="go"
                placeholder="Brand name (e.g. Stripe, Notion, HubSpot)..."
                className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-700 bg-slate-950 text-white placeholder-white/30 focus:outline-none focus:border-orange-400 focus:ring-1 focus:ring-orange-400/25 transition"
              />
            </div>
          </div>
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="flex-1 relative">
              <ShieldCheck className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/30" />
              <input
                type="text"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                enterKeyHint="go"
                placeholder="Domain (optional, e.g. stripe.com)..."
                className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-700 bg-slate-950 text-white placeholder-white/30 focus:outline-none focus:border-orange-400 focus:ring-1 focus:ring-orange-400/25 transition"
              />
            </div>
            <button
              type="submit"
              disabled={loading || !brandInput.trim()}
              className="w-full sm:w-auto px-6 py-3 rounded-xl bg-gradient-to-r from-[color:var(--accent-primary)] to-cyan-600 text-white font-semibold hover:from-[color:var(--accent-primary-hover)] hover:to-cyan-500 disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center justify-center gap-2"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ShieldCheck className="w-4 h-4" />
              )}
              Scan Brand
            </button>
          </div>
        </form>

        {/* Error state */}
        {error && (
          <div className="mb-6 p-4 rounded-xl border border-red-500/30 bg-red-500/10 text-red-300 text-sm flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 flex-shrink-0" />
            {error}
          </div>
        )}

        {/* Results */}
        {scanResult && (
          <div ref={resultsRef} className="mb-10">
            {/* Summary stats */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
              <div className="rounded-xl border border-slate-700 bg-slate-900 p-4">
                <p className="text-white/40 text-xs font-medium uppercase tracking-wider mb-1">
                  Total Mentions
                </p>
                <p className="text-white text-2xl font-bold">{scanResult.mentions?.length ?? 0}</p>
              </div>
              <div className="rounded-xl border border-slate-700 bg-slate-900 p-4">
                <p className="text-white/40 text-xs font-medium uppercase tracking-wider mb-1">
                  Sources Found
                </p>
                <p className="text-white text-2xl font-bold">
                  {scanResult.sources_checked?.length ?? 0}
                </p>
              </div>
              <div className="rounded-xl border border-slate-700 bg-slate-900 p-4">
                <p className="text-white/40 text-xs font-medium uppercase tracking-wider mb-1">
                  Brand Name
                </p>
                <p className="ui-accent-text text-lg font-bold truncate">
                  {scanResult.brand || '-'}
                </p>
              </div>
              <div className="rounded-xl border border-slate-700 bg-slate-900 p-4">
                <p className="text-white/40 text-xs font-medium uppercase tracking-wider mb-1">
                  Scan Status
                </p>
                <p className="ui-accent-text-strong text-sm font-semibold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" /> Complete
                </p>
              </div>
            </div>

            {/* KPI Dashboard */}
            {mentionKPI && (
              <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 mb-6 space-y-4">
                <p className="text-[10px] uppercase tracking-widest text-white/40">KPI Dashboard</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="rounded-xl border border-slate-700 bg-slate-950 p-3 text-center">
                    <p className="text-2xl font-bold text-white">{mentionKPI.volume}</p>
                    <p className="text-[10px] text-white/50 uppercase tracking-wider mt-0.5">
                      Total Mentions
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-700 bg-slate-950 p-3 text-center">
                    <p
                      className={`text-2xl font-bold ${mentionKPI.net_sentiment_score >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}
                    >
                      {mentionKPI.net_sentiment_score >= 0 ? '+' : ''}
                      {mentionKPI.net_sentiment_score.toFixed(1)}%
                    </p>
                    <p className="text-[10px] text-white/50 uppercase tracking-wider mt-0.5">
                      Net Sentiment
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-700 bg-slate-950 p-3 text-center">
                    <p className="text-2xl font-bold text-white">
                      {mentionKPI.source_count}
                      <span className="text-sm text-white/40">/19</span>
                    </p>
                    <p className="text-[10px] text-white/50 uppercase tracking-wider mt-0.5">
                      Sources Active
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-700 bg-slate-950 p-3 text-center">
                    <p
                      className={`text-2xl font-bold ${mentionKPI.brand_health_score >= 65 ? 'text-emerald-400' : mentionKPI.brand_health_score >= 40 ? 'text-amber-400' : 'text-rose-400'}`}
                    >
                      {Math.round(mentionKPI.brand_health_score)}
                    </p>
                    <p className="text-[10px] text-white/50 uppercase tracking-wider mt-0.5">
                      Brand Health
                    </p>
                  </div>
                </div>

                {/* Sentiment bar */}
                {mentionKPI.volume > 0 && (
                  <div>
                    <div className="flex justify-between text-[10px] text-white/45 mb-1">
                      <span>
                        Positive {mentionKPI.positive_count} (
                        {Math.round((mentionKPI.positive_count / mentionKPI.volume) * 100)}%)
                      </span>
                      <span>Neutral {mentionKPI.neutral_count}</span>
                      <span>
                        Negative {mentionKPI.negative_count} (
                        {Math.round((mentionKPI.negative_count / mentionKPI.volume) * 100)}%)
                      </span>
                    </div>
                    <div className="flex h-2 rounded-full overflow-hidden gap-px">
                      {mentionKPI.positive_count > 0 && (
                        <div
                          className="bg-emerald-500 rounded-full"
                          style={{ flex: mentionKPI.positive_count }}
                          title={`Positive: ${mentionKPI.positive_count}`}
                        />
                      )}
                      {mentionKPI.neutral_count > 0 && (
                        <div
                          className="bg-white/30 rounded-full"
                          style={{ flex: mentionKPI.neutral_count }}
                          title={`Neutral: ${mentionKPI.neutral_count}`}
                        />
                      )}
                      {mentionKPI.negative_count > 0 && (
                        <div
                          className="bg-rose-500 rounded-full"
                          style={{ flex: mentionKPI.negative_count }}
                          title={`Negative: ${mentionKPI.negative_count}`}
                        />
                      )}
                    </div>
                  </div>
                )}

                {/* Top sources */}
                {mentionKPI.top_sources.length > 0 && (
                  <div>
                    <p className="text-[10px] uppercase tracking-wide text-white/40 mb-2">
                      Top Sources
                    </p>
                    <div className="space-y-1">
                      {mentionKPI.top_sources.map((s) => {
                        const pct =
                          mentionKPI.volume > 0
                            ? Math.round((s.count / mentionKPI.volume) * 100)
                            : 0;
                        return (
                          <div key={s.source} className="flex items-center gap-2">
                            <span className="text-[10px] text-white/60 w-28 shrink-0 capitalize">
                              {s.source.replace('_', ' ')}
                            </span>
                            <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-white/40"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="text-[10px] text-white/50 w-6 text-right">
                              {s.count}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Timeline sparkline */}
            {mentionTimeline && mentionTimeline.length > 0 && (
              <div className="rounded-xl border border-slate-700 bg-slate-900 p-3 mb-6">
                <p className="text-[10px] uppercase tracking-widest text-white/40 mb-2">
                  Mentions — Last 30 days
                </p>
                <div className="flex items-end gap-[2px] h-12">
                  {mentionTimeline.map((pt) => {
                    const maxCount = Math.max(...mentionTimeline.map((p) => p.count), 1);
                    const h = Math.max((pt.count / maxCount) * 100, 4);
                    return (
                      <div
                        key={pt.date}
                        className="flex-1 rounded-sm bg-white/20 hover:bg-white/40 transition-colors cursor-default"
                        style={{ height: `${h}%` }}
                        title={`${pt.date}: ${pt.count}`}
                      />
                    );
                  })}
                </div>
              </div>
            )}

            {/* Mentions list */}
            {scanResult.mentions && scanResult.mentions.length > 0 ? (
              <div className="space-y-3">
                <h2 className="text-lg font-bold text-white flex items-center gap-2">
                  <FileText className="w-5 h-5 ui-accent-text-strong" />
                  Brand Mentions ({scanResult.mentions.length})
                </h2>
                {scanResult.mentions.map((mention: any, i: number) => (
                  <div
                    key={i}
                    className="rounded-xl border border-slate-700 bg-slate-900 p-4 hover:border-orange-400/30 transition"
                  >
                    <div className="flex items-start gap-3">
                      <span className="flex-shrink-0 px-2 py-0.5 rounded-full ui-accent-bg-strong ui-accent-text text-[10px] font-bold uppercase">
                        {mention.source || 'unknown'}
                      </span>
                      <div className="flex-1 min-w-0">
                        <p className="text-white text-sm font-medium truncate">
                          {mention.title || mention.url || 'Untitled mention'}
                        </p>
                        {mention.snippet && (
                          <p className="text-white/45 text-xs mt-1 line-clamp-2">
                            {mention.snippet}
                          </p>
                        )}
                        {mention.url && (
                          <a
                            href={mention.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-cyan-400/70 text-xs hover:text-cyan-300 mt-1 inline-block truncate max-w-md"
                          >
                            {mention.url}
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-12 rounded-xl border border-slate-700 bg-slate-900">
                <AlertTriangle className="w-8 h-8 ui-accent-text-strong mx-auto mb-3" />
                <p className="text-white/60 text-sm">
                  No brand mentions found across scanned sources.
                </p>
                <p className="text-white/40 text-xs mt-1">
                  This may indicate your brand has low public discussion presence.
                </p>
              </div>
            )}
          </div>
        )}

        {/* Empty state */}
        {!scanResult && !loading && (
          <div className="text-center py-16">
            <ShieldCheck className="w-12 h-12 ui-accent-text-strong mx-auto mb-4" />
            <h3 className="text-white/70 text-lg font-semibold mb-2">
              Enter a URL to scan brand integrity
            </h3>
            <p className="text-white/40 text-sm max-w-md mx-auto">
              The Brand Integrity Monitor scans 17 public sources for mentions of your brand and
              analyzes accuracy, sentiment, and competitor displacement.
            </p>
          </div>
        )}

        {/* How it works */}
        <div className="mt-12">
          <h2 className="text-xl font-bold text-white mb-6 flex items-center gap-2">
            <Layers3 className="w-5 h-5 ui-accent-text-strong" />
            How Brand Integrity works
          </h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {WORKFLOW_STEPS.map((step) => (
              <div key={step.step} className="rounded-xl border border-slate-700 bg-slate-900 p-5">
                <div className="w-8 h-8 rounded-full ui-accent-bg-strong border ui-accent-border-soft flex items-center justify-center ui-accent-text text-sm font-bold mb-3">
                  {step.step}
                </div>
                <h3 className="text-white font-semibold text-sm mb-1">{step.label}</h3>
                <p className="text-white/45 text-xs leading-relaxed">{step.detail}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Proof loop + cross-links */}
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
            to="/app/answer-presence"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-cyan-400/20 bg-cyan-500/10 text-cyan-300 text-sm font-medium hover:bg-cyan-500/20 transition"
          >
            <Globe className="w-4 h-4" /> Answer Presence <ArrowRight className="w-3.5 h-3.5" />
          </Link>
          <Link
            to="/app/citations"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-violet-400/20 bg-violet-500/10 text-violet-300 text-sm font-medium hover:bg-violet-500/20 transition"
          >
            <Eye className="w-4 h-4" /> Citation Intelligence <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      <PageQASection
        items={BRAND_INTEGRITY_FAQ}
        heading="Understanding brand integrity monitoring for AI"
        className="mt-6"
      />
    </div>
  );
}

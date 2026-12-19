import React, { useState, useCallback, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore.js';
import { useEffectiveTheme } from '../stores/settingsStore.js';
import { useAnalysisStore } from '../stores/analysisStore.js';
import {
  ShieldCheck,
  Eye,
  Search,
  TrendingUp,
  ArrowRight,
  Layers3,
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
import { usePageMeta } from '../hooks/usePageMeta.js';
import UpgradeWall from '../components/UpgradeWall.js';
import { normalizePublicUrlInput } from '../utils/targetKey.js';
import apiFetch from '../utils/api.js';
import { API_URL } from '../config.js';
import type {
  BrandMentionScanResponse,
  BrandMentionTimelinePoint,
  MentionKPIData,
  CanonicalFact,
  FactCategory,
} from '@aivis/shared-types';
import PageQASection from '../components/PageQASection.js';
import { secureRandomToken } from '../lib/secureRandom.js';
import { buildFaqSchema, buildWebPageSchema } from '../lib/seoSchema.js';
import { hasPlanAccess } from '../utils/planAccess.js';

/* ── FAQ data ────────────────────────────────────────── */
const BRAND_INTEGRITY_FAQ = [
  {
    question: 'What does Brand Check do?',
    answer:
      'It searches public websites, forums, news and directories for places that mention your brand, and shows you what they say. You can also list the facts about your business that should always be right, and we will check for mentions that get them wrong.',
  },
  {
    question: 'Why does this matter for AI answers?',
    answer:
      'AI assistants learn about your business from what is written about it online. If those pages use the wrong name, an old price or a wrong description, AI answers can repeat the mistake. Finding and fixing those mentions helps AI describe you correctly.',
  },
  {
    question: 'Where do you look for mentions?',
    answer:
      'Public sources such as community forums, news sites, developer sites, Q&A sites, product directories and social posts. You do not need to connect any accounts or add API keys.',
  },
  {
    question: 'What should I put in "Facts AI should get right"?',
    answer:
      'Short, true statements about your business, each with a link to the page on your site that proves it. For example: "Acme was founded in 2019" with a link to your About page. Keep them up to date when things change.',
  },
  {
    question: 'How often are mentions checked?',
    answer:
      'You can run a search any time. If you turn on automatic checks, we also search on the schedule you choose and tell you in your notifications when something looks wrong.',
  },
];

/* ── Static data ────────────────────────────────────── */
const MENTION_SOURCES = [
  { name: 'Forums', desc: 'Public discussion threads' },
  { name: 'Developer sites', desc: 'Open-source projects and docs' },
  { name: 'Search results', desc: 'Public web pages' },
  { name: 'News', desc: 'Articles and press coverage' },
  { name: 'Reference sites', desc: 'Wikis and encyclopedias' },
  { name: 'Social posts', desc: 'Public social discussion' },
  { name: 'Product directories', desc: 'Launch sites and listings' },
  { name: 'Q&A sites', desc: 'Questions and answers' },
];

const INTEGRITY_SIGNALS = [
  {
    icon: CheckCircle2,
    label: 'Correct',
    color: 'ui-accent-text-strong',
    detail: 'The mention describes your business accurately.',
  },
  {
    icon: AlertTriangle,
    label: 'Possibly wrong or out of date',
    color: 'ui-accent-text-strong',
    detail: 'The mention may have an old price, a wrong description or other mistakes.',
  },
  {
    icon: XCircle,
    label: 'Missing',
    color: 'text-red-400',
    detail: 'You are not mentioned in a place where people would expect to find you.',
  },
  {
    icon: Users,
    label: 'A competitor shows up instead',
    color: 'text-violet-400',
    detail: 'A competitor is named in a place where your brand should be.',
  },
];

const VALUE_CARDS = [
  {
    icon: ShieldCheck,
    title: 'See what is said about you',
    detail: 'Find public pages that mention your brand, in one list.',
  },
  {
    icon: Eye,
    title: 'Catch mistakes early',
    detail: 'Spot wrong or outdated information before AI assistants pick it up and repeat it.',
  },
  {
    icon: Search,
    title: 'No setup needed',
    detail: 'Just type your brand name. No accounts to connect and no API keys.',
  },
  {
    icon: TrendingUp,
    title: 'Watch it change over time',
    detail: 'See how many mentions you get and whether they are getting more positive.',
  },
];

const WORKFLOW_STEPS = [
  {
    step: 1,
    label: 'Type your brand name',
    detail: 'Add your website too if you like. It helps us skip pages from your own site.',
  },
  {
    step: 2,
    label: 'We search public sources',
    detail: 'Forums, news, directories, Q&A and social sites are searched at the same time.',
  },
  {
    step: 3,
    label: 'Review what we found',
    detail: 'Each mention is listed with its source, a short quote and a link.',
  },
  {
    step: 4,
    label: 'Fix and re-check',
    detail: 'Correct the wrong ones at the source, then search again to confirm the fix.',
  },
];

const TIER_PATH = [
  {
    tier: 'Alignment',
    title: 'Brand Check',
    detail: 'Search for brand mentions, see where they come from and track them over time.',
  },
  {
    tier: 'Signal',
    title: 'Compare with AI answers',
    detail: 'See whether what AI assistants say about you matches what public sources say.',
  },
  {
    tier: 'Score Fix',
    title: 'Get fixes for your site',
    detail: 'Receive ready-made changes for your website that make your brand facts clearer.',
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
  brandName?: string | null;
  brandDomain?: string | null;
};

type EditableCanonicalFact = {
  id: string;
  claim: string;
  category: FactCategory;
  sourceUrl: string;
};

function makeEditableFact(fact?: Partial<CanonicalFact>): EditableCanonicalFact {
  return {
    id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${secureRandomToken(8)}`,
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
    title: 'Brand Check: What the Internet Says About Your Brand',
    description:
      'Find public pages that mention your brand, check they get your facts right, and fix mistakes before AI assistants repeat them.',
    path: '/brand-integrity',
    structuredData: [
      buildWebPageSchema({
        path: '/brand-integrity',
        name: 'Brand Check',
        description:
          'Find public pages that mention your brand and check they get your facts right.',
      }),
      buildFaqSchema(BRAND_INTEGRITY_FAQ, { path: '/brand-integrity' }),
    ],
  });

  React.useEffect(() => {
    if (!isHydrated) return;
    if (!isAuthenticated) navigate('/auth?mode=signin');
  }, [isAuthenticated, isHydrated, navigate]);

  const userTier = (user?.tier as any) || 'observer';
  const hasAccess = hasPlanAccess(userTier, 'alignment');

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
          setConfigError('Please sign in again to load your saved facts.');
          return;
        }
        const errData = await res.json().catch(() => null);
        throw new Error(errData?.error || 'We could not load your saved facts. Please try again.');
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
      setBrandInput((current) => current || config.brandName || firstFactBrand);
    } catch (err: any) {
      setConfigError(err.message || 'We could not load your saved facts. Please try again.');
    } finally {
      setConfigLoading(false);
    }
  }, [isHydrated, isAuthenticated, token, hasAccess]);

  React.useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const handleSaveConfig = useCallback(async () => {
    if (!isAuthenticated || !token) {
      setConfigError('Please sign in again to save.');
      return;
    }

    const factsPayload = serializeFacts(canonicalFacts);
    if (factsPayload.length === 0) {
      setConfigError('Add at least one fact with a link to the page that proves it, then save.');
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
          brandName: brandInput.trim(),
          brandDomain: urlInput.trim(),
        }),
      });

      if (!res.ok) {
        if (res.status === 401) {
          setConfigError('Your session ended. Please sign in again to save.');
          return;
        }
        const errData = await res.json().catch(() => null);
        throw new Error(errData?.error || 'We could not save your facts. Please try again.');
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
      setConfigSavedMessage('Saved.');
    } catch (err: any) {
      setConfigError(err.message || 'We could not save your facts. Please try again.');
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
        setError('Please type your brand name (at least 2 characters).');
        return;
      }
      const normalized = normalizePublicUrlInput(urlInput.trim());
      if (!isAuthenticated || !token) {
        setError('Please sign in again to search.');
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
            throw new Error('Your session ended. Please sign in again to search.');
          }
          const errData = await res.json().catch(() => null);
          throw new Error(errData?.error || 'The search did not finish. Please try again.');
        }
        const data: BrandMentionScanResponse = await res.json();
        setScanResult(data);
        setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: 'smooth' }), 100);

        // Load KPI + timeline in parallel (non-fatal, scan result already shown)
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
        setError(err.message || 'Something went wrong. Please try again.');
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
          <p className="text-sm text-white/70">Loading Brand Check…</p>
        </div>
      </div>
    );
  }

  /* ── Upgrade wall for free plan ── */
  if (!hasAccess) {
    return (
      <div className={`brand-integrity-page ${isLightTheme ? 'brand-integrity-page--light' : ''}`}>
        <div className="py-16">
          <h1 className="text-2xl font-semibold text-white mb-4">Brand Check</h1>
          <p className="text-white/60 text-lg mb-8 max-w-2xl">
            What is the internet saying about your brand, and is it right? Brand Check finds public
            pages that mention you so you can spot and fix mistakes before AI assistants repeat
            them.
          </p>
          <UpgradeWall
            feature="Brand Check"
            description="See what public sources say about your brand."
            requiredTier="alignment"
          />

          {/* Sources grid */}
          <div className="mt-12">
            <h2 className="text-lg font-bold text-white mb-4">Where we look</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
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
            <h2 className="text-lg font-bold text-white mb-4">What we flag</h2>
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

          {/* Plan path */}
          <div className="mt-12">
            <h2 className="text-xl font-bold text-white mb-6">What each plan adds</h2>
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

  const savedFactCount = serializeFacts(canonicalFacts).length;

  /* ── Main page for Alignment+ ── */
  return (
    <div
      className={`brand-integrity-page space-y-6 ${isLightTheme ? 'brand-integrity-page--light' : ''}`}
    >
      <div>
        {/* Header */}
        <div className="flex items-center gap-3 mb-2">
          <h1 className="text-xl font-semibold text-white">Brand Check</h1>
        </div>
        <p className="text-white/60 text-sm mb-8 max-w-2xl">
          What is the internet saying about your brand, and is it right? Search for mentions below,
          then list the facts AI assistants should always get right about you.
        </p>

        {/* Step 1: Scan form */}
        <section className="rounded-2xl border border-slate-700 bg-slate-900/90 p-5 mb-8">
          <h2 className="text-white font-semibold">1. Find mentions of your brand</h2>
          <p className="text-white/50 text-sm mt-1 mb-4">
            We search forums, news, directories, Q&amp;A and social sites for public pages that
            mention you.
          </p>
          <form onSubmit={handleScan} className="space-y-3">
            <div className="relative">
              <Brain className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/30" />
              <input
                type="text"
                value={brandInput}
                onChange={(e) => setBrandInput(e.target.value)}
                enterKeyHint="go"
                aria-label="Brand name"
                placeholder="Brand name (e.g. Stripe, Notion, HubSpot)"
                className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-700 bg-slate-950 text-white placeholder-white/30 focus:outline-none focus:border-orange-400 focus:ring-1 focus:ring-orange-400/25 transition"
              />
            </div>
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="flex-1 relative">
                <Globe className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/30" />
                <input
                  type="text"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  enterKeyHint="go"
                  aria-label="Your website (optional)"
                  placeholder="Your website, optional (e.g. stripe.com)"
                  className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-700 bg-slate-950 text-white placeholder-white/30 focus:outline-none focus:border-orange-400 focus:ring-1 focus:ring-orange-400/25 transition"
                />
              </div>
              <button
                type="submit"
                disabled={loading || !brandInput.trim()}
                className="w-full sm:w-auto px-6 py-3 rounded-xl bg-[#22ff6e] text-black font-semibold hover:bg-[#4dff8c] disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center justify-center gap-2"
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Search className="w-4 h-4" />
                )}
                Find mentions
              </button>
            </div>
          </form>
        </section>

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
            {scanResult.sources_failed && scanResult.sources_failed.length > 0 && (
              <div
                role="status"
                className="mb-6 p-4 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-200 text-sm space-y-1"
              >
                {scanResult.sources_failed.map((f) => (
                  <p key={f.source} className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 flex-shrink-0" />
                    {f.message}
                  </p>
                ))}
              </div>
            )}
            {/* Summary stats */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
              <div className="rounded-xl border border-slate-700 bg-slate-900 p-4">
                <p className="text-white/40 text-xs font-medium uppercase tracking-wider mb-1">
                  Mentions found
                </p>
                <p className="text-white text-2xl font-bold">{scanResult.mentions?.length ?? 0}</p>
              </div>
              <div className="rounded-xl border border-slate-700 bg-slate-900 p-4">
                <p className="text-white/40 text-xs font-medium uppercase tracking-wider mb-1">
                  Sources searched
                </p>
                <p className="text-white text-2xl font-bold">
                  {scanResult.sources_checked?.length ?? 0}
                </p>
              </div>
              <div className="rounded-xl border border-slate-700 bg-slate-900 p-4">
                <p className="text-white/40 text-xs font-medium uppercase tracking-wider mb-1">
                  Brand
                </p>
                <p className="ui-accent-text text-lg font-bold truncate">
                  {scanResult.brand || '-'}
                </p>
              </div>
              <div className="rounded-xl border border-slate-700 bg-slate-900 p-4">
                <p className="text-white/40 text-xs font-medium uppercase tracking-wider mb-1">
                  Search
                </p>
                <p className="ui-accent-text-strong text-sm font-semibold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" /> Done
                </p>
              </div>
            </div>

            {/* KPI Dashboard */}
            {mentionKPI && (
              <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 mb-6 space-y-4">
                <p className="text-[10px] uppercase tracking-widest text-white/40">Summary</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="rounded-xl border border-slate-700 bg-slate-950 p-3 text-center">
                    <p className="text-2xl font-bold text-white">{mentionKPI.volume}</p>
                    <p className="text-[10px] text-white/50 uppercase tracking-wider mt-0.5">
                      Mentions on record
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
                      Overall tone
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-700 bg-slate-950 p-3 text-center">
                    <p className="text-2xl font-bold text-white">
                      {mentionKPI.source_count}
                      {scanResult.sources_checked?.length ? (
                        <span className="text-sm text-white/40">
                          /{scanResult.sources_checked.length}
                        </span>
                      ) : null}
                    </p>
                    <p className="text-[10px] text-white/50 uppercase tracking-wider mt-0.5">
                      Sources with mentions
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-700 bg-slate-950 p-3 text-center">
                    <p
                      className={`text-2xl font-bold ${mentionKPI.brand_health_score >= 65 ? 'text-emerald-400' : mentionKPI.brand_health_score >= 40 ? 'text-amber-400' : 'text-rose-400'}`}
                    >
                      {Math.round(mentionKPI.brand_health_score)}
                    </p>
                    <p className="text-[10px] text-white/50 uppercase tracking-wider mt-0.5">
                      Brand health (0-100)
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
                      Where mentions come from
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
                  Mentions, last 30 days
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
                  What we found ({scanResult.mentions.length})
                </h2>
                {scanResult.mentions.map((mention: any, i: number) => (
                  <div
                    key={i}
                    className="rounded-xl border border-slate-700 bg-slate-900 p-4 hover:border-orange-400/30 transition"
                  >
                    <div className="flex items-start gap-3">
                      <span className="flex-shrink-0 px-2 py-0.5 rounded-full ui-accent-bg-strong ui-accent-text text-[10px] font-bold uppercase">
                        {mention.source ? String(mention.source).replace(/_/g, ' ') : 'Other'}
                      </span>
                      <div className="flex-1 min-w-0">
                        <p className="text-white text-sm font-medium truncate">
                          {mention.title || mention.url || 'Untitled page'}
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
                  We did not find any public mentions of this brand.
                </p>
                <p className="text-white/40 text-xs mt-1">
                  That usually means few people are writing about it yet. Check the spelling, or try
                  again later.
                </p>
              </div>
            )}
          </div>
        )}

        {/* Empty state */}
        {!scanResult && !loading && (
          <div className="text-center py-10 mb-8 rounded-2xl border border-dashed border-slate-700">
            <ShieldCheck className="w-10 h-10 ui-accent-text-strong mx-auto mb-3" />
            <h3 className="text-white/70 text-base font-semibold mb-1">No search yet</h3>
            <p className="text-white/40 text-sm max-w-md mx-auto">
              Type your brand name above and press Find mentions to see what public sources say
              about you.
            </p>
          </div>
        )}

        {/* Step 2: Facts + automatic checks */}
        <section className="rounded-2xl border border-slate-700 bg-slate-900/90 p-5 mb-8 space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-white font-semibold">2. Facts AI should get right</h2>
              <p className="text-white/50 text-sm mt-1 max-w-2xl">
                List short, true statements about your business, each with a link to the page on
                your site that proves it. We use them to spot mentions that get your facts wrong.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadConfig()}
              disabled={configLoading}
              className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-700 bg-slate-950 text-white/70 text-sm hover:text-white disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${configLoading ? 'animate-spin' : ''}`} /> Reload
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
                  aria-label="Fact"
                  placeholder="e.g. Acme was founded in 2019"
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-white placeholder-white/25 focus:outline-none focus:border-orange-400"
                />
                <div className="grid sm:grid-cols-2 gap-3">
                  <select
                    value={fact.category}
                    onChange={(e) => updateFact(fact.id, 'category', e.target.value)}
                    aria-label="What kind of fact"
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
                    aria-label="Page that proves it"
                    placeholder="Page that proves it, e.g. https://acme.com/about"
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-white placeholder-white/25 focus:outline-none focus:border-orange-400"
                  />
                </div>
              </div>
            ))}
            <button
              type="button"
              onClick={addFact}
              className="px-3 py-2 rounded-xl border border-slate-700 bg-slate-950 text-white/75 text-sm hover:text-white"
            >
              + Add another fact
            </button>
          </div>

          <div className="rounded-xl border border-slate-700 bg-slate-950 p-4 space-y-4">
            <label className="flex items-center justify-between gap-4">
              <div>
                <p className="text-white text-sm font-medium">Check automatically</p>
                <p className="text-white/45 text-xs mt-1">
                  {monitoringEnabled
                    ? 'On. We search for new mentions on the schedule below.'
                    : 'Off. Turn this on and we will search for new mentions for you.'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={monitoringEnabled}
                aria-label="Check automatically"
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
                <span>How often</span>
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
                <span>Next check</span>
                <div className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-white/70 min-h-[46px] flex items-center">
                  {nextCheckAt
                    ? new Date(nextCheckAt).toLocaleString()
                    : monitoringEnabled
                      ? 'After you save'
                      : 'Not scheduled'}
                </div>
              </div>
            </div>

            <div className="space-y-2 text-sm text-white/70">
              <span>Tell me by</span>
              <div className="flex flex-wrap gap-3">
                {[
                  { value: 'email', label: 'Email' },
                  { value: 'in_app', label: 'In-app' },
                  { value: 'slack', label: 'Slack' },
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
              <p className="text-xs text-white/50">
                Set the Slack and webhook addresses on the{' '}
                <Link to="/app/monitors" className="text-cyan-200 underline">
                  Monitors page
                </Link>
                . Automatic searches use your free monthly mention scans and never spend credits.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void handleSaveConfig()}
              disabled={configSaving || configLoading}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#22ff6e] text-black font-semibold hover:bg-[#4dff8c] disabled:opacity-50"
            >
              {configSaving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ShieldCheck className="w-4 h-4" />
              )}
              Save facts and settings
            </button>
            <p className="text-white/45 text-xs">
              {savedFactCount === 1
                ? '1 fact ready to save'
                : `${savedFactCount} facts ready to save`}
            </p>
          </div>
        </section>

        {/* How it works */}
        <div className="mt-12">
          <h2 className="text-xl font-bold text-white mb-6 flex items-center gap-2">
            <Layers3 className="w-5 h-5 ui-accent-text-strong" />
            How it works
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

        <div className="mt-8 flex flex-wrap gap-3">
          <Link
            to="/app/answer-presence"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-cyan-400/20 bg-cyan-500/10 text-cyan-300 text-sm font-medium hover:bg-cyan-500/20 transition"
          >
            <Globe className="w-4 h-4" /> See if AI answers mention you{' '}
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
          <Link
            to="/app/citations"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-violet-400/20 bg-violet-500/10 text-violet-300 text-sm font-medium hover:bg-violet-500/20 transition"
          >
            <Eye className="w-4 h-4" /> See which sites AI cites{' '}
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      <PageQASection
        items={BRAND_INTEGRITY_FAQ}
        heading="Questions about Brand Check"
        className="mt-6"
      />
    </div>
  );
}

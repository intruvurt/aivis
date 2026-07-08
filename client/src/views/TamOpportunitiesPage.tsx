import React, { useState, useEffect, useCallback } from 'react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { useAuthStore } from '../stores/authStore.js';
import { meetsMinimumTier, type CanonicalTier } from '@aivis/shared-types';
import UpgradeWall from '../components/UpgradeWall.js';
import apiFetch from '../utils/api.js';
import { emitGrowthBrainEvent } from '../services/growthBrainService.js';
import {
  Search,
  TrendingUp,
  ExternalLink,
  RefreshCw,
  Loader2,
  ChevronDown,
  ChevronUp,
  Copy,
  Check,
  MessageSquare,
  Target,
  Zap,
  AlertCircle,
  Radio,
  ArrowRight,
} from 'lucide-react';

// ── Types ─────────────────────────────────────────────────────────────────────

interface TamNicheCategory {
  id: string;
  label: string;
  group: string;
  keywords: string[];
}

interface TamOpportunity {
  source: string;
  url: string;
  title: string;
  snippet: string;
  detectedAt: string;
  sentiment: 'positive' | 'negative' | 'neutral';
  intentScore: number;
  reasons: string[];
  recommendedTier: 'starter' | 'alignment' | 'signal';
  ctaUrl: string;
}

interface OutreachDraft {
  subject: string;
  message: string;
  ctaUrl: string;
  recommendedTier: 'starter' | 'alignment' | 'signal';
}

// ── Helpers ───────────────────────────────────────────────────────────────────

const TIER_COLORS: Record<string, string> = {
  signal: 'bg-purple-500/15 text-purple-400',
  alignment: 'bg-blue-500/15 text-blue-400',
  starter: 'bg-green-500/15 text-green-400',
};

const SOURCE_COLORS: Record<string, string> = {
  reddit: 'bg-orange-500/15 text-orange-400',
  hackernews: 'bg-amber-500/15 text-amber-400',
  quora: 'bg-rose-500/15 text-rose-400',
  twitter: 'bg-sky-500/15 text-sky-400',
  bluesky: 'bg-cyan-500/15 text-cyan-400',
  github: 'bg-slate-500/15 text-slate-300',
  producthunt: 'bg-red-500/15 text-red-400',
};

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const h = Math.floor(diff / 3_600_000);
  if (h < 1) return 'just now';
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

function IntentBar({ score }: { score: number }) {
  const pct = Math.round(score * 100);
  const color = score >= 0.85 ? '#a78bfa' : score >= 0.65 ? '#60a5fa' : '#34d399';
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1 h-1.5 rounded-full bg-white/10">
        <div className="h-1.5 rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: color }} />
      </div>
      <span className="text-[11px] font-mono" style={{ color }}>{pct}</span>
    </div>
  );
}

// ── Opportunity card ──────────────────────────────────────────────────────────

function OpportunityCard({
  opp,
  brand,
  domain,
  onDraftGenerated,
}: {
  opp: TamOpportunity;
  brand: string;
  domain: string;
  onDraftGenerated: (draft: OutreachDraft, opp: TamOpportunity) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [drafting, setDrafting] = useState(false);

  const generateDraft = useCallback(async () => {
    setDrafting(true);
    try {
      const res = await apiFetch('/api/growth/tam/outreach-draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brand, domain, opportunity: opp }),
      });
      if (res.ok) {
        const data: { success: boolean; draft: OutreachDraft } = await res.json();
        if (data.success) {
          onDraftGenerated(data.draft, opp);
          void emitGrowthBrainEvent({ eventType: 'outreach_generated', source: 'tam' });
        }
      }
    } catch { /* non-fatal */ }
    finally { setDrafting(false); }
  }, [brand, domain, opp, onDraftGenerated]);

  return (
    <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-4 space-y-3">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${SOURCE_COLORS[opp.source] ?? 'bg-white/10 text-white/60'}`}>
          {opp.source}
        </span>
        <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${TIER_COLORS[opp.recommendedTier]}`}>
          pitch: {opp.recommendedTier}
        </span>
        {opp.sentiment === 'negative' && (
          <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-red-500/15 text-red-400">pain signal</span>
        )}
        <span className="ml-auto text-[11px] text-white/40">{timeAgo(opp.detectedAt)}</span>
      </div>

      {/* Title */}
      <a
        href={opp.url}
        target="_blank"
        rel="noopener noreferrer"
        className="block text-sm font-medium text-white/90 hover:text-[#ff9a64] transition-colors leading-snug"
      >
        {opp.title}
      </a>

      {/* Intent score */}
      <IntentBar score={opp.intentScore} />

      {/* Snippet toggle */}
      {opp.snippet && (
        <div>
          {expanded && (
            <p className="text-xs text-white/55 leading-relaxed mb-2">{opp.snippet}</p>
          )}
          <button
            onClick={() => setExpanded(e => !e)}
            className="inline-flex items-center gap-0.5 text-[11px] text-white/40 hover:text-white/60 transition-colors"
          >
            {expanded ? <><ChevronUp className="w-3 h-3" />Hide snippet</> : <><ChevronDown className="w-3 h-3" />Show snippet</>}
          </button>
        </div>
      )}

      {/* Reasons */}
      {opp.reasons.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {opp.reasons.map((r, i) => (
            <span key={i} className="px-1.5 py-0.5 rounded text-[10px] bg-white/[0.06] text-white/45 font-mono">{r}</span>
          ))}
        </div>
      )}

      {/* Actions */}
      <div className="flex items-center gap-2 pt-1">
        <a
          href={opp.url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1 px-2.5 py-1 text-xs text-white/50 hover:text-white/70 border border-white/[0.08] rounded-lg transition-colors"
        >
          Open <ExternalLink className="w-3 h-3" />
        </a>
        <button
          onClick={generateDraft}
          disabled={drafting}
          className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg bg-[#ff7a45]/10 text-[#ff9a64] hover:bg-[#ff7a45]/20 border border-[#ff7a45]/20 transition-colors disabled:opacity-50"
        >
          {drafting ? <Loader2 className="w-3 h-3 animate-spin" /> : <Zap className="w-3 h-3" />}
          Generate outreach
        </button>
      </div>
    </div>
  );
}

// ── Draft panel ───────────────────────────────────────────────────────────────

function DraftPanel({ draft, onClose }: { draft: OutreachDraft; onClose: () => void }) {
  const [copied, setCopied] = useState(false);

  const copy = () => {
    navigator.clipboard.writeText(`Subject: ${draft.subject}\n\n${draft.message}`).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <div className="rounded-xl border border-[#ff7a45]/25 bg-[#ff7a45]/[0.04] p-5 space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-white/90">Outreach Draft</h3>
        <div className="flex items-center gap-2">
          <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${TIER_COLORS[draft.recommendedTier]}`}>
            recommend: {draft.recommendedTier}
          </span>
          <button onClick={onClose} className="text-xs text-white/40 hover:text-white/60 transition-colors">dismiss</button>
        </div>
      </div>
      <div className="space-y-2">
        <p className="text-[11px] text-white/40 uppercase tracking-wide font-semibold">Subject</p>
        <p className="text-sm text-white/80">{draft.subject}</p>
      </div>
      <div className="space-y-2">
        <p className="text-[11px] text-white/40 uppercase tracking-wide font-semibold">Message</p>
        <pre className="text-sm text-white/75 whitespace-pre-wrap leading-relaxed font-sans">{draft.message}</pre>
      </div>
      <button
        onClick={copy}
        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-white/10 text-white/60 hover:text-white/80 transition-colors"
      >
        {copied ? <><Check className="w-3.5 h-3.5 text-green-400" />Copied</> : <><Copy className="w-3.5 h-3.5" />Copy message</>}
      </button>
    </div>
  );
}

// ── Brand monitoring init panel ───────────────────────────────────────────────

function BrandMonitoringSetup({
  brand,
  domain,
  onComplete,
}: {
  brand: string;
  domain: string;
  onComplete: () => void;
}) {
  const [status, setStatus] = useState<'idle' | 'scanning' | 'done' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState('');

  const initScan = async () => {
    setStatus('scanning');
    void emitGrowthBrainEvent({ eventType: 'tam_scan_started', source: 'tam_init' });
    try {
      const res = await apiFetch('/api/mentions/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brand, domain }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error((body as any).error || `Scan failed (${res.status})`);
      }
      void emitGrowthBrainEvent({ eventType: 'tam_scan_completed', source: 'tam_init' });
      setStatus('done');
      setTimeout(onComplete, 1500);
    } catch (err: any) {
      setErrorMsg(err.message || 'Scan failed');
      setStatus('error');
    }
  };

  return (
    <div className="rounded-xl border border-[#ff7a45]/20 bg-[#ff7a45]/[0.03] p-6 space-y-4">
      <div className="flex items-start gap-3">
        <Radio className="w-5 h-5 text-[#ff9a64] mt-0.5 shrink-0" />
        <div>
          <h3 className="text-sm font-semibold text-white/90 mb-1">Initialize brand monitoring</h3>
          <p className="text-xs text-white/55 leading-relaxed">
            No brand mention data found for <strong className="text-white/75">{brand || 'your brand'}</strong> yet.
            TAM Opportunities reads from your brand mention feed — run a first scan to populate it.
            Estimated completion: 30–60 seconds.
          </p>
        </div>
      </div>

      {status === 'idle' && (
        <button
          onClick={initScan}
          className="flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg bg-[#ff7a45] text-white hover:bg-[#ff6a35] transition-colors"
        >
          <Radio className="w-4 h-4" />
          Start brand monitoring scan
          <ArrowRight className="w-4 h-4 ml-1" />
        </button>
      )}

      {status === 'scanning' && (
        <div className="flex items-center gap-2 text-sm text-white/60">
          <Loader2 className="w-4 h-4 animate-spin text-[#ff9a64]" />
          Scanning Reddit, Quora, and 17 more sources for <strong className="text-white/75">{brand}</strong>…
        </div>
      )}

      {status === 'done' && (
        <div className="flex items-center gap-2 text-sm text-green-400">
          <Check className="w-4 h-4" />
          Scan complete — loading opportunities…
        </div>
      )}

      {status === 'error' && (
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-sm text-red-400">
            <AlertCircle className="w-4 h-4" />
            {errorMsg}
          </div>
          <button
            onClick={initScan}
            className="text-xs text-white/40 hover:text-white/60 transition-colors underline"
          >
            Try again
          </button>
        </div>
      )}
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function TamOpportunitiesPage() {
  usePageMeta({
    title: 'TAM Opportunities',
    description: 'Find high-intent conversations in your niche from Reddit, Quora, and more — then generate outreach drafts.',
    path: '/tam',
  });

  const user = useAuthStore(s => s.user);
  const tier = (user?.tier || 'observer') as CanonicalTier;
  const hasAccess = meetsMinimumTier(tier, 'alignment');

  // Niche categories
  const [categories, setCategories] = useState<TamNicheCategory[]>([]);
  const [groups, setGroups] = useState<string[]>([]);

  // User inputs
  const [brand, setBrand] = useState('');
  const [domain, setDomain] = useState('');
  const [selectedCatId, setSelectedCatId] = useState<string | null>(null);
  const [customNiche, setCustomNiche] = useState('');
  const [showAllGroups, setShowAllGroups] = useState(false);

  // Feed state
  const [opportunities, setOpportunities] = useState<TamOpportunity[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastNiche, setLastNiche] = useState<string | null>(null);
  const [showMonitoringSetup, setShowMonitoringSetup] = useState(false);

  // Draft
  const [activeDraft, setActiveDraft] = useState<OutreachDraft | null>(null);

  // Emit page view on mount
  useEffect(() => {
    void emitGrowthBrainEvent({ eventType: 'page_land', source: 'tam' });
  }, []);

  useEffect(() => {
    apiFetch('/api/growth/tam/niche-categories')
      .then(async res => {
        if (!res.ok) return;
        const data: { success: boolean; categories: TamNicheCategory[]; groups: string[] } = await res.json();
        setCategories(data.categories);
        setGroups(data.groups);
      })
      .catch(() => {});
  }, []);

  const activeNicheLabel = selectedCatId
    ? categories.find(c => c.id === selectedCatId)?.label ?? ''
    : customNiche.trim();

  const fetchOpportunities = useCallback(async () => {
    if (!brand.trim() || !domain.trim()) {
      setError('Enter your brand name and domain first.');
      return;
    }
    setLoading(true);
    setError(null);
    setOpportunities([]);
    setActiveDraft(null);
    setShowMonitoringSetup(false);
    void emitGrowthBrainEvent({ eventType: 'tam_scan_started', source: 'tam' });
    try {
      const res = await apiFetch('/api/growth/tam/opportunities', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brand: brand.trim(),
          domain: domain.trim(),
          nicheId: selectedCatId || undefined,
          niche: customNiche.trim() || undefined,
          lookbackDays: 30,
          limit: 25,
        }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error((errBody as any).error || `Request failed (${res.status})`);
      }
      const data: { success: boolean; opportunities: TamOpportunity[]; niche: string | null } = await res.json();
      setOpportunities(data.opportunities);
      setLastNiche(data.niche || activeNicheLabel || null);
      void emitGrowthBrainEvent({
        eventType: 'tam_scan_completed',
        source: 'tam',
        value: data.opportunities.length,
      });
      if (data.opportunities.length === 0) {
        // No results — prompt to initialize brand monitoring
        setShowMonitoringSetup(true);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load opportunities');
    } finally {
      setLoading(false);
    }
  }, [brand, domain, selectedCatId, customNiche, activeNicheLabel]);

  const selectCategory = (id: string) => {
    setSelectedCatId(prev => prev === id ? null : id);
    setCustomNiche('');
  };

  const visibleGroups = showAllGroups ? groups : groups.slice(0, 3);

  if (!hasAccess) {
    return (
      <div className="px-4 py-16">
        <UpgradeWall
          feature="TAM Opportunities"
          description="Find high-intent conversations about your niche on Reddit, Quora, and HN — then generate outreach drafts pitched to the right tier."
          requiredTier="alignment"
          icon={<Target className="h-6 w-6" />}
          featurePreview={[
            'Scan Reddit, Quora, and more for conversations matching your niche',
            'Score each thread by intent level (pain, buying intent, comparison)',
            'One-click outreach draft with recommended pitch tier',
          ]}
        />
      </div>
    );
  }

  return (
    <div className="px-4 py-8 sm:py-12 max-w-4xl mx-auto space-y-8">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-white mb-1">TAM Opportunities</h1>
        <p className="text-sm text-white/55">
          Find high-intent conversations in your niche from Reddit, Quora, and Hacker News — then generate outreach copy pitched to the right tier.
        </p>
      </div>

      {/* Config panel */}
      <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-5 space-y-5">
        {/* Brand + domain */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-white/40 uppercase tracking-wide mb-1.5">Your brand name</label>
            <input
              type="text"
              placeholder="Acme Inc."
              className="w-full px-3 py-2 text-sm rounded-lg bg-white/[0.06] border border-white/[0.09] text-white placeholder:text-white/30 focus:outline-none focus:border-[#ff7a45]/50"
              value={brand}
              onChange={e => setBrand(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-white/40 uppercase tracking-wide mb-1.5">Your domain</label>
            <input
              type="text"
              placeholder="acme.com"
              className="w-full px-3 py-2 text-sm rounded-lg bg-white/[0.06] border border-white/[0.09] text-white placeholder:text-white/30 focus:outline-none focus:border-[#ff7a45]/50"
              value={domain}
              onChange={e => setDomain(e.target.value)}
            />
          </div>
        </div>

        {/* Niche — custom input */}
        <div>
          <label className="block text-[11px] font-semibold text-white/40 uppercase tracking-wide mb-1.5">Niche (type or pick below)</label>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/30 pointer-events-none" />
            <input
              type="text"
              placeholder="e.g. legal SaaS, fitness apps, personal finance..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg bg-white/[0.06] border border-white/[0.09] text-white placeholder:text-white/30 focus:outline-none focus:border-[#ff7a45]/50"
              value={customNiche}
              onChange={e => { setCustomNiche(e.target.value); setSelectedCatId(null); }}
              onKeyDown={e => e.key === 'Enter' && fetchOpportunities()}
            />
          </div>
        </div>

        {/* Category grid */}
        {categories.length > 0 && (
          <div className="space-y-3">
            <p className="text-[11px] font-semibold text-white/40 uppercase tracking-wide">Or pick a popular category</p>
            {visibleGroups.map(group => (
              <div key={group}>
                <p className="text-[10px] font-semibold text-white/30 uppercase tracking-wider mb-1.5">{group}</p>
                <div className="flex flex-wrap gap-1.5">
                  {categories
                    .filter(c => c.group === group)
                    .map(cat => (
                      <button
                        key={cat.id}
                        onClick={() => selectCategory(cat.id)}
                        className={`px-2.5 py-1 text-xs rounded-full border transition-all ${
                          selectedCatId === cat.id
                            ? 'bg-[#ff7a45]/20 text-[#ff9a64] border-[#ff7a45]/30'
                            : 'border-white/[0.08] text-white/55 hover:text-white/75 hover:border-white/20'
                        }`}
                      >
                        {cat.label}
                      </button>
                    ))}
                </div>
              </div>
            ))}
            {groups.length > 3 && (
              <button
                onClick={() => setShowAllGroups(v => !v)}
                className="text-xs text-white/40 hover:text-white/60 transition-colors"
              >
                {showAllGroups ? 'Show less' : `+ ${groups.length - 3} more groups`}
              </button>
            )}
          </div>
        )}

        {/* CTA */}
        <button
          onClick={fetchOpportunities}
          disabled={loading || !brand.trim() || !domain.trim()}
          className="w-full flex items-center justify-center gap-2 py-2.5 text-sm font-semibold rounded-lg bg-[#ff7a45] text-white hover:bg-[#ff6a35] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          {loading
            ? <><Loader2 className="w-4 h-4 animate-spin" />Scanning…</>
            : <><TrendingUp className="w-4 h-4" />Find TAM Opportunities</>}
        </button>
      </div>

      {/* Error */}
      {error && (
        <div className="flex items-start gap-2 p-4 rounded-xl border border-red-500/20 bg-red-500/[0.04] text-sm text-red-400">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          {error}
        </div>
      )}

      {/* Loading skeleton */}
      {loading && (
        <div className="space-y-3">
          {[...Array(5)].map((_, i) => (
            <div key={i} className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4 animate-pulse">
              <div className="flex gap-2 mb-3">
                <div className="h-5 w-16 rounded-full bg-white/10" />
                <div className="h-5 w-20 rounded-full bg-white/10" />
              </div>
              <div className="h-4 w-3/4 rounded bg-white/10 mb-3" />
              <div className="h-1.5 w-full rounded-full bg-white/10" />
            </div>
          ))}
        </div>
      )}

      {/* Initial empty state (no search yet) */}
      {!loading && !error && opportunities.length === 0 && lastNiche === null && !showMonitoringSetup && (
        <div className="text-center py-16 text-white/30">
          <MessageSquare className="w-10 h-10 mx-auto mb-3 opacity-30" />
          <p className="text-sm">Enter your brand, domain, and niche above to discover opportunities.</p>
        </div>
      )}

      {/* Brand monitoring cold-start setup */}
      {!loading && showMonitoringSetup && brand.trim() && domain.trim() && (
        <BrandMonitoringSetup
          brand={brand.trim()}
          domain={domain.trim()}
          onComplete={fetchOpportunities}
        />
      )}

      {/* No results after scan (with mention data, just no matches) */}
      {!loading && !error && !showMonitoringSetup && opportunities.length === 0 && lastNiche !== null && (
        <div className="text-center py-12 text-white/40 space-y-2">
          <p className="text-sm">
            No high-intent conversations found for <strong className="text-white/60">"{lastNiche}"</strong> in the last 30 days.
          </p>
          <p className="text-xs text-white/30">Try a broader niche keyword or a different category.</p>
          <button
            onClick={fetchOpportunities}
            className="mt-2 inline-flex items-center gap-1 px-3 py-1.5 text-xs border border-white/10 rounded-lg text-white/40 hover:text-white/60 transition-colors"
          >
            <RefreshCw className="w-3 h-3" /> Retry scan
          </button>
        </div>
      )}

      {/* Active draft */}
      {activeDraft && (
        <DraftPanel draft={activeDraft} onClose={() => setActiveDraft(null)} />
      )}

      {/* Results */}
      {!loading && opportunities.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-sm text-white/55">
              <span className="font-semibold text-white">{opportunities.length}</span> opportunities
              {lastNiche && <> in <span className="font-medium text-white/80">"{lastNiche}"</span></>}
            </p>
            <button
              onClick={fetchOpportunities}
              disabled={loading}
              className="flex items-center gap-1 px-2.5 py-1 text-xs text-white/40 hover:text-white/60 border border-white/[0.08] rounded-full transition-colors"
            >
              <RefreshCw className="w-3 h-3" />
              Refresh
            </button>
          </div>
          {opportunities.map((opp, i) => (
            <OpportunityCard
              key={`${opp.url}-${i}`}
              opp={opp}
              brand={brand}
              domain={domain}
              onDraftGenerated={(draft) => setActiveDraft(draft)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

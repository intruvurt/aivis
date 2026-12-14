// client/src/views/KeywordsPage.tsx
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAnalysisStore } from '../stores/analysisStore.js';
import { useAuthStore } from '../stores/authStore.js';
import type { KeywordIntelligence } from '@aivis/shared-types';
import {
  ArrowLeft,
  Search,
  TrendingUp,
  TrendingDown,
  Minus,
  Star,
  Download,
  Target,
  CheckCircle,
  XCircle,
  Loader2,
  RefreshCw,
  ChevronRight,
} from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import apiFetch from '../utils/api.js';
import { buildWebPageSchema, buildFaqSchema } from '../lib/seoSchema.js';

const KEYWORDS_FAQ = [
  {
    question: 'What are Evidence Clusters?',
    answer:
      'Evidence Clusters identify topics where your brand has relevant content, but AI answer engines fail to extract or cite it reliably. They surface the widest reconstruction gaps between what you actually offer and what AI systems report.',
  },
  {
    question: 'How do Evidence Clusters differ from traditional SEO keywords?',
    answer:
      'Traditional keywords optimize for search rankings. Evidence Clusters optimize for AI extractability, entity clarity, and citation probability. They focus on intent-matched answer blocks and structural readiness that AI models need to confidently cite your content.',
  },
  {
    question: 'What does Opportunity Score mean?',
    answer:
      'The Opportunity Score (0–100) estimates how much citation gain you could achieve by improving a specific cluster. It combines search demand, competition, AI extractability, and gap size. Higher scores = higher ROI potential.',
  },
];

export default function KeywordsPage() {
  const navigate = useNavigate();
  const { history } = useAnalysisStore();
  const { isAuthenticated } = useAuthStore();

  const [serverHosts, setServerHosts] = useState<Record<string, any>>({});
  const [search, setSearch] = useState('');
  const [intentFilter, setIntentFilter] = useState<'all' | string>('all');
  const [opportunityFilter, setOpportunityFilter] = useState<'all' | '40' | '70'>('all');
  const [sortKey, setSortKey] = useState<'opportunity' | 'volume' | 'competition' | 'keyword'>(
    'opportunity'
  );
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');
  const [starred, setStarred] = useState<Set<string>>(new Set());
  const [showStarredOnly, setShowStarredOnly] = useState(false);
  const [enrichmentMap, setEnrichmentMap] = useState<Map<string, any>>(new Map());
  const [isEnriching, setIsEnriching] = useState(false);

  // Redirect if not logged in
  useEffect(() => {
    if (!isAuthenticated) navigate('/auth?mode=signin');
  }, [isAuthenticated, navigate]);

  // Fetch server-side keyword data
  useEffect(() => {
    if (!isAuthenticated) return;
    apiFetch('/api/keywords/from-audits')
      .then((r) => r.json())
      .then((d) => d.success && setServerHosts(d.hosts || {}))
      .catch(() => {});
  }, [isAuthenticated]);

  const hostMap = useMemo(() => {
    const map = new Map<string, any>();
    // Merge local history + server data
    for (const entry of history) {
      if (!entry.result?.keyword_intelligence?.length) continue;
      try {
        const host = new URL(entry.result.url).hostname;
        if (!map.has(host)) {
          map.set(host, { keywords: new Map(), auditCount: 0, latestUrl: entry.result.url });
        }
        const record = map.get(host)!;
        record.auditCount++;
        for (const kw of entry.result.keyword_intelligence) {
          record.keywords.set(kw.keyword, kw);
        }
      } catch {
        // best-effort; failure here is non-fatal
      }
    }

    // Merge server data
    Object.entries(serverHosts).forEach(([host, data]) => {
      if (!map.has(host))
        map.set(host, { keywords: new Map(), auditCount: 0, latestUrl: data.latestUrl });
      const record = map.get(host)!;
      record.auditCount = Math.max(record.auditCount, data.auditCount);
      data.keywords?.forEach((kw: any) => record.keywords.set(kw.keyword, kw));
    });

    return map;
  }, [history, serverHosts]);

  const availableHosts = useMemo(() => [...hostMap.keys()].sort(), [hostMap]);
  const [selectedHost, setSelectedHost] = useState<string>('');

  useEffect(() => {
    if (!selectedHost && availableHosts.length > 0) setSelectedHost(availableHosts[0]);
  }, [availableHosts, selectedHost]);

  const keywords: KeywordIntelligence[] = useMemo(() => {
    const hostData = hostMap.get(selectedHost);
    return hostData ? Array.from(hostData.keywords.values()) : [];
  }, [hostMap, selectedHost]);

  // Filtered & Sorted list
  const filtered = useMemo(() => {
    let list = [...keywords];

    if (intentFilter !== 'all') list = list.filter((k) => k.intent === intentFilter);
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter((k) => k.keyword.toLowerCase().includes(q));
    }
    if (showStarredOnly) list = list.filter((k) => starred.has(k.keyword));
    if (opportunityFilter !== 'all') {
      const threshold = Number(opportunityFilter);
      list = list.filter((k) => (k.opportunity ?? 0) >= threshold);
    }

    list.sort((a, b) => {
      let diff = 0;
      if (sortKey === 'opportunity') diff = (b.opportunity ?? 0) - (a.opportunity ?? 0);
      else if (sortKey === 'volume')
        diff = (b.volume_tier || '').localeCompare(a.volume_tier || '');
      else if (sortKey === 'competition')
        diff = (b.competition || '').localeCompare(a.competition || '');
      else diff = a.keyword.localeCompare(b.keyword);
      return sortDir === 'desc' ? -diff : diff;
    });

    return list;
  }, [
    keywords,
    search,
    intentFilter,
    opportunityFilter,
    showStarredOnly,
    starred,
    sortKey,
    sortDir,
  ]);

  const exportCSV = () => {
    if (!filtered.length) return;
    const header = 'Keyword,Intent,Volume,Competition,Opportunity,Trend';
    const rows = filtered.map(
      (k) =>
        `"${k.keyword}",${k.intent},${k.volume_tier},${k.competition},${k.opportunity ?? 0},${k.trend}`
    );
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `evidence-clusters-${selectedHost || 'all'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  usePageMeta({
    title: 'Evidence Clusters • AiVIS Cite Ledger',
    description:
      'Discover high-opportunity topics where your content exists but AI systems fail to extract or cite it. Prioritize fixes with the biggest citation impact.',
    path: '/keywords',
    structuredData: [
      buildWebPageSchema({
        path: '/keywords',
        name: 'Evidence Clusters | AiVIS Cite Ledger',
        description: 'AI extractability and citation opportunity analysis.',
      }),
      buildFaqSchema(KEYWORDS_FAQ, { path: '/keywords' }),
    ],
  });

  return (
    <div className="space-y-8 pb-12">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold flex items-center gap-3">
            <Target className="text-cyan-400" /> Evidence Clusters
          </h1>
          <p className="text-white/60">
            Topics where your brand has content but AI answer engines are not citing it reliably.
          </p>
        </div>

        <button
          onClick={exportCSV}
          disabled={!filtered.length}
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10 disabled:opacity-50 transition"
        >
          <Download className="w-4 h-4" />
          Export CSV
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="absolute left-3 top-3 text-white/40" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter clusters..."
            className="w-full pl-10 pr-4 py-2.5 bg-white/5 border border-white/10 rounded-xl text-sm focus:outline-none focus:border-cyan-400"
          />
        </div>

        <select
          value={intentFilter}
          onChange={(e) => setIntentFilter(e.target.value as any)}
          className="bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm"
        >
          <option value="all">All Intents</option>
          <option value="informational">Informational</option>
          <option value="commercial">Commercial</option>
          <option value="navigational">Navigational</option>
          <option value="transactional">Transactional</option>
        </select>

        <select
          value={opportunityFilter}
          onChange={(e) => setOpportunityFilter(e.target.value as any)}
          className="bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm"
        >
          <option value="all">All Opportunity</option>
          <option value="70">70+ (High)</option>
          <option value="40">40+ (Medium)</option>
        </select>

        <button
          onClick={() => setShowStarredOnly(!showStarredOnly)}
          className={`px-4 py-2.5 rounded-xl border text-sm transition ${showStarredOnly ? 'border-cyan-400 bg-cyan-400/10' : 'border-white/10'}`}
        >
          ⭐ Starred Only
        </button>
      </div>

      {/* Table */}
      <div className="rounded-2xl border border-white/10 overflow-hidden bg-white/5">
        <table className="w-full min-w-[800px]">
          <thead className="bg-white/5 border-b border-white/10">
            <tr>
              <th className="text-left px-6 py-4 font-medium">Cluster</th>
              <th className="text-left px-4 py-4 font-medium">Intent</th>
              <th className="text-left px-4 py-4 font-medium">Volume</th>
              <th className="text-left px-4 py-4 font-medium">Competition</th>
              <th className="text-left px-4 py-4 font-medium">Opportunity</th>
              <th className="text-left px-4 py-4 font-medium">Trend</th>
              <th className="w-10"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/10">
            {filtered.map((kw) => (
              <tr key={kw.keyword} className="hover:bg-white/5 transition">
                <td className="px-6 py-4 font-medium">{kw.keyword}</td>
                <td className="px-4 py-4">
                  <span className="capitalize text-xs px-3 py-1 rounded-full bg-white/10">
                    {kw.intent}
                  </span>
                </td>
                <td className="px-4 py-4 text-sm">{kw.volume_tier}</td>
                <td className="px-4 py-4 text-sm">{kw.competition}</td>
                <td className="px-4 py-4">
                  <div className="w-24 h-2 bg-white/10 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-cyan-400 to-blue-400"
                      style={{ width: `${kw.opportunity ?? 0}%` }}
                    />
                  </div>
                  <span className="text-xs ml-2 text-white/70">{kw.opportunity}</span>
                </td>
                <td className="px-4 py-4">
                  {kw.trend === 'rising' && <TrendingUp className="text-emerald-400" />}
                  {kw.trend === 'declining' && <TrendingDown className="text-rose-400" />}
                  {kw.trend === 'stable' && <Minus className="text-white/40" />}
                </td>
                <td className="px-4 py-4 text-right">
                  <button
                    onClick={() => {
                      const next = new Set(starred);
                      if (next.has(kw.keyword)) next.delete(kw.keyword);
                      else next.add(kw.keyword);
                      setStarred(next);
                    }}
                  >
                    <Star
                      className={`w-4 h-4 ${starred.has(kw.keyword) ? 'fill-current text-yellow-400' : 'text-white/40'}`}
                    />
                  </button>
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={7} className="text-center py-12 text-white/50">
                  No matching evidence clusters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* FAQ */}
      <div className="mt-12 max-w-3xl">
        <h2 className="text-2xl font-semibold mb-6">Frequently Asked Questions</h2>
        {KEYWORDS_FAQ.map((faq, i) => (
          <details key={i} className="mb-4 rounded-xl border border-white/10 bg-white/5 p-5 group">
            <summary className="font-medium cursor-pointer flex justify-between items-center">
              {faq.question}
              <span className="text-xl group-open:rotate-45 transition">＋</span>
            </summary>
            <p className="mt-4 text-white/70 leading-relaxed">{faq.answer}</p>
          </details>
        ))}
      </div>
    </div>
  );
}

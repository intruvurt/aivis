import React, { useState, useEffect } from 'react';
import {
  Activity,
  Bot,
  CheckCircle2,
  XCircle,
  Loader2,
  TrendingUp,
  Plus,
  Trash2,
} from 'lucide-react';
import AppPageFrame from '../components/AppPageFrame.js';
import { apiFetch } from '../utils/api.js';
import { formatUpliftPct } from '../utils/upliftLabel.js';

// ── Types ─────────────────────────────────────────────────────────────────────

interface EdgeConfig {
  target_bots: string[];
  injection_types: string[];
  active: boolean;
  edge_worker_url: string | null;
}

interface PageInjection {
  page_id: string;
  url: string;
  injected: boolean;
  citation_uplift: number | null;
  last_tested: string | null;
  answerpack_slug: string | null;
}

interface EdgeData {
  config: EdgeConfig;
  pages: PageInjection[];
  aggregate: {
    total_pages: number;
    injected_pages: number;
    /** null until an injected page has a measured uplift. */
    avg_citation_uplift: number | null;
  };
}

const BOT_OPTIONS = [
  'GPTBot',
  'ClaudeBot',
  'PerplexityBot',
  'Google-Extended',
  'Googlebot',
  'BingBot',
  'DuckDuckBot',
  'OAI-SearchBot',
];

const INJECTION_TYPE_OPTIONS = [
  { id: 'answerpack', label: 'AnswerPack', desc: 'Structured Q&A blocks for AI extraction' },
  { id: 'schema_json_ld', label: 'Schema JSON-LD', desc: 'Machine-readable entity markup' },
  { id: 'faq_block', label: 'FAQ Block', desc: 'Inline FAQ optimised for AI citations' },
  {
    id: 'citation_anchor',
    label: 'Citation Anchor',
    desc: 'Authority signals for direct citation',
  },
];

// ── Sub-components ────────────────────────────────────────────────────────────

function BotTag({
  bot,
  selected,
  onToggle,
}: {
  bot: string;
  selected: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      onClick={onToggle}
      className={`text-xs px-3 py-1.5 rounded-xl border transition-colors font-medium ${
        selected
          ? 'bg-[#f4b860]/15 text-[#f4b860] border-[#f4b860]/35'
          : 'bg-transparent text-[#ffe5c1]/40 border-[#f4b860]/10 hover:border-[#f4b860]/25'
      }`}
    >
      {bot}
    </button>
  );
}

function UpliftBar({ value }: { value: number | null }) {
  // Was a stray "," for pages with no measured uplift.
  if (value === null)
    return (
      <span className="text-[10px] text-[#ffe5c1]/30" aria-label="Not measured yet">
        –
      </span>
    );
  const color = value > 0 ? 'bg-emerald-500' : value < 0 ? 'bg-rose-500' : 'bg-[#ffe5c1]/20';
  const absVal = Math.min(Math.abs(value), 100);
  return (
    <div className="flex items-center gap-2">
      <div className="h-1 rounded-full bg-white/10 w-16 overflow-hidden">
        <div className={`h-full ${color} rounded-full`} style={{ width: `${absVal}%` }} />
      </div>
      <span
        className={`text-xs font-medium ${value > 0 ? 'text-emerald-400' : value < 0 ? 'text-rose-400' : 'text-[#ffe5c1]/40'}`}
      >
        {value > 0 ? '+' : ''}
        {value}%
      </span>
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

export default function ALOEEdgeInjectionPage() {
  const [data, setData] = useState<EdgeData | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [config, setConfig] = useState<EdgeConfig>({
    target_bots: ['GPTBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended'],
    injection_types: ['answerpack', 'schema_json_ld'],
    active: false,
    edge_worker_url: null,
  });

  useEffect(() => {
    let cancelled = false;
    apiFetch('/api/aloe/edge-injection')
      .then((r) => r.json())
      .then((res) => {
        if (!cancelled) {
          setData(res);
          if (res?.config) setConfig(res.config);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const saveConfig = async (next: EdgeConfig) => {
    setSaving(true);
    setConfig(next);
    try {
      await apiFetch('/api/aloe/edge-injection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(next),
      });
    } finally {
      setSaving(false);
    }
  };

  const toggleBot = (bot: string) => {
    const next: EdgeConfig = {
      ...config,
      target_bots: config.target_bots.includes(bot)
        ? config.target_bots.filter((b) => b !== bot)
        : [...config.target_bots, bot],
    };
    saveConfig(next);
  };

  const toggleInjType = (type: string) => {
    const next: EdgeConfig = {
      ...config,
      injection_types: config.injection_types.includes(type)
        ? config.injection_types.filter((t) => t !== type)
        : [...config.injection_types, type],
    };
    saveConfig(next);
  };

  const pages = data?.pages ?? [];
  const agg = data?.aggregate;

  return (
    <AppPageFrame
      icon={Activity}
      title="Edge Injection"
      subtitle="Deploy AiVIS Cite Ledger AnswerPacks and schema blocks at the edge, targeting specific AI crawlers for maximum citation uplift"
      maxWidthClass="max-w-5xl"
    >
      {loading ? (
        <div className="flex items-center gap-2 text-sm text-[#ffe5c1]/40 py-12 justify-center">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading edge config…
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          {/* Aggregate metrics */}
          {agg && (
            <div className="grid grid-cols-3 gap-4">
              {[
                { label: 'Total Pages', value: agg.total_pages, color: 'text-[#ffe5c1]' },
                { label: 'Injected Pages', value: agg.injected_pages, color: 'text-emerald-400' },
                {
                  label: 'Avg Citation Uplift',
                  value: formatUpliftPct(agg.avg_citation_uplift).text,
                  color: formatUpliftPct(agg.avg_citation_uplift).positive
                    ? 'text-emerald-400'
                    : 'text-[#ffe5c1]/50',
                  hint: formatUpliftPct(agg.avg_citation_uplift).measured
                    ? undefined
                    : 'Not measured yet',
                },
              ].map((m) => (
                <div
                  key={m.label}
                  className="bg-[#0f0f0f] border border-[#f4b860]/12 rounded-[16px] px-4 py-3 text-center"
                >
                  <div className={`text-2xl font-bold ${m.color}`}>{m.value}</div>
                  <div className="text-[10px] text-[#ffe5c1]/40 mt-0.5">{m.label}</div>
                  {'hint' in m && m.hint ? (
                    <div className="text-[10px] text-[#ffe5c1]/30 mt-0.5">{m.hint}</div>
                  ) : null}
                </div>
              ))}
            </div>
          )}

          {/* Config panel */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Target bots */}
            <div className="bg-[#0f0f0f] border border-[#f4b860]/15 rounded-[20px] p-5">
              <div className="flex items-center gap-2 mb-3">
                <Bot className="w-4 h-4 text-[#f4b860]" />
                <span className="text-sm font-semibold text-[#ffe5c1]">Target AI Crawlers</span>
                {saving && <Loader2 className="w-3 h-3 animate-spin text-[#f4b860]/50 ml-auto" />}
              </div>
              <div className="flex flex-wrap gap-2">
                {BOT_OPTIONS.map((bot) => (
                  <BotTag
                    key={bot}
                    bot={bot}
                    selected={config.target_bots.includes(bot)}
                    onToggle={() => toggleBot(bot)}
                  />
                ))}
              </div>
            </div>

            {/* Injection types */}
            <div className="bg-[#0f0f0f] border border-[#f4b860]/15 rounded-[20px] p-5">
              <div className="flex items-center gap-2 mb-3">
                <Plus className="w-4 h-4 text-[#f4b860]" />
                <span className="text-sm font-semibold text-[#ffe5c1]">Injection Types</span>
              </div>
              <div className="flex flex-col gap-2">
                {INJECTION_TYPE_OPTIONS.map((opt) => {
                  const selected = config.injection_types.includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      onClick={() => toggleInjType(opt.id)}
                      className={`flex items-center gap-3 text-left px-3 py-2 rounded-xl border transition-colors ${
                        selected
                          ? 'border-[#f4b860]/30 bg-[#f4b860]/08'
                          : 'border-white/06 hover:border-[#f4b860]/20'
                      }`}
                    >
                      {selected ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#f4b860] shrink-0" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 text-[#ffe5c1]/20 shrink-0" />
                      )}
                      <div>
                        <span
                          className={`text-xs font-medium ${selected ? 'text-[#ffe5c1]' : 'text-[#ffe5c1]/50'}`}
                        >
                          {opt.label}
                        </span>
                        <p className="text-[10px] text-[#ffe5c1]/30">{opt.desc}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Per-page injection table */}
          {pages.length > 0 && (
            <div className="bg-[#0f0f0f] border border-[#f4b860]/15 rounded-[20px] p-5">
              <div className="flex items-center gap-2 mb-4">
                <TrendingUp className="w-4 h-4 text-[#f4b860]" />
                <span className="text-sm font-semibold text-[#ffe5c1]">
                  Per-Page Injection Performance
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-[#ffe5c1]/30 uppercase tracking-widest text-[10px]">
                      <th className="text-left pb-3 pr-4">Page</th>
                      <th className="text-left pb-3 pr-4">Status</th>
                      <th className="text-left pb-3 pr-4">Citation Uplift</th>
                      <th className="text-left pb-3">Last Tested</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pages.map((page) => (
                      <tr key={page.page_id} className="border-t border-white/04">
                        <td className="py-2.5 pr-4">
                          <span className="text-[#ffe5c1]/70 truncate block max-w-[200px]">
                            {page.url}
                          </span>
                          {page.answerpack_slug && (
                            <span className="text-[10px] text-[#f4b860]/60">
                              {page.answerpack_slug}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pr-4">
                          {page.injected ? (
                            <span className="text-emerald-400 flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" /> Injected
                            </span>
                          ) : (
                            <span className="text-[#ffe5c1]/30 flex items-center gap-1">
                              <XCircle className="w-3 h-3" /> Pending
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pr-4">
                          <UpliftBar value={page.citation_uplift} />
                        </td>
                        <td className="py-2.5 text-[#ffe5c1]/30">
                          {page.last_tested ? new Date(page.last_tested).toLocaleDateString() : ','}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {pages.length === 0 && (
            <div className="text-center py-10 text-[#ffe5c1]/30 text-sm">
              No pages with injection data yet. Run a scan and enable Auto-Deploy via Edge to
              populate this view.
            </div>
          )}
        </div>
      )}
    </AppPageFrame>
  );
}

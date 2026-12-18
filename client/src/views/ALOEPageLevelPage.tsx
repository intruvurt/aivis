import React, { useState, useEffect } from 'react';
import {
  BarChart3,
  CheckCircle2,
  XCircle,
  Zap,
  Loader2,
  ArrowLeft,
  FileText,
  HelpCircle,
  Table2,
} from 'lucide-react';
import AppPageFrame from '../components/AppPageFrame.js';
import { apiFetch } from '../utils/api.js';
import { useActiveSite, withSiteId } from '../utils/siteScope.js';

// ── Types ─────────────────────────────────────────────────────────────────────

interface PageSummary {
  page_id: string;
  url: string;
  title: string;
  extractability_score: number;
  sections_total: number;
  sections_extracted: number;
  sections_ignored: number;
  has_schema: boolean;
  top_gap: string | null;
}

interface PageSection {
  id: string;
  heading: string;
  extracted: boolean;
  reason?: string;
}

interface SchemaBlock {
  type: string;
  present: boolean;
  suggestion?: string;
}

interface FixAction {
  type: 'answer_block' | 'faq' | 'table';
  label: string;
  description: string;
  prompt_template: string;
}

interface PageDetail extends PageSummary {
  sections: PageSection[];
  schema_blocks: SchemaBlock[];
  fix_panel: FixAction[];
}

// ── Score ring ────────────────────────────────────────────────────────────────

function ScoreRing({ score }: { score: number }) {
  const pct = Math.min(100, Math.max(0, score));
  const color = pct >= 70 ? 'text-emerald-400' : pct >= 40 ? 'text-amber-400' : 'text-rose-400';
  return (
    <div className="flex flex-col items-center">
      <span className={`text-3xl font-bold tabular-nums ${color}`}>{pct}</span>
      <span className="text-[10px] text-[#ffe5c1]/40 uppercase tracking-widest">/ 100</span>
    </div>
  );
}

function ScoreBar({ score }: { score: number }) {
  const pct = Math.min(100, Math.max(0, score));
  const color = pct >= 70 ? 'bg-emerald-500' : pct >= 40 ? 'bg-amber-500' : 'bg-rose-500';
  return (
    <div className="h-1.5 rounded-full bg-white/10 w-24 overflow-hidden">
      <div className={`h-full ${color} rounded-full`} style={{ width: `${pct}%` }} />
    </div>
  );
}

// ── Page list ─────────────────────────────────────────────────────────────────

function PageListRow({ page, onSelect }: { page: PageSummary; onSelect: () => void }) {
  return (
    <button
      onClick={onSelect}
      className="w-full flex items-center gap-4 text-left bg-[#0f0f0f] border border-[#f4b860]/12 rounded-[16px] px-4 py-3.5 hover:border-[#f4b860]/30 transition-colors"
    >
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-0.5">
          <span className="text-sm font-medium text-[#ffe5c1] truncate">
            {page.title || page.url}
          </span>
          {page.has_schema ? (
            <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
          ) : (
            <XCircle className="w-3 h-3 text-rose-400 shrink-0" />
          )}
        </div>
        <div className="flex items-center gap-3">
          <span className="text-[10px] text-[#ffe5c1]/30 truncate">{page.url}</span>
          {page.top_gap && (
            <span className="text-[10px] text-rose-400/70 shrink-0">⚠ {page.top_gap}</span>
          )}
        </div>
      </div>
      <div className="flex flex-col items-end gap-1 shrink-0">
        <ScoreRing score={page.extractability_score} />
        <ScoreBar score={page.extractability_score} />
      </div>
    </button>
  );
}

// ── Fix action panel ──────────────────────────────────────────────────────────

const FIX_ICONS: Record<FixAction['type'], React.ElementType> = {
  answer_block: FileText,
  faq: HelpCircle,
  table: Table2,
};

function FixActionCard({ action }: { action: FixAction }) {
  const [copied, setCopied] = useState(false);
  const Icon = FIX_ICONS[action.type];
  const copy = () => {
    navigator.clipboard.writeText(action.prompt_template).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };
  return (
    <div className="bg-[#0f0f0f] border border-[#f4b860]/12 rounded-[16px] p-4">
      <div className="flex items-center gap-2 mb-2">
        <Icon className="w-4 h-4 text-[#f4b860]" />
        <span className="text-sm font-semibold text-[#ffe5c1]">{action.label}</span>
      </div>
      <p className="text-xs text-[#ffe5c1]/50 mb-3 leading-relaxed">{action.description}</p>
      <div className="bg-[#1a1a1a] border border-white/08 rounded-xl p-3 mb-2">
        <pre className="text-xs text-[#ffe5c1]/60 whitespace-pre-wrap break-words font-mono">
          {action.prompt_template}
        </pre>
      </div>
      <button
        onClick={copy}
        className="text-xs text-[#f4b860] border border-[#f4b860]/25 px-3 py-1 rounded-lg hover:bg-[#f4b860]/10 transition-colors"
      >
        {copied ? '✓ Copied' : 'Copy prompt'}
      </button>
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

export default function ALOEPageLevelPage() {
  const [pages, setPages] = useState<PageSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<PageDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Picked site in the top bar; null means no site picked (user-wide view).
  const activeSiteId = useActiveSite()?.id ?? null;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    apiFetch(withSiteId('/api/aloe/pages', activeSiteId))
      .then((r) => r.json())
      .then((res) => {
        if (!cancelled) setPages(Array.isArray(res?.pages) ? res.pages : []);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSiteId]);

  const loadDetail = async (pageId: string) => {
    setLoadingDetail(true);
    setDetail(null);
    try {
      const r = await apiFetch(`/api/aloe/pages/${pageId}`);
      const res = await r.json();
      setDetail(res);
    } finally {
      setLoadingDetail(false);
    }
  };

  return (
    <AppPageFrame
      icon={BarChart3}
      title="Page-Level Extractability"
      subtitle="See which pages AI can extract and cite, and what's blocking each section from being used in answers"
      maxWidthClass="max-w-5xl"
    >
      {detail ? (
        // Detail view
        <div>
          <button
            onClick={() => setDetail(null)}
            className="flex items-center gap-1.5 text-xs text-[#ffe5c1]/50 hover:text-[#f4b860] transition-colors mb-5"
          >
            <ArrowLeft className="w-3 h-3" /> Back to all pages
          </button>

          {/* Stats row */}
          <div className="grid grid-cols-3 gap-3 mb-6">
            {[
              {
                label: 'Extractability',
                value: `${detail.extractability_score}/100`,
                color: detail.extractability_score >= 70 ? 'text-emerald-400' : 'text-amber-400',
              },
              {
                label: 'Sections Extracted',
                value: `${detail.sections_extracted}/${detail.sections_total}`,
                color: 'text-cyan-400',
              },
              {
                label: 'Schema Blocks',
                value: detail.schema_blocks.filter((s) => s.present).length,
                color: 'text-violet-400',
              },
            ].map((s) => (
              <div
                key={s.label}
                className="bg-[#0f0f0f] border border-[#f4b860]/12 rounded-[16px] px-4 py-3 text-center"
              >
                <div className={`text-2xl font-bold ${s.color}`}>{s.value}</div>
                <div className="text-[10px] text-[#ffe5c1]/40 mt-0.5">{s.label}</div>
              </div>
            ))}
          </div>

          {/* Section overlay */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
            <div className="bg-[#0f0f0f] border border-[#f4b860]/12 rounded-[20px] p-4">
              <h3 className="text-xs text-[#ffe5c1]/40 uppercase tracking-widest mb-3">
                Content Sections
              </h3>
              <div className="flex flex-col gap-2">
                {detail.sections.map((sec) => (
                  <div
                    key={sec.id}
                    className="flex items-start gap-2 text-xs py-1.5 border-b border-white/05 last:border-0"
                  >
                    {sec.extracted ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <span className={sec.extracted ? 'text-[#ffe5c1]/70' : 'text-[#ffe5c1]/40'}>
                        {sec.heading}
                      </span>
                      {sec.reason && !sec.extracted && (
                        <p className="text-[10px] text-rose-400/60 mt-0.5">{sec.reason}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-[#0f0f0f] border border-[#f4b860]/12 rounded-[20px] p-4">
              <h3 className="text-xs text-[#ffe5c1]/40 uppercase tracking-widest mb-3">
                Schema Blocks
              </h3>
              <div className="flex flex-col gap-2">
                {detail.schema_blocks.map((block) => (
                  <div
                    key={block.type}
                    className="flex items-start gap-2 text-xs py-1.5 border-b border-white/05 last:border-0"
                  >
                    {block.present ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <span
                        className={
                          block.present ? 'text-[#ffe5c1]/70 font-medium' : 'text-[#ffe5c1]/40'
                        }
                      >
                        {block.type}
                      </span>
                      {block.suggestion && (
                        <p className="text-[10px] text-amber-400/60 mt-0.5">{block.suggestion}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Fix panel */}
          {detail.fix_panel?.length > 0 && (
            <div>
              <h3 className="text-xs text-[#ffe5c1]/40 uppercase tracking-widest mb-3">
                Fix Panel
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {detail.fix_panel.map((action) => (
                  <FixActionCard key={action.type} action={action} />
                ))}
              </div>
            </div>
          )}
        </div>
      ) : // List view
      loading ? (
        <div className="flex items-center gap-2 text-sm text-[#ffe5c1]/40 py-12 justify-center">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading pages…
        </div>
      ) : pages.length === 0 ? (
        <div className="text-center py-16 text-[#ffe5c1]/30 text-sm">
          No pages analysed yet. Run a scan to populate page-level data.
        </div>
      ) : (
        <div>
          <div className="flex items-center justify-between mb-4">
            <span className="text-xs text-[#ffe5c1]/40 uppercase tracking-widest">
              {pages.length} pages
            </span>
            <span className="text-xs text-[#ffe5c1]/30">
              Click a page to view extraction overlay + fix panel
            </span>
          </div>
          {loadingDetail && (
            <div className="flex items-center gap-2 text-sm text-[#ffe5c1]/40 mb-4">
              <Loader2 className="w-3 h-3 animate-spin" /> Loading page detail…
            </div>
          )}
          <div className="flex flex-col gap-3">
            {pages.map((page) => (
              <PageListRow
                key={page.page_id}
                page={page}
                onSelect={() => loadDetail(page.page_id)}
              />
            ))}
          </div>
        </div>
      )}
    </AppPageFrame>
  );
}

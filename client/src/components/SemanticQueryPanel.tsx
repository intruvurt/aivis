/**
 * SemanticQueryPanel
 *
 * Displays the full AiVIS Semantic Query Library: 5 categories, 25 templates,
 * entity/competitor substitution, copy-to-clipboard, and direct "Run →" wiring
 * to the Answer Presence citation scanner.
 *
 * Usage:
 *   <SemanticQueryPanel entity="aivis.biz" compact />
 *   <SemanticQueryPanel entity="example.com" showRunButton />
 */

import React, { useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Copy,
  CheckCheck,
  PlayCircle,
  ChevronDown,
  ChevronUp,
  Search,
  ExternalLink,
} from 'lucide-react';
import {
  SEMANTIC_QUERY_LIBRARY,
  LAYER_META,
  resolveTemplate,
} from '../content/semanticQueryLibrary.js';
import type { SemanticCategory } from '../content/semanticQueryLibrary.js';
import { TextInputWithPaste } from './ui/TextInputWithPaste.js';

interface SemanticQueryPanelProps {
  /** Pre-filled entity — URL or brand name */
  entity?: string;
  /** Pre-filled competitor name */
  competitor?: string;
  /** Collapse all categories by default */
  compact?: boolean;
  /** Show "Run in Answer Presence" button */
  showRunButton?: boolean;
  /** Show entity/competitor input fields at top */
  showInputs?: boolean;
  /** Filter to one category only */
  filterCategory?: SemanticCategory;
}

function LayerBadge({ layer }: { layer: string }) {
  const meta = LAYER_META[layer];
  if (!meta) return null;
  return (
    <span
      className="inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
      style={{ background: `${meta.color}18`, color: meta.color, border: `1px solid ${meta.color}30` }}
      title={meta.description}
    >
      {meta.label}
    </span>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = useCallback(
    async (e: React.MouseEvent) => {
      e.stopPropagation();
      try {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } catch {
        // clipboard unavailable — silently skip
      }
    },
    [text],
  );
  return (
    <button
      type="button"
      onClick={handleCopy}
      title="Copy query"
      className="flex items-center gap-1 rounded-lg border border-white/10 px-2 py-1 text-[11px] text-white/50 transition-colors hover:border-white/25 hover:text-white/85"
    >
      {copied ? (
        <>
          <CheckCheck className="h-3 w-3 text-emerald-400" />
          <span className="text-emerald-400">Copied</span>
        </>
      ) : (
        <>
          <Copy className="h-3 w-3" />
          Copy
        </>
      )}
    </button>
  );
}

export default function SemanticQueryPanel({
  entity: entityProp = '',
  competitor: competitorProp = '',
  compact = false,
  showRunButton = true,
  showInputs = true,
  filterCategory,
}: SemanticQueryPanelProps) {
  const navigate = useNavigate();
  const [entity, setEntity] = useState(entityProp);
  const [competitor, setCompetitor] = useState(competitorProp);
  const [search, setSearch] = useState('');
  const [openCategories, setOpenCategories] = useState<Set<string>>(
    compact ? new Set() : new Set(SEMANTIC_QUERY_LIBRARY.map((c) => c.id)),
  );

  const toggleCategory = useCallback((id: string) => {
    setOpenCategories((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const runInAnswerPresence = useCallback(
    (resolvedQuery: string) => {
      // Navigate to answer presence with the query pre-filled via state
      navigate('/app/answer-presence', { state: { prefillQuery: resolvedQuery } });
    },
    [navigate],
  );

  const searchLower = search.toLowerCase();
  const displayCategories = SEMANTIC_QUERY_LIBRARY.filter((cat) =>
    filterCategory ? cat.id === filterCategory : true,
  );

  return (
    <div className="space-y-4">
      {/* Entity / Competitor inputs */}
      {showInputs && (
        <div className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:flex-row">
          <label className="flex-1">
            <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.16em] text-[#f4b860]/70">
              Your brand / URL
            </span>
            <TextInputWithPaste
              value={entity}
              onChange={(e) => setEntity(e.target.value)}
              placeholder="e.g. aivis.biz or AiVIS Cite Ledger"
              className="w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-sm text-white placeholder:text-white/30 focus:border-[#f4b860]/50 focus:outline-none"
            />
          </label>
          <label className="flex-1">
            <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.16em] text-white/40">
              Competitor (optional)
            </span>
            <TextInputWithPaste
              value={competitor}
              onChange={(e) => setCompetitor(e.target.value)}
              placeholder="e.g. Semrush, Ahrefs"
              className="w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-sm text-white placeholder:text-white/30 focus:border-white/30 focus:outline-none"
            />
          </label>
          <label className="flex-1 sm:max-w-[220px]">
            <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.16em] text-white/40">
              Filter templates
            </span>
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/30" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search…"
                className="w-full rounded-lg border border-white/15 bg-black/30 py-2 pl-8 pr-3 text-sm text-white placeholder:text-white/30 focus:border-white/30 focus:outline-none"
              />
            </div>
          </label>
        </div>
      )}

      <p className="text-xs text-white/40">
        25 semantic search operators aligned to the 4-layer citation model: Presence · Persistence · Displacement · Decay.
        Resolve <code className="rounded bg-white/10 px-1">[ENTITY]</code> and{' '}
        <code className="rounded bg-white/10 px-1">[COMPETITOR]</code> tokens by filling the fields above.
        Run directly in Perplexity, ChatGPT, Claude, or Google, or fire them through Answer Presence.
      </p>

      {displayCategories.map((cat) => {
        const isOpen = openCategories.has(cat.id);
        const filtered = cat.templates.filter(
          (t) =>
            !searchLower ||
            t.query.toLowerCase().includes(searchLower) ||
            t.purpose.toLowerCase().includes(searchLower),
        );
        if (searchLower && filtered.length === 0) return null;

        return (
          <section
            key={cat.id}
            className={`overflow-hidden rounded-2xl border ${cat.accentClass}`}
          >
            {/* Category header */}
            <button
              type="button"
              onClick={() => toggleCategory(cat.id)}
              className="flex w-full items-center justify-between px-4 py-3 text-left"
            >
              <div>
                <span
                  className="text-sm font-semibold"
                  style={{ color: cat.color }}
                >
                  {cat.label}
                </span>
                <p className="mt-0.5 text-xs text-white/50">{cat.subtitle}</p>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] text-white/50">
                  {filtered.length} templates
                </span>
                {isOpen ? (
                  <ChevronUp className="h-4 w-4 text-white/40" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-white/40" />
                )}
              </div>
            </button>

            {/* Template rows */}
            {isOpen && (
              <div className="divide-y divide-white/5 border-t border-white/10">
                {(searchLower ? filtered : cat.templates).map((tmpl) => {
                  const resolved = resolveTemplate(tmpl.query, entity, competitor);
                  const hasUnresolved = resolved.includes('[');
                  return (
                    <div
                      key={tmpl.id}
                      className="group flex flex-col gap-2 px-4 py-3 transition-colors hover:bg-white/[0.03] sm:flex-row sm:items-start sm:justify-between"
                    >
                      <div className="min-w-0 flex-1">
                        <p
                          className={`text-sm leading-relaxed ${hasUnresolved ? 'text-white/60' : 'text-white/90'}`}
                        >
                          {resolved}
                        </p>
                        <p className="mt-1 text-xs text-white/45">{tmpl.purpose}</p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          <LayerBadge layer={tmpl.layer} />
                          {tmpl.requiresCompetitor && (
                            <span className="rounded-full border border-white/15 px-2 py-0.5 text-[10px] text-white/40">
                              needs competitor
                            </span>
                          )}
                          {hasUnresolved && (
                            <span className="rounded-full border border-amber-400/30 px-2 py-0.5 text-[10px] text-amber-400/70">
                              fill fields above
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Actions */}
                      <div className="flex flex-shrink-0 items-center gap-2 sm:mt-0.5">
                        <CopyButton text={resolved} />
                        {showRunButton && (
                          <button
                            type="button"
                            onClick={() => runInAnswerPresence(resolved)}
                            title="Run this query in Answer Presence"
                            className="flex items-center gap-1 rounded-lg border border-[#f4b860]/25 bg-[#f4b860]/10 px-2 py-1 text-[11px] font-semibold text-[#f4b860] transition-colors hover:bg-[#f4b860]/20"
                          >
                            <PlayCircle className="h-3 w-3" />
                            Run
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}

      {/* Pro tip */}
      <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-white/40">Pro tip</p>
        <p className="mt-1 text-sm text-white/65">
          Pair these operators with your <strong className="text-white/85">BRAG evidence trail</strong> —
          run a semantic discovery query first, then log the citing source as a BRAG record. Each
          run through Answer Presence auto-generates a BRAG evidence ID so you can track persistence
          and decay over time.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <a
            href="/app/answer-presence"
            className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-3 py-1.5 text-xs text-white/65 transition-colors hover:border-[#f4b860]/40 hover:text-[#f4b860]"
          >
            <PlayCircle className="h-3.5 w-3.5" />
            Answer Presence scan
          </a>
          <a
            href="/app/llm-tracker"
            className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-3 py-1.5 text-xs text-white/65 transition-colors hover:border-[#f4b860]/40 hover:text-[#f4b860]"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Live LLM Tracker
          </a>
          <a
            href="/app/aloe/gaps"
            className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-3 py-1.5 text-xs text-white/65 transition-colors hover:border-[#f4b860]/40 hover:text-[#f4b860]"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Citation Gaps
          </a>
        </div>
      </div>
    </div>
  );
}

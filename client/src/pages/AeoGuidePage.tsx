import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BarChart2,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Code2,
  ExternalLink,
  FileSearch,
  Gauge,
  Globe,
  Link2,
  ListChecks,
  Search,
  Shield,
  Sparkles,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import {
  buildArticleSchema,
  buildBreadcrumbSchema,
  buildFaqSchema,
  buildSharedProductSchema,
  buildWebPageSchema,
} from '../lib/seoSchema.js';

// ─── Types ────────────────────────────────────────────────────────────────────

interface Strategy {
  rank: number;
  title: string;
  icon: React.ElementType;
  impact: 'critical' | 'high' | 'medium';
  summary: string;
  tactics: string[];
}

interface FaqItem {
  question: string;
  answer: string;
}

// ─── Data ─────────────────────────────────────────────────────────────────────

const STRATEGIES: Strategy[] = [
  {
    rank: 1,
    title: 'Audit Your Current AI Visibility',
    icon: FileSearch,
    impact: 'critical',
    summary:
      'Before optimizing, measure where you stand. Test your brand and core topics across ChatGPT, Perplexity, Claude, and Google AI Overviews. Identify gaps: missing citations, inaccurate mentions, and competitors dominating answers you should own.',
    tactics: [
      'Run a full CITE LEDGER audit on your homepage and top landing pages',
      'Test 10–20 real conversational queries about your brand and topics',
      'Map which competitors appear when you should — this is your displacement gap',
      'Baseline your Citation Rate and Share of Voice before any changes',
    ],
  },
  {
    rank: 2,
    title: 'Write Structured, Extractable Content',
    icon: ListChecks,
    impact: 'critical',
    summary:
      'AI answer engines extract content by pattern. Pages that lead with direct answers, use question-style headings, and organize information into scannable blocks get cited more often than dense prose — regardless of word count.',
    tactics: [
      'Reframe H2/H3 headings as actual questions your users ask AI engines',
      'Start each section with a direct 1–2 sentence answer before expanding',
      'Use short paragraphs (2–4 sentences), tables, comparison charts, and TL;DR blocks',
      'Add a dedicated FAQ section with concise, verifiable answers',
      'Update high-value pages quarterly — AI systems favor fresh content',
    ],
  },
  {
    rank: 3,
    title: 'Build Technical Foundations',
    icon: Code2,
    impact: 'critical',
    summary:
      "Technical signals are the scaffolding AI uses to understand your content before it reads a word. JSON-LD schema, entity consistency, and crawlability aren't optional — they're hard blockers that cap your score if missing.",
    tactics: [
      'Add JSON-LD for FAQPage, HowTo, Product, Article, and Organization entities',
      'Ensure consistent entity naming across all pages (brand name, products, team)',
      'Verify AI crawlers (GPTBot, ClaudeBot, PerplexityBot) are allowed in robots.txt',
      'Consider adding llms.txt — a Markdown site map for LLM crawlers (low effort)',
      'Audit Core Web Vitals and Open Graph tags — slow, inaccessible pages are deprioritized',
    ],
  },
  {
    rank: 4,
    title: 'Earn Third-Party Authority Signals',
    icon: Shield,
    impact: 'high',
    summary:
      'AI systems trust external references 6.5× more than direct domain content. Getting mentioned in credible third-party sources — publications, directories, industry reports — is one of the highest-leverage moves in AEO.',
    tactics: [
      'Pursue mentions in industry publications, analyst reports, and credible directories',
      'Build an author profile with verifiable credentials on your most authoritative pages',
      'Support every claim with data, original research, or linkable evidence',
      'Create shareable primary research: surveys, benchmarks, studies',
      'Maintain consistent entity presence: Wikipedia, Wikidata, Crunchbase, LinkedIn',
    ],
  },
  {
    rank: 5,
    title: 'Align Content to Prompt Patterns',
    icon: Search,
    impact: 'high',
    summary:
      'Users ask AI engines conversational questions, not keyword strings. Understanding the exact phrasing patterns that surface (or miss) your brand lets you build content that directly intercepts those queries.',
    tactics: [
      'Research real queries using Reddit, Quora, and your own Prompt Intelligence data',
      'Build answer-complete content: comparisons, how-tos, step-by-step guides, case studies',
      'Create content that covers the full question arc — definition → process → examples → caveats',
      'Optimize for multi-format: text + video transcripts + structured summaries',
      'Map each piece of content to an intent type: definition, recommendation, comparison, how-to',
    ],
  },
  {
    rank: 6,
    title: 'Measure, Iterate, and Re-Audit',
    icon: TrendingUp,
    impact: 'medium',
    summary:
      'AEO is not a one-time project. Citation patterns shift as AI models update. Treating AEO as an ongoing measurement loop — audit, fix, re-scan, verify — is the only sustainable path to consistent AI visibility.',
    tactics: [
      'Track Citation Rate, Share of Voice, and Citation Depth monthly',
      'Re-scan pages within 2 weeks of content changes to measure lift',
      'Monitor competitor citation share alongside your own',
      'Use AiVIS.biz for pre-citation readiness scoring; OtterlyAI or Omnia for live monitoring',
      'Run Prompt Intelligence analysis quarterly to catch new query patterns',
    ],
  },
];

const METRICS = [
  {
    label: 'Citation Rate',
    desc: 'Percentage of relevant queries where your site is cited',
    icon: BarChart2,
    color: 'text-cyan-400',
  },
  {
    label: 'Share of Voice',
    desc: 'Your citation share vs. competitors on a given topic or query cluster',
    icon: Gauge,
    color: 'text-violet-400',
  },
  {
    label: 'Citation Depth',
    desc: 'How much of the cited material is accurate, detailed, and attributed correctly',
    icon: BookOpen,
    color: 'text-emerald-400',
  },
  {
    label: 'Visibility Score',
    desc: "AiVIS.biz's 0-100 composite pre-citation readiness score across 10 weighted families",
    icon: Sparkles,
    color: 'text-[#f4b860]',
  },
];

const AEO_VS_SEO = [
  {
    dim: 'Primary goal',
    seo: 'Rank pages in search results',
    aeo: 'Get cited in AI-generated answers',
  },
  {
    dim: 'Content style',
    seo: 'Comprehensive, keyword-rich long-form',
    aeo: 'Extractable, answer-first blocks',
  },
  {
    dim: 'Success metric',
    seo: 'Rankings, click-through rate, traffic',
    aeo: 'Citation Rate, Share of Voice, Citation Depth',
  },
  {
    dim: 'Signals',
    seo: 'Backlinks, keyword density, page authority',
    aeo: 'Entity clarity, schema, E-E-A-T, extractability',
  },
  {
    dim: 'Zero-click risk',
    seo: 'Traffic lost when SERP answers inline',
    aeo: 'Citation gained — your content IS the answer',
  },
  {
    dim: 'Technical overlap',
    seo: 'Crawlability, Core Web Vitals, schema',
    aeo: 'Same — both require strong technical foundations',
  },
];

const STACK = [
  {
    tool: 'AiVIS.biz (AVCL)',
    role: 'Pre-citation readiness layer',
    detail:
      'CITE LEDGER scoring, BRAG evidence chain, Prompt Intelligence gap analysis, Score Fix roadmap',
    primary: true,
  },
  {
    tool: 'OtterlyAI',
    role: 'Live citation monitoring',
    detail: 'Prompt-level tracking across AI engines, affordable tier for regular teams',
    primary: false,
  },
  {
    tool: 'Omnia',
    role: 'Competitive intelligence',
    detail: 'Actionable content briefs and competitive citation share analysis',
    primary: false,
  },
];

const FAQ: FaqItem[] = [
  {
    question: 'What exactly is Answer Engine Optimization (AEO)?',
    answer:
      'AEO is the practice of structuring your content, technical signals, and authority so AI-powered answer engines — ChatGPT, Perplexity, Google AI Overviews, Claude, Gemini — discover, trust, extract, and cite your material in generated responses. It differs from SEO in that the goal is not a ranking position but a direct citation inside an AI answer, often in a zero-click environment.',
  },
  {
    question: 'How is AEO different from SEO?',
    answer:
      'SEO optimizes for ranking pages in search engine results pages (SERPs) and driving click-through traffic. AEO optimizes for being referenced inside AI-generated answers, which often involve no click at all. The content styles differ too: SEO favors comprehensive, keyword-rich long-form content; AEO prioritizes extractable, answer-first blocks with clear headings, short paragraphs, tables, and FAQ structures. Strong technical SEO (crawlability, schema, speed) supports both goals.',
  },
  {
    question: 'What results can I expect from AEO?',
    answer:
      'Well-executed AEO can yield 2–5× increases in citations across major AI engines. The timeline varies: technical fixes (schema, entity clarity) can show measurable changes within 2–4 weeks of re-indexing. Content restructuring typically shows improvement within 4–8 weeks. Authority-building signals (third-party mentions, external citations) have longer lead times of 2–6 months.',
  },
  {
    question: 'Which AI platforms does AEO target?',
    answer:
      'The four primary surfaces are ChatGPT (OpenAI), Perplexity AI, Claude (Anthropic), and Google AI Overviews. Each has different extraction thresholds and citation criteria. Well-structured, entity-clear, evidence-rich content tends to perform across all four, so a platform-agnostic approach is preferred over over-optimizing for any single engine.',
  },
  {
    question: 'Do I need to allow AI bots in robots.txt?',
    answer:
      'Yes. If you block AI crawlers (GPTBot, ClaudeBot, PerplexityBot, PerplexityBot, GoogleBot-Extended) in your robots.txt, those platforms cannot index your content for citation. The default recommendation is to allow all major AI bots unless you have a specific legal or content protection reason to block them. Check your current robots.txt — many sites block these bots unintentionally through wildcard deny rules.',
  },
  {
    question: 'What is the visibility score?',
    answer:
      "The visibility score is AiVIS.biz's 0-100 composite pre-citation readiness score. It combines ten evidence-backed scoring families (avs-v3): Schema & Structured Data (18%), Entity & Heading Signals (14%), Authority & E-E-A-T (12%), Meta Tags & Open Graph (10%), Content Depth (10%), Crawlability & Bot Access (8%), Renderability & Page Speed (8%), Citation Signal Quality (8%), Indexability & Link Graph (6%), and Security & Trust Signals (6%). Hard-blocker caps apply when critical signals are missing.",
  },
  {
    question: 'How does AiVIS.biz fit into an AEO workflow?',
    answer:
      'AiVIS.biz (AiVIS Cite Ledger / AVCL) handles the pre-citation readiness layer: it scores your site with CITE LEDGER, surfaces prioritized fix recommendations backed by BRAG evidence, runs Prompt Intelligence gap analysis, and tracks improvement over successive scans. For live citation monitoring after the site is optimized, tools like OtterlyAI (prompt-level tracking) and Omnia (competitive briefs) complement AiVIS.biz. The recommended workflow is: fix the site with AiVIS.biz → monitor live performance with Otterly or Omnia.',
  },
];

// ─── Sub-components ──────────────────────────────────────────────────────────

function ImpactBadge({ impact }: { impact: Strategy['impact'] }) {
  const map = {
    critical: 'bg-red-500/10 text-red-300 border-red-500/25',
    high: 'bg-orange-500/10 text-orange-300 border-orange-500/25',
    medium: 'bg-amber-500/10 text-amber-300 border-amber-500/25',
  };
  return (
    <span
      className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-widest ${map[impact]}`}
    >
      {impact} impact
    </span>
  );
}

function StrategyCard({ s }: { s: Strategy }) {
  const [open, setOpen] = useState(false);
  const Icon = s.icon;
  return (
    <div className="rounded-2xl border border-white/8 bg-white/[0.03] overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-start gap-4 p-5 text-left"
        aria-expanded={open}
      >
        <div className="mt-0.5 shrink-0 flex items-center justify-center w-9 h-9 rounded-xl bg-[#f4b860]/10 border border-[#f4b860]/20">
          <Icon className="w-4 h-4 text-[#f4b860]" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="text-[10px] font-bold text-white/30 font-mono">0{s.rank}</span>
            <h3 className="text-base font-semibold text-white">{s.title}</h3>
            <ImpactBadge impact={s.impact} />
          </div>
          <p className={`text-sm text-white/60 leading-relaxed ${open ? '' : 'line-clamp-2'}`}>
            {s.summary}
          </p>
        </div>
        <ChevronDown
          className={`mt-1 w-4 h-4 text-white/30 shrink-0 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div className="border-t border-white/6 px-5 pb-5 pt-4">
          <p className="text-[10px] uppercase tracking-widest text-white/30 font-bold mb-3">
            Tactics
          </p>
          <ul className="space-y-2">
            {s.tactics.map((t, i) => (
              <li key={i} className="flex items-start gap-2.5 text-sm text-white/75">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                {t}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function FaqRow({ item }: { item: FaqItem }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-b border-white/6 last:border-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-start justify-between gap-4 py-4 text-left"
        aria-expanded={open}
      >
        <span className="text-sm font-medium text-white/85">{item.question}</span>
        <ChevronDown
          className={`w-4 h-4 text-white/30 shrink-0 mt-0.5 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open && <p className="pb-4 text-sm text-white/60 leading-relaxed">{item.answer}</p>}
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function AeoGuidePage() {
  usePageMeta({
    title: 'Answer Engine Optimization (AEO) Guide 2026 | AiVIS.biz',
    description:
      'The complete guide to AEO — Answer Engine Optimization. Learn how to get cited in ChatGPT, Perplexity, Claude, and Google AI Overviews. Includes 2026 strategies, metrics, and how to use AiVIS Cite Ledger.',
    path: '/aeo',
    structuredData: [
      buildWebPageSchema({
        path: '/aeo',
        name: 'Answer Engine Optimization (AEO) Guide 2026',
        description:
          'The complete 2026 guide to AEO — Answer Engine Optimization. Six prioritized strategies for getting cited in ChatGPT, Perplexity, Claude, and Google AI Overviews.',
      }),
      buildArticleSchema({
        title: 'Answer Engine Optimization (AEO) Guide 2026',
        description:
          'The complete 2026 guide to AEO. Six prioritized strategies, key metrics, and how to use AiVIS Cite Ledger to fix pre-citation readiness.',
        path: '/aeo',
        datePublished: '2026-01-01',
        keywords: [
          'AEO',
          'answer engine optimization',
          'AI citation',
          'CITE LEDGER',
          'AI visibility',
          'ChatGPT SEO',
          'Perplexity SEO',
        ],
        mentions: [
          { name: 'AiVIS Cite Ledger', url: 'https://aivis.biz' },
          { name: 'Answer Engine Optimization' },
        ],
      }),
      buildFaqSchema(FAQ, { path: '/aeo' }),
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'AEO Guide', path: '/aeo' },
      ]),
      buildSharedProductSchema(),
    ],
  });

  return (
    <div className="text-white">
      <main className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8 space-y-16">
        {/* ── Hero ────────────────────────────────────────────────────────── */}
        <header className="rounded-[28px] border border-white/10 bg-[linear-gradient(135deg,rgba(244,184,96,0.15),rgba(15,15,15,0.97)_50%)] p-8 sm:p-10">
          <p className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-[#f4b860]">
            2026 Field Guide
          </p>
          <h1 className="text-3xl font-semibold sm:text-4xl leading-tight">
            Answer Engine Optimization
            <span className="block text-white/45 text-2xl sm:text-3xl font-normal mt-1">
              The Complete AEO Guide
            </span>
          </h1>
          <p className="mt-4 text-white/70 text-lg leading-relaxed max-w-2xl">
            AEO is the practice of structuring your content and signals so AI answer engines —
            ChatGPT, Perplexity, Google AI Overviews, Claude, Gemini — discover, trust, and{' '}
            <strong className="text-white font-semibold">cite</strong> your material in generated
            responses.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              to="/scan"
              className="inline-flex items-center gap-2 rounded-xl bg-[#f4b860] px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-[#f4b860]/90 transition"
            >
              <Zap className="w-4 h-4" /> Free AEO Audit
            </Link>
            <Link
              to="/methodology"
              className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-5 py-2.5 text-sm font-medium text-white hover:bg-white/10 transition"
            >
              CITE LEDGER Methodology <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </header>

        {/* ── Key stat ──────────────────────────────────────────────────── */}
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-2xl border border-white/8 bg-white/[0.03] p-5 text-center">
            <p className="text-3xl font-bold text-[#f4b860]">6.5×</p>
            <p className="mt-1 text-sm text-white/55">
              AI cites external references more than direct domain content
            </p>
          </div>
          <div className="rounded-2xl border border-white/8 bg-white/[0.03] p-5 text-center">
            <p className="text-3xl font-bold text-emerald-400">2–5×</p>
            <p className="mt-1 text-sm text-white/55">Citation increase from well-executed AEO</p>
          </div>
          <div className="rounded-2xl border border-white/8 bg-white/[0.03] p-5 text-center">
            <p className="text-3xl font-bold text-white">4</p>
            <p className="mt-1 text-sm text-white/55">
              Major AI answer surfaces: ChatGPT, Perplexity, Claude, Google AIO
            </p>
          </div>
        </section>

        {/* ── AEO vs SEO table ──────────────────────────────────────────── */}
        <section>
          <h2 className="text-2xl font-semibold mb-2">AEO vs. SEO</h2>
          <p className="text-white/55 text-sm mb-6">
            Both disciplines share technical foundations but diverge sharply in goal and content
            strategy.
          </p>
          <div className="overflow-x-auto rounded-2xl border border-white/8">
            <table className="min-w-full text-sm">
              <thead className="border-b border-white/8 bg-white/[0.02]">
                <tr>
                  <th className="py-3 pl-5 pr-4 text-left text-[10px] font-bold uppercase tracking-widest text-white/35">
                    Dimension
                  </th>
                  <th className="py-3 pr-4 text-left text-[10px] font-bold uppercase tracking-widest text-white/35">
                    Traditional SEO
                  </th>
                  <th className="py-3 pr-5 text-left text-[10px] font-bold uppercase tracking-widest text-[#f4b860]">
                    AEO
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {AEO_VS_SEO.map((row) => (
                  <tr key={row.dim} className="hover:bg-white/[0.02] transition-colors">
                    <td className="py-3 pl-5 pr-4 font-medium text-white/70 whitespace-nowrap">
                      {row.dim}
                    </td>
                    <td className="py-3 pr-4 text-white/50">{row.seo}</td>
                    <td className="py-3 pr-5 text-white/85">{row.aeo}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* ── Strategies ───────────────────────────────────────────────── */}
        <section>
          <h2 className="text-2xl font-semibold mb-2">6 Core AEO Strategies</h2>
          <p className="text-white/55 text-sm mb-6">
            Ordered by impact. Strategies 1–3 are critical foundations; 4–6 are compounding
            accelerants.
          </p>
          <div className="space-y-3">
            {STRATEGIES.map((s) => (
              <StrategyCard key={s.rank} s={s} />
            ))}
          </div>
        </section>

        {/* ── Metrics ──────────────────────────────────────────────────── */}
        <section>
          <h2 className="text-2xl font-semibold mb-2">AEO Metrics to Track</h2>
          <p className="text-white/55 text-sm mb-6">
            Unlike SEO where rankings are the north star, AEO uses citation-specific signals.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {METRICS.map((m) => {
              const Icon = m.icon;
              return (
                <div
                  key={m.label}
                  className="rounded-2xl border border-white/8 bg-white/[0.03] p-5"
                >
                  <div className="flex items-center gap-2.5 mb-2">
                    <Icon className={`w-4 h-4 ${m.color}`} />
                    <p className="font-semibold text-white">{m.label}</p>
                  </div>
                  <p className="text-sm text-white/55 leading-relaxed">{m.desc}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* ── Tool Stack ───────────────────────────────────────────────── */}
        <section>
          <h2 className="text-2xl font-semibold mb-2">Recommended AEO Stack</h2>
          <p className="text-white/55 text-sm mb-6">
            Fix citation readiness first with AiVIS.biz, then monitor live performance.
          </p>
          <div className="space-y-3">
            {STACK.map((s) => (
              <div
                key={s.tool}
                className={`rounded-2xl border p-5 ${
                  s.primary
                    ? 'border-[#f4b860]/30 bg-[#f4b860]/5'
                    : 'border-white/8 bg-white/[0.02]'
                }`}
              >
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <p className="font-semibold text-white">{s.tool}</p>
                  {s.primary && (
                    <span className="rounded border border-[#f4b860]/30 bg-[#f4b860]/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-widest text-[#f4b860]">
                      Start here
                    </span>
                  )}
                  <span className="text-xs text-white/40">{s.role}</span>
                </div>
                <p className="text-sm text-white/60">{s.detail}</p>
              </div>
            ))}
          </div>
          <p className="mt-4 text-sm text-white/40">
            Workflow:{' '}
            <span className="text-white/70">
              Fix the site with AiVIS.biz → monitor live performance with Otterly / Omnia
            </span>
          </p>
        </section>

        {/* ── Key principle ─────────────────────────────────────────────── */}
        <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-6 sm:p-8">
          <Sparkles className="w-5 h-5 text-[#f4b860] mb-3" />
          <blockquote className="text-lg sm:text-xl font-medium text-white/85 leading-relaxed">
            "Human-value-first content that happens to be machine-extractable — not gaming systems."
          </blockquote>
          <p className="mt-3 text-sm text-white/45">
            The sites that win at AEO create content that is genuinely useful to humans, structured
            so both people and machines can extract value easily. There is no shortcut that outlasts
            the next model update.
          </p>
        </section>

        {/* ── FAQ ─────────────────────────────────────────────────────── */}
        <section>
          <h2 className="text-2xl font-semibold mb-6">Frequently Asked Questions</h2>
          <div className="rounded-2xl border border-white/8 bg-white/[0.02] px-5">
            {FAQ.map((item) => (
              <FaqRow key={item.question} item={item} />
            ))}
          </div>
        </section>

        {/* ── CTA ─────────────────────────────────────────────────────── */}
        <section className="rounded-[28px] border border-[#f4b860]/20 bg-[linear-gradient(135deg,rgba(244,184,96,0.08),rgba(15,15,15,0.95)_60%)] p-8 sm:p-10 text-center">
          <h2 className="text-2xl font-semibold mb-3">Ready to improve your AEO score?</h2>
          <p className="text-white/60 text-sm max-w-xl mx-auto mb-6">
            AiVIS.biz runs a full CITE LEDGER audit, surfaces citation blockers with evidence, and
            maps each finding to a prioritized fix. Free scan — no card required.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Link
              to="/scan"
              className="inline-flex items-center gap-2 rounded-xl bg-[#f4b860] px-6 py-3 text-sm font-semibold text-slate-950 hover:bg-[#f4b860]/90 transition"
            >
              <Zap className="w-4 h-4" /> Free AEO Audit — aivis.biz
            </Link>
            <Link
              to="/pricing"
              className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-6 py-3 text-sm font-medium text-white hover:bg-white/10 transition"
            >
              View plans <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </section>

        {/* ── Footer links ─────────────────────────────────────────────── */}
        <nav aria-label="Related pages" className="flex flex-wrap gap-3 text-sm">
          <Link
            to="/methodology"
            className="inline-flex items-center gap-1 text-white/40 hover:text-white/70 transition"
          >
            <Link2 className="w-3.5 h-3.5" /> CITE LEDGER Methodology
          </Link>
          <Link
            to="/what-is-aeo"
            className="inline-flex items-center gap-1 text-white/40 hover:text-white/70 transition"
          >
            <Globe className="w-3.5 h-3.5" /> What is AEO?
          </Link>
          <Link
            to="/aeo-playbook-2026"
            className="inline-flex items-center gap-1 text-white/40 hover:text-white/70 transition"
          >
            <BookOpen className="w-3.5 h-3.5" /> AEO Playbook 2026
          </Link>
          <Link
            to="/score-fix"
            className="inline-flex items-center gap-1 text-white/40 hover:text-white/70 transition"
          >
            <Sparkles className="w-3.5 h-3.5" /> Score Fix Advisor
          </Link>
          <a
            href="https://aivis.biz"
            className="inline-flex items-center gap-1 text-white/40 hover:text-white/70 transition"
          >
            <ExternalLink className="w-3.5 h-3.5" /> AiVIS.biz
          </a>
        </nav>
      </main>
    </div>
  );
}

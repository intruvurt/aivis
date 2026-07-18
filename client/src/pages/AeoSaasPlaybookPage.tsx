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
  GitBranch,
  Globe,
  Layers,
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

// ─── Data ─────────────────────────────────────────────────────────────────────

const PHASES = [
  {
    num: '00',
    label: 'Week 1',
    title: 'Baseline Assessment',
    icon: FileSearch,
    color: 'text-slate-400',
    border: 'border-slate-500/20',
    bg: 'bg-slate-500/5',
    deliverables: [
      'Run CITE LEDGER audits on: homepage, pricing, docs, comparison posts, feature pages',
      'Build a Tech/SaaS prompt library (50+ queries — see starter pack below)',
      'Measure baseline SoV across ChatGPT, Perplexity, Claude, Gemini',
      'Benchmark competitor citation rates via OtterlyAI or Omnia',
    ],
    prompts: [
      '"Compare [YourTool] vs [Competitors] for [use case]"',
      '"How to integrate [YourProduct] with [popular stack]"',
      '"Best [category] for enterprise / self-hosted / open-source in 2026"',
      '"[YourTool] pricing and limits vs [Competitor]"',
      '"[YourTool] API rate limits and authentication"',
    ],
  },
  {
    num: '01',
    label: 'Weeks 1–3',
    title: 'Technical Foundations',
    icon: Code2,
    color: 'text-sky-400',
    border: 'border-sky-500/20',
    bg: 'bg-sky-500/5',
    deliverables: [
      'JSON-LD: SoftwareApplication, TechArticle, APIReference, HowTo, FAQPage, Dataset schemas',
      'Organization + Product schema with version history, GitHub links, official docs URL',
      'robots.txt: allow GPTBot, ClaudeBot, PerplexityBot, GoogleBot-Extended',
      'Publish llms.txt pointing to changelog, comparison tables, integration guides, benchmarks',
      'Author bios with GitHub/LinkedIn + benchmark methodology disclosures',
      'Fast docs loading, excellent mobile code readability, dark mode support',
    ],
    prompts: [],
  },
  {
    num: '02',
    label: 'Weeks 2–6',
    title: 'Content Optimization',
    icon: ListChecks,
    color: 'text-[#f4b860]',
    border: 'border-[#f4b860]/20',
    bg: 'bg-[#f4b860]/5',
    deliverables: [
      'Answer-first + depth: recommendation → architecture → benchmarks → code examples',
      '3–5 "2026 Buyer\'s Guide" comparison pages with performance/pricing/limits/security tables',
      'Developer integration tutorials, migration guides, API reference with real code samples',
      'Visible changelog + "Last updated" dates; update benchmark results each quarter',
      'Include limitations and "what didn\'t work" sections — authentic content that earns Reddit citations',
      'Multi-format: written guide + video transcript + GitHub repo + interactive demo',
    ],
    prompts: [
      '"RAG performance benchmarks on [model] with [context window]"',
      '"Self-hosted vs cloud for [YourCategory]: privacy, cost, performance"',
      '"Step-by-step integration: [YourProduct] + [Vercel / Supabase / Clerk / etc.]"',
    ],
  },
  {
    num: '03',
    label: 'Ongoing',
    title: 'Authority & Off-Site Signals',
    icon: Shield,
    color: 'text-emerald-400',
    border: 'border-emerald-500/20',
    bg: 'bg-emerald-500/5',
    deliverables: [
      'Earn mentions: Hacker News, Reddit (r/MachineLearning, r/selfhosted, r/SaaS), GitHub discussions',
      'Industry newsletters: The Batch, TLDR Tech, Latent Space, The Pragmatic Engineer',
      'Publish original benchmarks or datasets that earn organic external citations',
      'Contribute to open-source — referenced repositories build entity authority',
      'Consistent entity signals: GitHub, Product Hunt, G2, Capterra, Stack Overflow',
      'Encourage community case studies and user-generated benchmarks',
    ],
    prompts: [],
  },
  {
    num: '04',
    label: 'Weekly / Monthly',
    title: 'Measurement & Iteration',
    icon: TrendingUp,
    color: 'text-violet-400',
    border: 'border-violet-500/20',
    bg: 'bg-violet-500/5',
    deliverables: [
      'Track: CITE LEDGER trend, SoV on comparison prompts, citation depth (code/benchmarks cited)',
      'Monitor top cited pages: docs vs. blog vs. pricing',
      'Loop: audit → Prompt Intelligence gaps → publish/update → re-measure SoV',
      'Use frequent integration questions to inform product roadmap',
      'Google Search Console + PostHog for traffic↔citation correlation',
    ],
    prompts: [],
  },
];

const GLIDEPATH = [
  {
    week: '1',
    focus: 'Baseline',
    deliverable: 'Audits + tech prompt library',
    target: 'Baseline SoV documented',
  },
  {
    week: '2–3',
    focus: 'Technical',
    deliverable: 'Schema, llms.txt, entity markup',
    target: '+25–45 CITE LEDGER pts',
  },
  {
    week: '4–6',
    focus: 'Content',
    deliverable: '3–5 comparison / benchmark guides',
    target: '3× citations on target prompts',
  },
  {
    week: '7–8',
    focus: 'Authority',
    deliverable: 'Community + earned mentions campaign',
    target: 'SoV lift in core category',
  },
  {
    week: '9–12',
    focus: 'Scale & Iterate',
    deliverable: 'Re-audits + changelog-driven updates',
    target: '35%+ Citation SoV',
  },
];

const SCHEMAS = [
  {
    name: 'SoftwareApplication',
    use: 'Main product page — version, pricing, operating system, features',
    priority: 'critical',
  },
  {
    name: 'TechArticle',
    use: 'Technical blog posts, tutorials, architecture guides',
    priority: 'critical',
  },
  { name: 'APIReference', use: 'API docs, endpoint pages, SDK reference', priority: 'high' },
  { name: 'HowTo', use: 'Step-by-step integration guides, setup tutorials', priority: 'high' },
  { name: 'FAQPage', use: 'Pricing FAQ, integration FAQ, limits & quotas Q&A', priority: 'high' },
  {
    name: 'Dataset',
    use: 'Benchmark results, performance comparisons, public datasets',
    priority: 'medium',
  },
  {
    name: 'BreadcrumbList',
    use: 'All docs + blog pages — enforces nav hierarchy for AI parsers',
    priority: 'medium',
  },
];

const PITFALLS = [
  {
    title: 'Over-optimizing for AI at the expense of DX',
    detail:
      "Developer experience comes first. Content that's genuinely useful to humans gets cited by AI. Gaming patterns that degrade readability do the opposite.",
  },
  {
    title: 'Outdated benchmarks or comparisons',
    detail:
      'Stale numbers are worse than no numbers — AI engines cross-reference dates. Add "Last tested: [date]" to every benchmark and update quarterly.',
  },
  {
    title: 'Ignoring self-hosted and open-source angles',
    detail:
      'Huge citation share lives in self-hosted queries. If your product has an open-source tier or can be self-hosted, create explicit content for that path.',
  },
  {
    title: 'Mock / demo data in the product UI',
    detail:
      'All visibility scores, citation metrics, and SoV numbers shown to users must be tenant-scoped real data. Demo values erode trust.',
  },
  {
    title: 'Missing llms.txt',
    detail:
      'Low effort, high leverage for technical docs-heavy sites. Point AI crawlers directly to your changelog, comparison tables, and benchmark pages.',
  },
];

const FAQ = [
  {
    question: 'Why is AEO more important for Tech/SaaS than other verticals?',
    answer:
      'Developers, CTOs, and technical buyers use AI answer engines as a primary research channel — often before visiting any website. Queries like "best vector database for production RAG" or "self-hosted Notion alternative in 2026" are answered directly by AI, with no click required. If your product is not cited, you are invisible to a high-intent buyer at the moment of decision.',
  },
  {
    question: 'Which schema types matter most for SaaS products?',
    answer:
      'SoftwareApplication and TechArticle are the two highest-impact schemas for SaaS. SoftwareApplication lets AI engines extract your product name, version, pricing tier, and operating system in a structured way. TechArticle signals that a page is a technical reference rather than a marketing page, which boosts extraction likelihood for tutorials and guides. Layer in APIReference, HowTo, and FAQPage on the appropriate pages.',
  },
  {
    question: 'What should a llms.txt file include for a SaaS product?',
    answer:
      'A llms.txt for SaaS should include: your product name and one-line description, a link to your changelog (with date of last update), links to your top comparison pages, links to integration guides for your most popular stack integrations, links to public benchmark results, and links to your pricing page with tier names and limits. Keep it in Markdown, under 5,000 tokens, and update it each release cycle.',
  },
  {
    question: 'How do I measure Citation Share of Voice for my SaaS category?',
    answer:
      'Build a prompt library of 20–50 category-defining queries (e.g., "best RAG platform 2026", "open-source LLM ops tool", "vector database for enterprise"). Run these queries manually across ChatGPT, Perplexity, Claude, and Gemini, recording which products are cited and in what position. Tools like OtterlyAI automate this at scale. Your SoV = (citations of your product) / (total citations in query set). A 30–55% SoV target is realistic for a well-optimized category leader.',
  },
  {
    question: 'What kind of comparison content performs best for technical AI citations?',
    answer:
      'Comparison content that includes: a direct recommendation in the first sentence, a structured table with objective criteria (performance, pricing, limits, security, self-hosting option), real benchmark numbers with methodology notes, honest assessment of limitations, and last-updated dates. Avoid vague "it depends" framing — AI engines extract concrete conclusions. Include code samples showing the integration so AI can cite the technical specifics.',
  },
  {
    question: 'How fast should I expect AEO results for a SaaS product?',
    answer:
      'Technical foundations (schema, entity markup, llms.txt) can produce measurable visibility score changes within 1-2 weeks. Content changes (comparison pages, integration guides) typically show citation lift in 4-8 weeks as AI crawlers re-index and update their retrieval pools. Authority signals (HN mentions, G2 reviews, community benchmarks) compound over 2-6 months. The 90-day glidepath in this playbook targets 35%+ Citation SoV by week 12 for a site starting with strong technical foundations.',
  },
];

// ─── Sub-components ──────────────────────────────────────────────────────────

function PhaseCard({ phase }: { phase: (typeof PHASES)[0] }) {
  const [open, setOpen] = useState(false);
  const Icon = phase.icon;
  return (
    <div className={`rounded-2xl border ${phase.border} ${phase.bg} overflow-hidden`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-start gap-4 p-5 text-left"
        aria-expanded={open}
      >
        <div className="shrink-0 text-center">
          <p className={`text-2xl font-bold font-mono ${phase.color} leading-none`}>{phase.num}</p>
          <p className="text-[9px] text-white/30 font-medium mt-1 whitespace-nowrap">
            {phase.label}
          </p>
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <Icon className={`w-4 h-4 ${phase.color} shrink-0`} />
            <h3 className="text-base font-semibold text-white">{phase.title}</h3>
          </div>
          <p className="text-xs text-white/45 line-clamp-1">{phase.deliverables[0]}</p>
        </div>
        <ChevronDown
          className={`w-4 h-4 text-white/25 shrink-0 mt-1 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div className="border-t border-white/6 px-5 pb-5 pt-4 space-y-4">
          <div>
            <p className="text-[9px] uppercase tracking-widest text-white/30 font-bold mb-2">
              Actions
            </p>
            <ul className="space-y-1.5">
              {phase.deliverables.map((d, i) => (
                <li key={i} className="flex items-start gap-2 text-sm text-white/70">
                  <CheckCircle2 className={`w-3.5 h-3.5 ${phase.color} shrink-0 mt-0.5`} />
                  {d}
                </li>
              ))}
            </ul>
          </div>
          {phase.prompts.length > 0 && (
            <div>
              <p className="text-[9px] uppercase tracking-widest text-white/30 font-bold mb-2">
                Example prompts to test
              </p>
              <ul className="space-y-1">
                {phase.prompts.map((p, i) => (
                  <li
                    key={i}
                    className="text-xs font-mono text-white/55 bg-white/[0.03] border border-white/6 rounded-lg px-3 py-1.5"
                  >
                    {p}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function PriorityBadge({ p }: { p: string }) {
  const map: Record<string, string> = {
    critical: 'bg-red-500/10 text-red-300 border-red-500/25',
    high: 'bg-orange-500/10 text-orange-300 border-orange-500/25',
    medium: 'bg-amber-500/10 text-amber-300 border-amber-500/25',
  };
  return (
    <span
      className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-widest ${map[p] ?? ''}`}
    >
      {p}
    </span>
  );
}

function FaqRow({ item }: { item: { question: string; answer: string } }) {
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
          className={`w-4 h-4 text-white/30 shrink-0 mt-0.5 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open && <p className="pb-4 text-sm text-white/60 leading-relaxed">{item.answer}</p>}
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function AeoSaasPlaybookPage() {
  usePageMeta({
    title: 'AEO Playbook for Tech & SaaS 2026 | AiVIS Cite Ledger',
    description:
      'The AEO playbook adapted for Tech and SaaS companies. Schema types, 90-day glidepath, comparison content strategy, llms.txt, and Citation Share of Voice targets for developer-first products.',
    path: '/aeo-saas',
    structuredData: [
      buildWebPageSchema({
        path: '/aeo-saas',
        name: 'AEO Playbook for Tech & SaaS 2026',
        description:
          'Answer Engine Optimization playbook for Tech and SaaS companies — schema, content, authority, and measurement strategies for developer-first products.',
      }),
      buildArticleSchema({
        title: 'AEO Playbook for Tech & SaaS 2026',
        description:
          'The AEO playbook for Tech/SaaS: 5-phase framework, 90-day glidepath, schema priority guide, and Citation SoV targets for developer-first products.',
        path: '/aeo-saas',
        datePublished: '2026-01-01',
        keywords: [
          'AEO',
          'SaaS AEO',
          'tech SEO',
          'developer marketing',
          'AI citation',
          'CITE LEDGER',
          'SaaS visibility',
          'llms.txt',
        ],
        mentions: [
          { name: 'AiVIS Cite Ledger', url: 'https://aivis.biz' },
          { name: 'Answer Engine Optimization' },
        ],
      }),
      buildFaqSchema(FAQ, { path: '/aeo-saas' }),
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'AEO Guide', path: '/aeo' },
        { name: 'Tech & SaaS Playbook', path: '/aeo-saas' },
      ]),
      buildSharedProductSchema(),
    ],
  });

  return (
    <div className="text-white">
      <main className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8 space-y-16">
        {/* ── Hero ────────────────────────────────────────────────────────── */}
        <header className="rounded-[28px] border border-white/10 bg-[linear-gradient(135deg,rgba(56,189,248,0.12),rgba(15,15,15,0.97)_50%)] p-8 sm:p-10">
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-sky-400">
              AEO Playbook
            </p>
            <span className="rounded border border-sky-500/25 bg-sky-500/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-widest text-sky-300">
              Tech & SaaS Edition
            </span>
            <span className="rounded border border-white/10 bg-white/5 px-2 py-0.5 text-[9px] font-bold uppercase tracking-widest text-white/40">
              2026
            </span>
          </div>
          <h1 className="text-3xl font-semibold sm:text-4xl leading-tight">
            AI Visibility for Tech & SaaS
          </h1>
          <p className="mt-4 text-white/70 text-lg leading-relaxed max-w-2xl">
            Developers, CTOs, and technical buyers use AI as a primary research tool. This playbook
            covers the exact AEO moves — schema, content format, community signals, and measurement
            — that move the needle for developer-first products.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              to="/scan"
              className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sky-400 transition"
            >
              <Zap className="w-4 h-4" /> Audit my docs + pricing
            </Link>
            <Link
              to="/aeo"
              className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-5 py-2.5 text-sm font-medium text-white hover:bg-white/10 transition"
            >
              General AEO guide <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </header>

        {/* ── Key numbers ──────────────────────────────────────────────────── */}
        <section className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {[
            {
              val: '3–6×',
              label: 'citation lift on high-intent technical prompts',
              color: 'text-sky-400',
            },
            {
              val: '30–55%',
              label: 'Citation SoV target in your core category',
              color: 'text-[#f4b860]',
            },
            {
              val: '+45pts',
              label: 'CITE LEDGER gain from technical foundations alone',
              color: 'text-emerald-400',
            },
            {
              val: '12 wks',
              label: '90-day glidepath to category-leader citation share',
              color: 'text-violet-400',
            },
          ].map((s) => (
            <div
              key={s.val}
              className="rounded-2xl border border-white/8 bg-white/[0.03] p-4 text-center"
            >
              <p className={`text-2xl font-bold ${s.color}`}>{s.val}</p>
              <p className="mt-1 text-xs text-white/45 leading-snug">{s.label}</p>
            </div>
          ))}
        </section>

        {/* ── Phases ──────────────────────────────────────────────────────── */}
        <section>
          <h2 className="text-2xl font-semibold mb-2">5-Phase Framework</h2>
          <p className="text-white/55 text-sm mb-6">
            Click any phase to expand actions and example prompts.
          </p>
          <div className="space-y-3">
            {PHASES.map((p) => (
              <PhaseCard key={p.num} phase={p} />
            ))}
          </div>
        </section>

        {/* ── 90-day table ─────────────────────────────────────────────────── */}
        <section>
          <h2 className="text-2xl font-semibold mb-2">90-Day Glidepath</h2>
          <p className="text-white/55 text-sm mb-6">
            Sequenced execution plan with concrete deliverables and measurable targets per phase.
          </p>
          <div className="overflow-x-auto rounded-2xl border border-white/8">
            <table className="min-w-full text-sm">
              <thead className="border-b border-white/8 bg-white/[0.02]">
                <tr>
                  {['Week', 'Focus', 'Key Deliverables', 'Target Improvement'].map((h) => (
                    <th
                      key={h}
                      className="py-3 pl-4 pr-3 text-left text-[9px] font-bold uppercase tracking-widest text-white/35"
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {GLIDEPATH.map((row) => (
                  <tr key={row.week} className="hover:bg-white/[0.02] transition-colors">
                    <td className="py-3 pl-4 pr-3 font-mono text-xs text-white/50 whitespace-nowrap">
                      {row.week}
                    </td>
                    <td className="py-3 pr-3 font-medium text-white/80 whitespace-nowrap">
                      {row.focus}
                    </td>
                    <td className="py-3 pr-3 text-white/60">{row.deliverable}</td>
                    <td className="py-3 pr-4 text-sky-400 font-medium whitespace-nowrap">
                      {row.target}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* ── Schema priority guide ────────────────────────────────────────── */}
        <section>
          <h2 className="text-2xl font-semibold mb-2">Schema Priority Guide</h2>
          <p className="text-white/55 text-sm mb-6">
            Schema & Structured Data carries 18% of the visibility score, the highest single weight.
            Implement in this order.
          </p>
          <div className="space-y-2">
            {SCHEMAS.map((s) => (
              <div
                key={s.name}
                className="flex items-start gap-3 rounded-xl border border-white/8 bg-white/[0.02] px-4 py-3"
              >
                <code className="shrink-0 text-xs font-mono text-sky-300 bg-sky-500/10 border border-sky-500/20 rounded px-1.5 py-0.5 mt-0.5">
                  {s.name}
                </code>
                <p className="flex-1 text-sm text-white/65">{s.use}</p>
                <PriorityBadge p={s.priority} />
              </div>
            ))}
          </div>
        </section>

        {/* ── llms.txt callout ─────────────────────────────────────────────── */}
        <section className="rounded-2xl border border-sky-500/20 bg-sky-500/5 p-6 sm:p-8">
          <div className="flex items-start gap-3">
            <GitBranch className="w-5 h-5 text-sky-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-lg font-semibold text-white mb-2">Quick Win: Publish llms.txt</h2>
              <p className="text-sm text-white/65 mb-4 leading-relaxed">
                An{' '}
                <code className="font-mono text-sky-300 text-xs bg-sky-500/10 px-1 rounded">
                  llms.txt
                </code>{' '}
                file is a Markdown document at{' '}
                <code className="font-mono text-sky-300 text-xs bg-sky-500/10 px-1 rounded">
                  yoursite.com/llms.txt
                </code>{' '}
                that acts as an AI-friendly sitemap pointing crawlers to your most authoritative
                content. For Tech/SaaS, include: product name + one-liner, changelog URL, comparison
                pages, integration guides, benchmark results, pricing page with tier names/limits.
                Keep it under 5,000 tokens and update each release cycle.
              </p>
              <div className="rounded-lg border border-white/8 bg-black/30 p-3 font-mono text-xs text-white/55 whitespace-pre-wrap">
                {`# YourProduct

> AI-first [category] for [audience]. [One sentence value prop].

## Key Pages
- [Homepage](https://yoursite.com): Product overview and positioning
- [Pricing](https://yoursite.com/pricing): Tier names, limits, enterprise options
- [Changelog](https://yoursite.com/changelog): Latest updates (last: YYYY-MM-DD)

## Comparisons
- [YourProduct vs Competitor A](https://yoursite.com/vs/competitor-a)
- [YourProduct vs Competitor B](https://yoursite.com/vs/competitor-b)

## Developer Guides
- [Getting Started](https://yoursite.com/docs/getting-started)
- [API Reference](https://yoursite.com/docs/api)
- [Integration: Vercel](https://yoursite.com/docs/vercel)

## Benchmarks
- [Performance Benchmarks 2026](https://yoursite.com/benchmarks)`}
              </div>
            </div>
          </div>
        </section>

        {/* ── Common pitfalls ─────────────────────────────────────────────── */}
        <section>
          <h2 className="text-2xl font-semibold mb-6">Common Pitfalls</h2>
          <div className="space-y-3">
            {PITFALLS.map((p) => (
              <div key={p.title} className="rounded-xl border border-rose-500/15 bg-rose-500/5 p-4">
                <p className="text-sm font-semibold text-rose-300 mb-1">✗ {p.title}</p>
                <p className="text-sm text-white/60 leading-relaxed">{p.detail}</p>
              </div>
            ))}
          </div>
        </section>

        {/* ── Tool stack ──────────────────────────────────────────────────── */}
        <section>
          <h2 className="text-2xl font-semibold mb-6">Recommended Stack</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {[
              {
                tool: 'AiVIS.biz',
                role: 'CITE LEDGER scoring + Prompt Intelligence',
                note: 'Start here — fix readiness before monitoring',
                primary: true,
                icon: Sparkles,
              },
              {
                tool: 'OtterlyAI',
                role: 'Live prompt-level SoV tracking',
                note: 'Affordable tier for regular SoV monitoring',
                primary: false,
                icon: Search,
              },
              {
                tool: 'Omnia',
                role: 'Competitive citation briefs',
                note: 'Actionable content gaps vs. competitors',
                primary: false,
                icon: BarChart2,
              },
            ].map((s) => {
              const Icon = s.icon;
              return (
                <div
                  key={s.tool}
                  className={`rounded-2xl border p-4 ${s.primary ? 'border-[#f4b860]/25 bg-[#f4b860]/5' : 'border-white/8 bg-white/[0.02]'}`}
                >
                  <div className="flex items-center gap-2 mb-1">
                    <Icon className={`w-4 h-4 ${s.primary ? 'text-[#f4b860]' : 'text-white/40'}`} />
                    <p className="font-semibold text-white text-sm">{s.tool}</p>
                    {s.primary && (
                      <span className="text-[8px] font-bold uppercase tracking-widest text-[#f4b860] border border-[#f4b860]/30 bg-[#f4b860]/10 rounded px-1 py-0.5">
                        Start here
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-white/55 mb-1">{s.role}</p>
                  <p className="text-[11px] text-white/35">{s.note}</p>
                </div>
              );
            })}
          </div>
          <p className="mt-4 text-sm text-white/35">
            Also layer in: Google Search Console + PostHog / Mixpanel for traffic↔citation
            correlation
          </p>
        </section>

        {/* ── FAQ ─────────────────────────────────────────────────────────── */}
        <section>
          <h2 className="text-2xl font-semibold mb-6">
            Tech & SaaS AEO: Frequently Asked Questions
          </h2>
          <div className="rounded-2xl border border-white/8 bg-white/[0.02] px-5">
            {FAQ.map((item) => (
              <FaqRow key={item.question} item={item} />
            ))}
          </div>
        </section>

        {/* ── CTA ─────────────────────────────────────────────────────────── */}
        <section className="rounded-[28px] border border-sky-500/20 bg-[linear-gradient(135deg,rgba(56,189,248,0.06),rgba(15,15,15,0.96)_60%)] p-8 sm:p-10 text-center">
          <Layers className="w-6 h-6 text-sky-400 mx-auto mb-3" />
          <h2 className="text-2xl font-semibold mb-3">Start with docs and pricing</h2>
          <p className="text-white/60 text-sm max-w-xl mx-auto mb-6">
            For Tech/SaaS, docs and pricing pages are the highest-leverage AEO targets — technical
            buyers search "how to integrate" and "pricing vs competitor" before anything else. Run a
            CITE LEDGER scan on those two pages first.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Link
              to="/scan"
              className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-6 py-3 text-sm font-semibold text-white hover:bg-sky-400 transition"
            >
              <Zap className="w-4 h-4" /> Scan my docs page — free
            </Link>
            <Link
              to="/app/prompt-intelligence"
              className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-6 py-3 text-sm font-medium text-white hover:bg-white/10 transition"
            >
              <Search className="w-4 h-4" /> Prompt Intelligence{' '}
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </section>

        {/* ── Footer nav ──────────────────────────────────────────────────── */}
        <nav aria-label="Related pages" className="flex flex-wrap gap-3 text-sm">
          <Link
            to="/aeo"
            className="inline-flex items-center gap-1 text-white/40 hover:text-white/70 transition"
          >
            <BookOpen className="w-3.5 h-3.5" /> Full AEO Guide
          </Link>
          <Link
            to="/methodology"
            className="inline-flex items-center gap-1 text-white/40 hover:text-white/70 transition"
          >
            <Gauge className="w-3.5 h-3.5" /> CITE LEDGER Methodology
          </Link>
          <Link
            to="/aeo-playbook-2026"
            className="inline-flex items-center gap-1 text-white/40 hover:text-white/70 transition"
          >
            <Globe className="w-3.5 h-3.5" /> General Playbook 2026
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

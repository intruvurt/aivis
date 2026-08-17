import { useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  BookOpen,
  CheckCircle2,
  ArrowRight,
  Target,
  TrendingUp,
  Zap,
  BarChart3,
  Users,
  Building2,
  Code2,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  Sparkles,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { usePlaybookProgress, type PlaybookProgress } from '../hooks/usePlaybookProgress.js';
import { Card, CardContent } from '../components/ui/Card.js';

const PAGE_TITLE = 'AEO Playbook & Subscription Guide | AiVIS Cite Ledger';
const PAGE_DESC =
  'The AiVIS.biz AEO playbook for Tech & SaaS: the 6-step workflow lifecycle, who pays, what makes a subscription worth it, and the 90-day glidepath to 35%+ Citation SoV.';

const fade = {
  initial: { opacity: 0, y: 18 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, amount: 0.12 },
  transition: { duration: 0.42 },
};

/* ── Workflow lifecycle ─────────────────────────────────────────────────────── */
const WORKFLOW = [
  {
    num: '01',
    label: 'Measure',
    desc: 'Run an AI visibility audit. Get a score across diagnostic dimensions with evidence-backed findings, not a generic health score.',
    action: 'Run Audit',
    href: '/app/scan',
    color: 'var(--signal)',
  },
  {
    num: '02',
    label: 'Explain',
    desc: 'Evidence-backed findings show exactly why your score is what it is. Every finding links back to crawl-observable evidence on your live page.',
    action: 'View Evidence',
    href: '/app/evidence',
    color: '#8b5cf6',
  },
  {
    num: '03',
    label: 'Fix',
    desc: 'Score Fix ranks blockers by expected citation lift — highest impact first, with specific implementation steps tied to evidence IDs.',
    action: 'Open Score Fix',
    href: '/app/score-fix',
    color: '#f59e0b',
  },
  {
    num: '04',
    label: 'Verify',
    desc: 'Re-audit after changes. Citation testing probes live AI engines to confirm your pages are now being cited.',
    action: 'Re-audit',
    href: '/app/scan',
    color: '#10b981',
  },
  {
    num: '05',
    label: 'Track',
    desc: 'Score history shows which content changes preceded improvements. Six months of history creates a defensible before-and-after record.',
    action: 'View History',
    href: '/app/reports',
    color: '#22ff6e',
  },
  {
    num: '06',
    label: 'Benchmark',
    desc: 'Compare citation share of voice vs. competitors across ChatGPT, Perplexity, Claude, and Google AI. Close the gaps that cost revenue.',
    action: 'Compare',
    href: '/app/competitors',
    color: '#60a5fa',
  },
];

/* ── Who pays ───────────────────────────────────────────────────────────────── */
const WHO_PAYS = [
  {
    icon: Building2,
    label: 'B2B SaaS',
    badge: 'Highest willingness to pay',
    badgeColor: '#22ff6e',
    examples: [
      'AI startups',
      'Developer tools',
      'APIs',
      'Cybersecurity',
      'Infrastructure',
      'Productivity software',
    ],
    why: 'One enterprise customer closed through AI citation can be worth $10k–$50k+. A $149/month subscription is trivial at that ratio. If AI visibility helps close even one additional deal per year, the ROI is immediate.',
    color: '#22ff6e',
  },
  {
    icon: Users,
    label: 'Agencies',
    badge: 'Recurring, high-volume',
    badgeColor: '#60a5fa',
    examples: [
      'Digital agencies',
      'SEO consultancies',
      'Content studios',
      'Growth agencies',
      'AEO specialists',
    ],
    why: 'Agencies need recurring reports, white-label exports, client monitoring, proof of work, and competitive reporting. They are already accustomed to monthly SaaS subscriptions and measure value by time saved per client.',
    color: '#60a5fa',
  },
  {
    icon: Target,
    label: 'Enterprise Marketing',
    badge: 'Operational budget',
    badgeColor: '#f59e0b',
    examples: [
      'CMOs and marketing leads',
      'Content strategy teams',
      'AEO/SEO specialists',
      'Digital PR teams',
    ],
    why: '"Why does ChatGPT mention competitors?" "Which pages should we fix?" "Did last month\'s changes increase citations?" These are repeating operational questions worth paying to answer monthly.',
    color: '#f59e0b',
  },
  {
    icon: Code2,
    label: 'Technical Founders',
    badge: 'Stack-native buyers',
    badgeColor: '#8b5cf6',
    examples: ['AI tool builders', 'Developer platforms', 'Open source projects', 'API businesses'],
    why: 'Already spending on analytics, observability, SEO, and monitoring. AiVIS.biz fits naturally into the stack when it delivers actionable, evidence-backed insights — not a vanity score.',
    color: '#8b5cf6',
  },
];

/* ── Subscription checklist ─────────────────────────────────────────────────── */
const SUBSCRIBE_CHECKLIST = [
  {
    q: "Why isn't my documentation cited?",
    feature:
      'The audit pinpoints the exact failing dimension, such as missing schema, weak entity clarity, or thin answer blocks, with evidence from your live page.',
    href: '/app/scan',
  },
  {
    q: 'Which competitor is outranking me in AI answers?',
    feature:
      'Competitor tracking shows citation share vs. named competitors across ChatGPT, Perplexity, Claude, and Google AI by query type.',
    href: '/app/competitors',
  },
  {
    q: 'Which page should I fix first?',
    feature:
      'Score Fix ranks blockers by expected citation lift so you work highest-impact fixes first, not arbitrary order.',
    href: '/app/score-fix',
  },
  {
    q: 'Which exact changes will increase citation probability?',
    feature:
      'Each recommendation links to the specific crawl-observable signal that caused the gap, such as missing schema, weak headings, or absent FAQ coverage.',
    href: '/app/evidence',
  },
  {
    q: 'Can you verify those changes actually worked?',
    feature:
      'Re-audit + Citation Testing probes live AI engines after your changes to confirm citation presence improved.',
    href: '/app/citations',
  },
  {
    q: 'What is our Citation Share of Voice vs. competitors?',
    feature:
      'Prompt Intelligence maps your citation presence across query clusters and shows who displaces you on each prompt type.',
    href: '/app/prompt-intelligence',
  },
  {
    q: 'Which content changes preceded score improvements?',
    feature:
      'Score history shows visibility movement over time, building a longitudinal before-and-after record.',
    href: '/app/home',
  },
  {
    q: 'How do we prove AEO investment ROI to stakeholders?',
    feature:
      'Analytics + score history provides the longitudinal citation visibility record that proves progress and creates platform switching costs.',
    href: '/app/analytics',
  },
];

/* ── 90-day glidepath ───────────────────────────────────────────────────────── */
const GLIDEPATH = [
  {
    week: 'Week 1',
    focus: 'Baseline',
    deliverables: 'Audit homepage, pricing, docs, comparison pages. Document baseline SoV.',
    target: 'Baseline documented',
  },
  {
    week: 'Weeks 2–3',
    focus: 'Technical Foundation',
    deliverables: 'Schema markup, entity clarity, llms.txt, robots.txt, E-E-A-T signals.',
    target: '+25-45 visibility pts',
  },
  {
    week: 'Weeks 4–6',
    focus: 'Core Content',
    deliverables: '3–5 comparison/benchmark guides with answer-first structure and FAQ schema.',
    target: '3× citations on target prompts',
  },
  {
    week: 'Weeks 7–8',
    focus: 'Authority Building',
    deliverables: 'Community mentions, GitHub/G2/Stack Overflow entity signals, earned press.',
    target: 'SoV lift in core category',
  },
  {
    week: 'Weeks 9–12',
    focus: 'Scale & Iterate',
    deliverables: 'Re-audits + changelog-driven content updates, competitor gap closure.',
    target: '35%+ Citation SoV goal',
  },
];

/* ── Common pitfalls ────────────────────────────────────────────────────────── */
const PITFALLS = [
  'Stopping at "your score is 78" — without explaining why or what to fix next',
  'Over-optimizing content for AI at the expense of genuine developer experience',
  'Publishing outdated benchmarks or comparison tables (freshness matters)',
  'Ignoring self-hosted / open-source angles — huge trust signal in tech communities',
  'Focusing only on ChatGPT while ignoring Perplexity, Claude, and Google AI',
  'Leaking mock or demo data in your own platform UI — all metrics must be tenant-personalized and real',
];

/* ── Query template library (Tech/SaaS) ────────────────────────────────────── */
const TECH_QUERIES = [
  '"Compare [YourTool] vs [Competitor] for [use case]"',
  '"Best [category] for enterprise in 2026"',
  '"How to integrate [YourProduct] with [popular stack]"',
  '"Self-hosted alternatives to [Competitor]"',
  '"RAG performance benchmarks [use case] 2026"',
  '"[YourTool] vs [Competitor] API rate limits and pricing"',
  '"Best open source [category] 2026"',
  '"How does [YourProduct] handle [security/compliance concern]?"',
];

function AccordionItem({ q, feature, href }: { q: string; feature: string; href: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-2xl border border-white/10 bg-slate-950/55 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center justify-between gap-4 px-4 py-3 text-left"
      >
        <div className="flex items-center gap-3 min-w-0">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#22ff6e]" />
          <span className="text-sm font-medium text-white">{q}</span>
        </div>
        {open ? (
          <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
        ) : (
          <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
        )}
      </button>
      {open && (
        <div className="px-4 pb-4 border-t border-white/10">
          <p className="text-sm leading-6 text-slate-300 mt-3">{feature}</p>
          <Link
            to={href}
            className="inline-flex items-center gap-1 mt-2 text-xs text-[#22ff6e] hover:opacity-80"
          >
            Open feature <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
      )}
    </div>
  );
}

/* ── Your Progress: the only section on this page backed by real account data ─ */
function ProgressBanner({ progress }: { progress: PlaybookProgress }) {
  if (progress.status === 'loading') {
    return (
      <div className="rounded-2xl border border-white/10 bg-slate-950/55 p-4 flex items-center gap-3">
        <Loader2 className="h-4 w-4 animate-spin text-slate-400" />
        <span className="text-sm text-slate-400">Loading your progress…</span>
      </div>
    );
  }

  if (progress.status === 'error') {
    return (
      <div className="rounded-2xl border border-[#f59e0b]/20 bg-[#f59e0b]/5 p-4 flex items-center justify-between gap-3">
        <span className="text-sm text-[#f59e0b]">Couldn't load your progress right now.</span>
        <button
          type="button"
          onClick={progress.refetch}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#f59e0b] hover:opacity-80"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Retry
        </button>
      </div>
    );
  }

  if (progress.status === 'empty') {
    return (
      <div className="rounded-2xl border border-[#22ff6e]/20 bg-[#22ff6e]/5 p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="text-sm font-medium text-white">You haven't run an audit yet</div>
          <p className="text-xs text-slate-400 mt-1">
            Run your first audit and this page will track your real progress through each step
            below.
          </p>
        </div>
        <Link
          to="/app/scan"
          className="inline-flex items-center gap-2 rounded-xl bg-[#22ff6e] px-4 py-2 text-sm font-semibold text-black hover:bg-[#22ff6e]/90 transition shrink-0"
        >
          <Sparkles className="h-4 w-4" /> Run first audit
        </Link>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-white/10 bg-slate-950/55 p-4 grid gap-4 sm:grid-cols-3">
      <div>
        <div className="text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">
          Your citation rate
        </div>
        <div className="text-2xl font-semibold text-white mt-1">
          {progress.citationRate !== null ? `${progress.citationRate}%` : '—'}
        </div>
      </div>
      <div>
        <div className="text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">
          Audits run
        </div>
        <div className="text-2xl font-semibold text-white mt-1">{progress.totalAuditsRun}</div>
      </div>
      <div>
        <div className="text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">
          You're on
        </div>
        <div className="text-2xl font-semibold text-[#22ff6e] mt-1">
          {WORKFLOW[progress.currentWorkflowStep].label}
        </div>
      </div>
    </div>
  );
}

export default function PlaybookPage() {
  usePageMeta({ title: PAGE_TITLE, description: PAGE_DESC, path: '/app/playbook' });
  const progress = usePlaybookProgress();
  const isPersonalized = progress.status === 'ready';

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div>
        <div className="inline-flex items-center gap-2 rounded-full border border-[#22ff6e]/25 bg-[#22ff6e]/8 px-3 py-1 text-xs font-medium tracking-[0.16em] text-[#22ff6e]/80 mb-3">
          <BookOpen className="h-3.5 w-3.5" />
          AEO PLAYBOOK · TECH & SAAS EDITION 2026
        </div>
        <h1 className="text-2xl font-semibold text-white sm:text-3xl">
          From score to citation authority
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400 sm:text-base">
          AiVIS.biz Cite Ledger is a workflow tool, not a reporting tool. The difference: a
          reporting tool tells you your score. A workflow tool explains why, prioritizes the fix,
          verifies the outcome, and tracks progress over time.
        </p>
      </div>

      {/* ── Your Progress (real account data) ─────────────────────────────────── */}
      <motion.section {...fade}>
        <ProgressBanner progress={progress} />
      </motion.section>

      {/* ── 6-step workflow lifecycle ─────────────────────────────────────────── */}
      <motion.section {...fade}>
        <Card className="rounded-[24px] border-white/10 bg-white/5 text-white shadow-2xl">
          <CardContent className="p-4 sm:p-6">
            <div className="flex items-center gap-3 mb-6">
              <div className="rounded-2xl border border-white/10 bg-white/5 p-2.5">
                <TrendingUp className="h-5 w-5 text-[#22ff6e]" />
              </div>
              <div>
                <h2 className="text-xl font-semibold text-white">The full visibility lifecycle</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  {isPersonalized
                    ? "Six steps that turn a score into a business outcome — you're currently on step " +
                      WORKFLOW[progress.currentWorkflowStep].num
                    : 'Six steps that turn a score into a business outcome'}
                </p>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {WORKFLOW.map((step, idx) => {
                const isCurrent = isPersonalized && idx === progress.currentWorkflowStep;
                return (
                  <div
                    key={step.num}
                    className={`rounded-2xl border p-4 flex flex-col gap-3 transition-colors ${
                      isCurrent
                        ? 'border-[#22ff6e]/40 bg-[#22ff6e]/5'
                        : 'border-white/10 bg-slate-950/55'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-[11px] text-slate-500">{step.num}</span>
                      <span className="text-base font-semibold" style={{ color: step.color }}>
                        {step.label}
                      </span>
                      {isCurrent && (
                        <span className="ml-auto text-[10px] font-medium tracking-[0.1em] text-[#22ff6e] uppercase">
                          You are here
                        </span>
                      )}
                    </div>
                    <p className="text-sm leading-6 text-slate-300 flex-1">{step.desc}</p>
                    <Link
                      to={step.href}
                      className="inline-flex items-center gap-1 text-xs font-medium"
                      style={{ color: step.color }}
                    >
                      {step.action} <ArrowRight className="h-3 w-3" />
                    </Link>
                  </div>
                );
              })}
            </div>
            <div className="mt-5 rounded-2xl border border-[#22ff6e]/20 bg-[#22ff6e]/5 p-4">
              <p className="text-sm leading-6 text-[#22ff6e]/80">
                <strong className="text-[#22ff6e]">The switching-cost moat:</strong> Once a company
                has 6-12 months of verified score history, switching tools means losing the
                before-and-after record that shows which content changes preceded improvements.
              </p>
            </div>
          </CardContent>
        </Card>
      </motion.section>

      {/* ── Who pays (reference — not tied to your account) ───────────────────── */}
      <motion.section {...fade}>
        <Card className="rounded-[24px] border-white/10 bg-white/5 text-white shadow-2xl">
          <CardContent className="p-4 sm:p-6">
            <div className="flex items-center gap-3 mb-6">
              <div className="rounded-2xl border border-white/10 bg-white/5 p-2.5">
                <Users className="h-5 w-5 text-[#60a5fa]" />
              </div>
              <div>
                <h2 className="text-xl font-semibold text-white">Who pays — and why</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Reference guide, not account-specific — segments that have budget, intent, and
                  recurring need
                </p>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {WHO_PAYS.map((seg) => {
                const Icon = seg.icon;
                return (
                  <div
                    key={seg.label}
                    className="rounded-2xl border border-white/10 bg-slate-950/55 p-4"
                  >
                    <div className="flex items-center gap-3 mb-3">
                      <div className="rounded-xl border border-white/10 bg-white/5 p-2">
                        <Icon className="h-4 w-4" style={{ color: seg.color }} />
                      </div>
                      <div>
                        <div className="text-sm font-semibold text-white">{seg.label}</div>
                        <div
                          className="text-[10px] font-medium tracking-[0.14em]"
                          style={{ color: seg.color }}
                        >
                          {seg.badge.toUpperCase()}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5 mb-3">
                      {seg.examples.map((ex) => (
                        <span
                          key={ex}
                          className="text-[11px] px-2 py-0.5 rounded-full border border-white/10 bg-white/5 text-slate-400"
                        >
                          {ex}
                        </span>
                      ))}
                    </div>
                    <p className="text-xs leading-5 text-slate-300">{seg.why}</p>
                  </div>
                );
              })}
            </div>
            <div className="mt-4 rounded-2xl border border-white/10 bg-slate-950/40 p-4">
              <p className="text-xs leading-5 text-slate-400">
                <span className="text-white font-medium">Who won't pay:</span> Users looking for a
                one-time SEO report, curiosity-driven scans, or hobby websites. They use the free
                tier and leave. That's acceptable — as long as free users become a funnel into paid
                plans.
              </p>
            </div>
          </CardContent>
        </Card>
      </motion.section>

      {/* ── "What would make me subscribe" checklist (reference) ─────────────── */}
      <motion.section {...fade}>
        <Card className="rounded-[24px] border-white/10 bg-white/5 text-white shadow-2xl">
          <CardContent className="p-4 sm:p-6">
            <div className="flex items-center gap-3 mb-2">
              <div className="rounded-2xl border border-white/10 bg-white/5 p-2.5">
                <CheckCircle2 className="h-5 w-5 text-[#22ff6e]" />
              </div>
              <div>
                <h2 className="text-xl font-semibold text-white">
                  What makes a subscription worth it
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Every question below has a direct answer in AiVIS.biz today
                </p>
              </div>
            </div>
            <p className="text-sm leading-6 text-slate-400 mb-5 max-w-3xl">
              A technical evaluator pays when a tool consistently answers the questions that recur
              every month. These are the 8 questions — and how AiVIS.biz Cite Ledger answers each
              one.
            </p>
            <div className="space-y-2">
              {SUBSCRIBE_CHECKLIST.map((item) => (
                <AccordionItem key={item.q} {...item} />
              ))}
            </div>
          </CardContent>
        </Card>
      </motion.section>

      {/* ── 90-day glidepath ─────────────────────────────────────────────────── */}
      <motion.section {...fade}>
        <Card className="rounded-[24px] border-white/10 bg-white/5 text-white shadow-2xl">
          <CardContent className="p-4 sm:p-6">
            <div className="flex items-center gap-3 mb-6">
              <div className="rounded-2xl border border-white/10 bg-white/5 p-2.5">
                <BarChart3 className="h-5 w-5 text-[#f59e0b]" />
              </div>
              <div>
                <h2 className="text-xl font-semibold text-white">90-day glidepath · Tech & SaaS</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  {isPersonalized
                    ? 'Structured execution from baseline to 35%+ Citation SoV — highlighted row is where your timeline places you'
                    : 'Structured execution from baseline to 35%+ Citation SoV'}
                </p>
              </div>
            </div>

            {/* Table: desktop */}
            <div className="hidden overflow-hidden rounded-2xl border border-white/10 lg:block">
              <div className="grid grid-cols-[140px_1fr_1.6fr_auto] bg-white/5 text-[11px] font-medium uppercase tracking-[0.14em] text-slate-400">
                <div className="border-r border-white/10 p-3">Week</div>
                <div className="border-r border-white/10 p-3">Focus</div>
                <div className="border-r border-white/10 p-3">Key deliverables</div>
                <div className="p-3">Target</div>
              </div>
              {GLIDEPATH.map((row, idx) => {
                const isCurrent = isPersonalized && idx === progress.currentGlidepathWeekIndex;
                return (
                  <div
                    key={row.week}
                    className={`grid grid-cols-[140px_1fr_1.6fr_auto] ${
                      idx !== GLIDEPATH.length - 1 ? 'border-t border-white/10' : ''
                    } ${isCurrent ? 'ring-1 ring-inset ring-[#22ff6e]/40' : ''}`}
                  >
                    <div className="border-r border-white/10 bg-slate-950/55 p-3 text-sm font-medium text-white flex items-center gap-2">
                      {row.week}
                      {isCurrent && (
                        <span className="text-[10px] font-medium text-[#22ff6e] uppercase">
                          Now
                        </span>
                      )}
                    </div>
                    <div className="border-r border-white/10 bg-slate-950/35 p-3 text-sm text-[#f59e0b]">
                      {row.focus}
                    </div>
                    <div className="border-r border-white/10 bg-slate-950/35 p-3 text-sm leading-6 text-slate-300">
                      {row.deliverables}
                    </div>
                    <div className="bg-slate-950/35 p-3 text-sm text-[#22ff6e] min-w-[160px]">
                      {row.target}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Cards: mobile */}
            <div className="grid gap-3 lg:hidden">
              {GLIDEPATH.map((row, idx) => {
                const isCurrent = isPersonalized && idx === progress.currentGlidepathWeekIndex;
                return (
                  <div
                    key={row.week}
                    className={`rounded-2xl border p-4 ${
                      isCurrent
                        ? 'border-[#22ff6e]/40 bg-[#22ff6e]/5'
                        : 'border-white/10 bg-slate-950/55'
                    }`}
                  >
                    <div className="flex items-center gap-2 mb-2">
                      <span className="text-xs font-medium text-[#f59e0b]">{row.week}</span>
                      <span className="text-sm font-semibold text-white">· {row.focus}</span>
                      {isCurrent && (
                        <span className="ml-auto text-[10px] font-medium text-[#22ff6e] uppercase">
                          Now
                        </span>
                      )}
                    </div>
                    <p className="text-sm leading-6 text-slate-300">{row.deliverables}</p>
                    <p className="text-xs text-[#22ff6e] mt-2">{row.target}</p>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      </motion.section>

      {/* ── Tech/SaaS Prompt Intelligence starter library (reference) ─────────── */}
      <motion.section {...fade}>
        <Card className="rounded-[24px] border-white/10 bg-white/5 text-white shadow-2xl">
          <CardContent className="p-4 sm:p-6">
            <div className="flex items-center gap-3 mb-5">
              <div className="rounded-2xl border border-white/10 bg-white/5 p-2.5">
                <Zap className="h-5 w-5 text-[#8b5cf6]" />
              </div>
              <div>
                <h2 className="text-xl font-semibold text-white">
                  Tech & SaaS prompt starter library
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  High-intent queries to test in Prompt Intelligence
                </p>
              </div>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {TECH_QUERIES.map((q) => (
                <div
                  key={q}
                  className="rounded-xl border border-[#8b5cf6]/20 bg-[#8b5cf6]/5 px-3 py-2.5 text-sm text-slate-200 font-mono"
                >
                  {q}
                </div>
              ))}
            </div>
            <Link
              to="/app/prompt-intelligence"
              className="inline-flex items-center gap-2 mt-4 rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm text-white hover:bg-white/10 transition"
            >
              <Zap className="h-4 w-4 text-[#8b5cf6]" />
              Run these in Prompt Intelligence
              <ArrowRight className="h-4 w-4" />
            </Link>
          </CardContent>
        </Card>
      </motion.section>

      {/* ── Common pitfalls (reference) ────────────────────────────────────────── */}
      <motion.section {...fade}>
        <Card className="rounded-[24px] border-white/10 bg-white/5 text-white shadow-2xl">
          <CardContent className="p-4 sm:p-6">
            <div className="flex items-center gap-3 mb-5">
              <div className="rounded-2xl border border-white/10 bg-white/5 p-2.5">
                <AlertTriangle className="h-5 w-5 text-[#f59e0b]" />
              </div>
              <h2 className="text-xl font-semibold text-white">Common pitfalls</h2>
            </div>
            <div className="space-y-2">
              {PITFALLS.map((item) => (
                <div
                  key={item}
                  className="flex items-start gap-3 rounded-xl border border-[#f59e0b]/15 bg-[#f59e0b]/5 px-4 py-3"
                >
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#f59e0b] mt-0.5" />
                  <span className="text-sm leading-6 text-slate-300">{item}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </motion.section>

      {/* ── CTA strip ────────────────────────────────────────────────────────── */}
      <motion.section {...fade}>
        <Card className="overflow-hidden rounded-[24px] border-white/10 bg-white/5 text-white shadow-2xl">
          <CardContent className="relative p-4 sm:p-6">
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_80%_20%,rgba(34,255,110,0.10),transparent_22%),radial-gradient(circle_at_10%_90%,rgba(96,165,250,0.10),transparent_20%)]" />
            <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
              <div className="max-w-3xl">
                <div className="text-xs uppercase tracking-[0.18em] text-slate-400 mb-2">
                  Next action
                </div>
                <h2 className="text-2xl font-semibold">
                  {isPersonalized
                    ? 'Keep the streak going'
                    : 'Start with your docs and pricing pages'}
                </h2>
                <p className="mt-2 text-sm leading-6 text-slate-300">
                  {isPersonalized
                    ? `You're on ${WORKFLOW[progress.currentWorkflowStep].label.toLowerCase()}. ${WORKFLOW[progress.currentWorkflowStep].desc}`
                    : 'For Tech & SaaS, documentation and pricing pages are the highest citation-leverage entry points. Run an AI visibility audit on both before anything else.'}
                </p>
              </div>
              <div className="flex flex-wrap gap-3">
                <Link
                  to={isPersonalized ? WORKFLOW[progress.currentWorkflowStep].href : '/app/scan'}
                  className="inline-flex items-center gap-2 rounded-2xl bg-[#22ff6e] px-5 py-3 text-sm font-semibold text-black hover:bg-[#22ff6e]/90 transition"
                >
                  <Sparkles className="h-4 w-4" />
                  {isPersonalized
                    ? WORKFLOW[progress.currentWorkflowStep].action
                    : 'Run AI visibility audit'}
                </Link>
                <Link
                  to="/pricing"
                  className="inline-flex items-center gap-2 rounded-2xl border border-white/15 bg-white/5 px-5 py-3 text-sm text-white hover:bg-white/10 transition"
                >
                  View plans
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>
          </CardContent>
        </Card>
      </motion.section>

      <footer className="px-1 pt-4 pb-2 text-sm text-slate-500">
        AiVIS Cite Ledger · AEO Playbook Tech & SaaS Edition · Updated August 2026
      </footer>
    </div>
  );
}

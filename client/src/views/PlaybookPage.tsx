import { useCallback, useEffect, useState } from 'react';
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
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  Sparkles,
  FileSearch,
  ListChecks,
  Code2,
  Shield,
  Search,
} from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { Card, CardContent } from '../components/ui/Card.js';

/**
 * Consumes GET /api/user/visibility/dashboard (see Section 8/11 of the
 * Visibility Intelligence architecture — ownerType: "USER", workspace-scoped).
 * This hook does not call any platform/aggregate endpoint and does not
 * accept workspaceId as an argument — it is always derived server-side
 * from the authenticated session, never from client state.
 */

export type PlaybookProgressStatus = 'loading' | 'error' | 'empty' | 'ready';

export interface PlaybookProgress {
  status: PlaybookProgressStatus;
  citationRate: number | null;
  totalAuditsRun: number;
  lastAuditAt: string | null;
  daysSinceFirstAudit: number | null;
  /** Index into the WORKFLOW array (0–5) the user is currently on. */
  currentWorkflowStep: number;
  /** Index into the GLIDEPATH array (0–4) matching elapsed time since first audit. */
  currentGlidepathWeekIndex: number;
  refetch: () => void;
}

interface DashboardSummary {
  citationRate: number;
  totalQueriesTracked: number;
  totalAuditsRun: number;
  lastAuditAt: string | null;
}

interface DashboardResponse {
  ownerType: 'USER';
  summary: DashboardSummary;
  scoreHistory: Array<{ auditId: string; citationRate: number; recordedAt: string }>;
}

const INITIAL: Omit<PlaybookProgress, 'refetch'> = {
  status: 'loading',
  citationRate: null,
  totalAuditsRun: 0,
  lastAuditAt: null,
  daysSinceFirstAudit: null,
  currentWorkflowStep: 0,
  currentGlidepathWeekIndex: 0,
};

export function usePlaybookProgress(): PlaybookProgress {
  const [state, setState] = useState(INITIAL);

  const load = useCallback(async () => {
    setState((s) => ({ ...s, status: 'loading' }));
    try {
      const res = await fetch('/api/user/visibility/dashboard', { credentials: 'include' });
      if (!res.ok) throw new Error(`dashboard request failed: ${res.status}`);
      const data: DashboardResponse = await res.json();

      if (!data.summary || data.summary.totalAuditsRun === 0) {
        setState({ ...INITIAL, status: 'empty' });
        return;
      }

      const firstAuditAt =
        data.scoreHistory && data.scoreHistory.length > 0
          ? data.scoreHistory[data.scoreHistory.length - 1].recordedAt
          : data.summary.lastAuditAt;

      const daysSinceFirstAudit = firstAuditAt
        ? Math.floor((Date.now() - new Date(firstAuditAt).getTime()) / 86_400_000)
        : null;

      setState({
        status: 'ready',
        citationRate: data.summary.citationRate,
        totalAuditsRun: data.summary.totalAuditsRun,
        lastAuditAt: data.summary.lastAuditAt,
        daysSinceFirstAudit,
        currentWorkflowStep: deriveWorkflowStep(data.summary, daysSinceFirstAudit),
        currentGlidepathWeekIndex: deriveGlidepathWeek(daysSinceFirstAudit),
      });
    } catch {
      setState((s) => ({ ...s, status: 'error' }));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return { ...state, refetch: load };
}

/**
 * Heuristic, not a business-logic source of truth: this hook has no visibility
 * into Score Fix completion or Citation Testing runs, so "current step" is
 * inferred from audit count and elapsed time only. If Score Fix / Citation
 * Testing expose their own completion state via API, wire those in here
 * directly instead of estimating from time elapsed.
 */
function deriveWorkflowStep(
  summary: DashboardSummary,
  daysSinceFirstAudit: number | null
): number {
  if (summary.totalAuditsRun === 0) return 0; // Measure
  if (summary.totalAuditsRun === 1) return 2; // has a baseline, hasn't re-audited yet — Fix
  if (daysSinceFirstAudit !== null && daysSinceFirstAudit < 14) return 3; // Verify
  if (daysSinceFirstAudit !== null && daysSinceFirstAudit < 60) return 4; // Track
  return 5; // Benchmark
}

function deriveGlidepathWeek(daysSinceFirstAudit: number | null): number {
  if (daysSinceFirstAudit === null) return 0;
  const week = Math.floor(daysSinceFirstAudit / 7) + 1;
  if (week <= 1) return 0;
  if (week <= 3) return 1;
  if (week <= 6) return 2;
  if (week <= 8) return 3;
  return 4;
}

const PAGE_TITLE = 'AEO Playbook | AiVIS Cite Ledger';
const PAGE_DESC =
  'A practical, user-facing AEO playbook: the 6-step visibility lifecycle, a 90-day glidepath, and the Tech & SaaS query library to grow AI citations.';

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
    desc: 'Compare citation share of voice vs. competitors across ChatGPT, Perplexity, Claude, and Google AI. Close the gaps that cost visibility.',
    action: 'Compare',
    href: '/app/competitors',
    color: '#60a5fa',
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

/* ── Strategy pillars ──────────────────────────────────────────────────────── */
const PILLARS = [
  {
    icon: FileSearch,
    title: 'Audit your current visibility',
    color: '#22ff6e',
    detail:
      'Test your brand and core topics across ChatGPT, Perplexity, Claude, and Google AI Overviews. Identify missing citations, inaccurate mentions, and competitors dominating answers you should own.',
  },
  {
    icon: ListChecks,
    title: 'Write extractable content',
    color: '#8b5cf6',
    detail:
      'Lead with direct answers, use question-style headings, and organize information into scannable blocks. AI engines cite pages they can parse cleanly.',
  },
  {
    icon: Code2,
    title: 'Build technical foundations',
    color: '#f59e0b',
    detail:
      'JSON-LD schema, entity consistency, and crawlability are hard blockers that cap your score if missing. Verify AI crawlers are allowed in robots.txt.',
  },
  {
    icon: Shield,
    title: 'Earn third-party authority',
    color: '#10b981',
    detail:
      'AI systems trust external references more than direct domain content. Pursue credible mentions, original research, and consistent entity presence.',
  },
  {
    icon: Search,
    title: 'Align to prompt patterns',
    color: '#60a5fa',
    detail:
      'Users ask AI engines conversational questions. Build answer-complete content that intercepts those exact query patterns.',
  },
  {
    icon: TrendingUp,
    title: 'Measure and iterate',
    color: '#f472b6',
    detail:
      'AEO is an ongoing loop — audit, fix, re-scan, verify. Track Citation Rate, Share of Voice, and Citation Depth monthly.',
  },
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

export default function PlaybookPage() {
  usePageMeta({ title: PAGE_TITLE, description: PAGE_DESC, path: '/app/playbook' });

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div>
        <div className="inline-flex items-center gap-2 rounded-full border border-[#22ff6e]/25 bg-[#22ff6e]/8 px-3 py-1 text-xs font-medium tracking-[0.16em] text-[#22ff6e]/80 mb-3">
          <BookOpen className="h-3.5 w-3.5" />
          AEO PLAYBOOK · TECH & SAAS EDITION 2026
        </div>
        <h1 className="text-2xl font-semibold text-white sm:text-3xl">
          Grow your AI citations, step by step
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400 sm:text-base">
          AiVIS.biz Cite Ledger is a workflow tool, not a reporting tool. The difference: a
          reporting tool tells you your score. A workflow tool explains why, prioritizes the fix,
          verifies the outcome, and tracks progress over time.
        </p>
      </div>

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
                  Six steps that turn a score into a business outcome
                </p>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {WORKFLOW.map((step) => (
                <div
                  key={step.num}
                  className="rounded-2xl border border-white/10 bg-slate-950/55 p-4 flex flex-col gap-3"
                >
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-[11px] text-slate-500">{step.num}</span>
                    <span className="text-base font-semibold" style={{ color: step.color }}>
                      {step.label}
                    </span>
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
              ))}
            </div>
          </CardContent>
        </Card>
      </motion.section>

      {/* ── Strategy pillars ─────────────────────────────────────────────────── */}
      <motion.section {...fade}>
        <Card className="rounded-[24px] border-white/10 bg-white/5 text-white shadow-2xl">
          <CardContent className="p-4 sm:p-6">
            <div className="flex items-center gap-3 mb-6">
              <div className="rounded-2xl border border-white/10 bg-white/5 p-2.5">
                <Target className="h-5 w-5 text-[#60a5fa]" />
              </div>
              <div>
                <h2 className="text-xl font-semibold text-white">What moves the needle</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Six evidence-backed levers that increase citation probability
                </p>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {PILLARS.map((p) => {
                const Icon = p.icon;
                return (
                  <div
                    key={p.title}
                    className="rounded-2xl border border-white/10 bg-slate-950/55 p-4"
                  >
                    <div className="flex items-center gap-3 mb-3">
                      <div className="rounded-xl border border-white/10 bg-white/5 p-2">
                        <Icon className="h-4 w-4" style={{ color: p.color }} />
                      </div>
                      <div className="text-sm font-semibold text-white">{p.title}</div>
                    </div>
                    <p className="text-xs leading-5 text-slate-300">{p.detail}</p>
                  </div>
                );
              })}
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
                  Structured execution from baseline to 35%+ Citation SoV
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
              {GLIDEPATH.map((row, idx) => (
                <div
                  key={row.week}
                  className={`grid grid-cols-[140px_1fr_1.6fr_auto] ${idx !== GLIDEPATH.length - 1 ? 'border-t border-white/10' : ''}`}
                >
                  <div className="border-r border-white/10 bg-slate-950/55 p-3 text-sm font-medium text-white">
                    {row.week}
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
              ))}
            </div>

            {/* Cards: mobile */}
            <div className="grid gap-3 lg:hidden">
              {GLIDEPATH.map((row) => (
                <div
                  key={row.week}
                  className="rounded-2xl border border-white/10 bg-slate-950/55 p-4"
                >
                  <div className="flex items-center gap-2 mb-2">
                    <span className="text-xs font-medium text-[#f59e0b]">{row.week}</span>
                    <span className="text-sm font-semibold text-white">· {row.focus}</span>
                  </div>
                  <p className="text-sm leading-6 text-slate-300">{row.deliverables}</p>
                  <p className="text-xs text-[#22ff6e] mt-2">{row.target}</p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </motion.section>

      {/* ── Tech/SaaS Prompt Intelligence starter library ─────────────────────── */}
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

      {/* ── Common pitfalls ──────────────────────────────────────────────────── */}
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
                <h2 className="text-2xl font-semibold">Start with your docs and pricing pages</h2>
                <p className="mt-2 text-sm leading-6 text-slate-300">
                  For Tech & SaaS, documentation and pricing pages are the highest citation-leverage
                  entry points. Run an AI visibility audit on both before anything else.
                </p>
              </div>
              <div className="flex flex-wrap gap-3">
                <Link
                  to="/app/scan"
                  className="inline-flex items-center gap-2 rounded-2xl bg-[#22ff6e] px-5 py-3 text-sm font-semibold text-black hover:bg-[#22ff6e]/90 transition"
                >
                  <Sparkles className="h-4 w-4" />
                  Run AI visibility audit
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
        AiVIS.biz Cite Ledger · AEO Playbook Tech & SaaS Edition · Updated June 2026
      </footer>
    </div>
  );
}

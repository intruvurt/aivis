/**
 * AeoContextPanel — in-app contextual AEO education panel.
 *
 * Surfaces the right AEO concept at the right moment:
 *  - "why" framing for scores/metrics users see
 *  - Prioritized next-action based on their current score range
 *  - Links into deeper platform tools and the public /aeo guide
 *
 * Usage:
 *   <AeoContextPanel score={72} scoreFamily="Security & Trust Signals" />
 *   <AeoContextPanel variant="overview" />
 *   <AeoContextPanel variant="prompt-gap" />
 */

import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  ChevronDown,
  Code2,
  FileSearch,
  Globe,
  Info,
  ListChecks,
  Search,
  Shield,
  Sparkles,
  TrendingUp,
  X,
  Zap,
} from 'lucide-react';

// ─── Types ────────────────────────────────────────────────────────────────────

export type AeoContextVariant =
  | 'overview' // General AEO intro — show on first scan or dashboard
  | 'score-low' // Score < 40: critical blockers framing
  | 'score-mid' // Score 40-69: improvement framing
  | 'score-high' // Score 70+: authority-building framing
  | 'prompt-gap' // Prompt Intelligence: why you miss citations
  | 'technical' // Technical foundations: schema / crawlability
  | 'content' // Content structure: extractable content strategy
  | 'authority' // Off-site signals: third-party authority
  | 'metrics' // Metrics education: Citation Rate / SoV / Depth
  | 'tech-saas'; // Tech/SaaS-specific AEO framing

export interface AeoContextPanelProps {
  /** Derive variant automatically from score if supplied */
  score?: number;
  /** Override the automatic variant */
  variant?: AeoContextVariant;
  /** Name of the scoring category (shown in context-sensitive title) */
  scoreFamily?: string;
  /** Show dismiss button; call onDismiss when clicked */
  dismissible?: boolean;
  onDismiss?: () => void;
  className?: string;
  /** Collapsed by default (user can expand) */
  collapsed?: boolean;
}

// ─── Content map ─────────────────────────────────────────────────────────────

interface PanelContent {
  icon: React.ElementType;
  accent: string;
  label: string;
  heading: string;
  body: string;
  bullets: string[];
  cta: { label: string; to: string; external?: boolean };
  learnMore?: { label: string; to: string };
}

function deriveVariant(score?: number, explicit?: AeoContextVariant): AeoContextVariant {
  if (explicit) return explicit;
  if (score === undefined) return 'overview';
  if (score < 40) return 'score-low';
  if (score < 70) return 'score-mid';
  return 'score-high';
}

const CONTENT: Record<AeoContextVariant, PanelContent> = {
  overview: {
    icon: Sparkles,
    accent: 'text-[#f4b860]',
    label: 'AEO 101',
    heading: 'What is Answer Engine Optimization?',
    body: 'AEO (Answer Engine Optimization) is the practice of structuring your content so AI answer engines — ChatGPT, Perplexity, Google AI Overviews, Claude — directly cite your material. Unlike SEO which drives rankings, AEO focuses on getting referenced inside AI-generated answers, often in a zero-click environment.',
    bullets: [
      'AI cites external references 6.5× more than direct domain content',
      'Well-executed AEO yields 2–5× citation increases',
      'CITE LEDGER Score measures your pre-citation readiness across 10 factors',
    ],
    cta: { label: 'Run free AEO audit', to: '/app/scan' },
    learnMore: { label: 'Full AEO guide', to: '/aeo' },
  },

  'score-low': {
    icon: FileSearch,
    accent: 'text-rose-400',
    label: 'Critical gaps',
    heading: 'Your score has hard blockers',
    body: 'A score below 40 means one or more critical signals are absent — these act as caps that prevent AI engines from trusting and citing your content regardless of how good the content itself is. Fix the blockers first.',
    bullets: [
      'Missing or broken JSON-LD schema is the most common critical blocker',
      'AI cannot resolve entity (who you are, what you do) without About + schema',
      'Blocked AI bots in robots.txt = invisible to citation engines',
      'Each hard blocker caps your maximum score at 79 or lower',
    ],
    cta: { label: 'See my blockers', to: '/app/score-fix' },
    learnMore: { label: 'Technical foundations guide', to: '/aeo#technical' },
  },

  'score-mid': {
    icon: TrendingUp,
    accent: 'text-amber-400',
    label: 'Room to grow',
    heading: 'Fix the highest-weight gaps first',
    body: 'Your score is in the improvable range. AI engines can parse your content but deprioritize it. The fastest gains come from answer-first content restructuring and filling the top weighted scoring gaps.',
    bullets: [
      'Schema & Structured Data (18%) and Entity & Headings (14%) have the highest leverage',
      'Adding question-style H2/H3 headings can move a score by 5–10 points',
      'A single FAQ block with schema often unlocks the FAQPage rich result',
      'Re-scan within 2 weeks of changes to measure lift',
    ],
    cta: { label: 'Prioritized fix list', to: '/app/score-fix' },
    learnMore: { label: 'Content structure guide', to: '/aeo#content' },
  },

  'score-high': {
    icon: Shield,
    accent: 'text-emerald-400',
    label: 'Citation-ready',
    heading: 'Build authority to compound your edge',
    body: 'A score above 70 means your site is citation-ready on core signals. The next performance layer is off-site authority: third-party mentions, external references, and original research that give AI engines multiple independent reasons to cite you.',
    bullets: [
      'AI cites sites mentioned by credible third parties 6.5× more than self-referencing sites',
      'Create shareable primary research: surveys, benchmarks, proprietary data',
      'Consistent entity presence (Wikipedia, Wikidata, Crunchbase) strengthens trust signals',
      'Monitor competitor Share of Voice to find displacement opportunities',
    ],
    cta: { label: 'Prompt Intelligence', to: '/app/prompt-intelligence' },
    learnMore: { label: 'Authority signals guide', to: '/aeo#authority' },
  },

  'prompt-gap': {
    icon: Search,
    accent: 'text-violet-400',
    label: 'Prompt gap',
    heading: 'Why you miss citations for certain queries',
    body: "Citation gaps happen when AI engines cannot find an answer-complete match between a user's conversational query and your content. The query might use different phrasing, expect a different format (comparison vs. definition), or fall in a topic area you haven't covered explicitly.",
    bullets: [
      'AI prefers question-style headings that mirror real query phrasing',
      'Each intent type (recommendation, comparison, how-to) needs its own content format',
      "Content gaps are often topic adjacencies — things you know but haven't written down",
      '"Optimize page for this prompt" maps the exact content block needed per query',
    ],
    cta: { label: 'Run Prompt Intelligence', to: '/app/prompt-intelligence' },
    learnMore: { label: 'Prompt alignment guide', to: '/aeo#prompt-alignment' },
  },

  technical: {
    icon: Code2,
    accent: 'text-sky-400',
    label: 'Technical AEO',
    heading: 'Technical signals AI reads before your content',
    body: 'Before an AI engine reads a word, it checks whether your site is accessible, machine-readable, and structured. Missing technical signals act as hard blockers — they cap your score and suppress citation regardless of content quality.',
    bullets: [
      'JSON-LD schema for Organization, Article, FAQPage, Product — add all that apply',
      'Consistent entity naming across all pages (brand name, people, products)',
      'Verify AI bots are not blocked in robots.txt (GPTBot, ClaudeBot, PerplexityBot)',
      'Core Web Vitals and HTTPS — slow or insecure pages are deprioritized',
    ],
    cta: { label: 'Check my schema score', to: '/app/scan' },
    learnMore: { label: 'Technical foundations', to: '/aeo#technical' },
  },

  content: {
    icon: ListChecks,
    accent: 'text-teal-400',
    label: 'Content strategy',
    heading: 'Structure content for extraction',
    body: 'AI engines extract answers by pattern. Pages that lead with direct answers, use question-style headings, and organize information into scannable blocks get cited more consistently than dense prose — regardless of word count.',
    bullets: [
      'H2/H3 as real questions: "What is X?" not "Overview of X"',
      'First sentence of each section: a complete direct answer',
      'Paragraphs: 2–4 sentences max; tables for comparisons; bullets for lists',
      'TL;DR at the top — AI often extracts from summaries before body copy',
    ],
    cta: { label: 'Generate answer-ready content', to: '/app/prompt-intelligence' },
    learnMore: { label: 'Content structure guide', to: '/aeo#content' },
  },

  authority: {
    icon: Globe,
    accent: 'text-orange-400',
    label: 'Off-site authority',
    heading: 'Third-party mentions amplify citations',
    body: 'AI systems trust external references 6.5× more than self-referencing content. Getting mentioned in credible third-party sources is one of the highest-leverage moves in AEO and one of the hardest to replicate quickly.',
    bullets: [
      'Target: industry publications, analyst reports, press coverage, directories',
      'Shareable primary research (surveys, benchmarks) generates organic external mentions',
      'Author bios with verifiable credentials boost E-E-A-T signals directly',
      'Wikidata, Crunchbase, LinkedIn — entity presence reinforces trust',
    ],
    cta: { label: 'Check what sites say about you', to: '/app/brand-integrity' },
    learnMore: { label: 'Authority signals', to: '/aeo#authority' },
  },

  metrics: {
    icon: Zap,
    accent: 'text-cyan-400',
    label: 'AEO metrics',
    heading: 'How to measure AI citation performance',
    body: "AEO uses different signals than SEO. Rankings and traffic are output metrics for search. For AI citation, you track upstream signals: how often you're cited, how much of the topic space you own, and how accurately AI represents your content.",
    bullets: [
      'Citation Rate — % of relevant queries where your site is cited',
      'Share of Voice (SoV) — your citation share vs. competitors on a topic',
      'Citation Depth — accuracy and detail level of the cited content',
      "CITE LEDGER Score — AiVIS.biz's 0–100 pre-citation readiness composite",
    ],
    cta: { label: 'View my score history', to: '/app/audits' },
    learnMore: { label: 'Metrics guide', to: '/aeo#metrics' },
  },

  'tech-saas': {
    icon: Code2,
    accent: 'text-sky-400',
    label: 'Tech & SaaS AEO',
    heading: 'AEO for developer-first products',
    body: 'Developers and technical buyers use AI as a primary research tool for queries like "best vector database 2026" or "self-hosted AI alternatives." Getting cited on these prompts directly impacts sign-ups and sales cycles — before a user ever visits your site.',
    bullets: [
      'Docs and pricing pages are your highest-leverage AEO targets — audit these first',
      'SoftwareApplication + TechArticle schema have the highest citation lift for SaaS',
      'Add an llms.txt pointing to changelog, comparison tables, integration guides, benchmarks',
      'Comparison content with real benchmarks earns 3–6× more citations than feature pages',
      'Target 30–55% Citation Share of Voice in your core category within 90 days',
    ],
    cta: { label: 'Tech & SaaS AEO Playbook', to: '/aeo-saas' },
    learnMore: { label: 'Run docs + pricing audit', to: '/scan' },
  },
};

// ─── Component ────────────────────────────────────────────────────────────────

export default function AeoContextPanel({
  score,
  variant: variantProp,
  scoreFamily,
  dismissible = false,
  onDismiss,
  className = '',
  collapsed: initialCollapsed = false,
}: AeoContextPanelProps) {
  const variant = deriveVariant(score, variantProp);
  const content = CONTENT[variant];
  const Icon = content.icon;
  const [open, setOpen] = useState(!initialCollapsed);
  const [dismissed, setDismissed] = useState(false);

  if (dismissed) return null;

  const handleDismiss = () => {
    setDismissed(true);
    onDismiss?.();
  };

  return (
    <div
      className={`rounded-2xl border border-white/8 bg-white/[0.025] overflow-hidden ${className}`}
    >
      {/* Header — always visible */}
      <div
        className="flex items-center gap-3 px-4 py-3 cursor-pointer select-none"
        onClick={() => setOpen((v) => !v)}
        role="button"
        aria-expanded={open}
        tabIndex={0}
        onKeyDown={(e) => e.key === 'Enter' && setOpen((v) => !v)}
      >
        <div
          className={`shrink-0 flex items-center justify-center w-7 h-7 rounded-lg bg-white/5 border border-white/8`}
        >
          <Icon className={`w-3.5 h-3.5 ${content.accent}`} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className={`text-[9px] font-bold uppercase tracking-widest ${content.accent}`}>
              {content.label}
            </span>
            {scoreFamily && (
              <span className="text-[9px] text-white/30 font-medium">· {scoreFamily}</span>
            )}
          </div>
          <p className="text-xs font-medium text-white/70 leading-tight mt-0.5">
            {content.heading}
          </p>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {dismissible && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleDismiss();
              }}
              className="p-1 rounded hover:bg-white/8 transition text-white/30 hover:text-white/60"
              aria-label="Dismiss"
            >
              <X className="w-3 h-3" />
            </button>
          )}
          <ChevronDown
            className={`w-3.5 h-3.5 text-white/25 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
          />
        </div>
      </div>

      {/* Body */}
      {open && (
        <div className="border-t border-white/5 px-4 pb-4 pt-3">
          <p className="text-[12px] text-white/60 leading-relaxed mb-3">{content.body}</p>

          <ul className="space-y-1.5 mb-4">
            {content.bullets.map((b, i) => (
              <li key={i} className="flex items-start gap-2 text-[12px] text-white/70">
                <Info className={`w-3 h-3 shrink-0 mt-0.5 ${content.accent} opacity-70`} />
                {b}
              </li>
            ))}
          </ul>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              to={content.cta.to}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] font-semibold transition
                border-[#f4b860]/25 bg-[#f4b860]/8 text-[#f4b860] hover:bg-[#f4b860]/15`}
            >
              {content.cta.label}
              <ArrowRight className="w-3 h-3" />
            </Link>
            {content.learnMore && (
              <Link
                to={content.learnMore.to}
                className="inline-flex items-center gap-1 text-[11px] text-white/35 hover:text-white/60 transition"
              >
                <BookOpen className="w-3 h-3" />
                {content.learnMore.label}
              </Link>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Inline micro-variant — just a labeled tip line with an expand chevron.
 * Drop into any card footer or tooltip area.
 */
export function AeoTip({
  variant = 'overview',
  className = '',
}: {
  variant?: AeoContextVariant;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const content = CONTENT[variant];
  const Icon = content.icon;
  return (
    <div className={className}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1.5 text-[10px] text-white/30 hover:text-white/55 transition"
      >
        <Icon className={`w-3 h-3 ${content.accent}`} />
        <span>
          {content.label}: {content.heading}
        </span>
        <ChevronDown
          className={`w-3 h-3 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open && (
        <div className="mt-2 rounded-xl border border-white/6 bg-white/[0.025] p-3">
          <p className="text-[11px] text-white/55 leading-relaxed mb-2">{content.body}</p>
          <Link
            to={content.cta.to}
            className="inline-flex items-center gap-1 text-[10px] text-[#f4b860] hover:underline"
          >
            {content.cta.label} <ArrowRight className="w-2.5 h-2.5" />
          </Link>
        </div>
      )}
    </div>
  );
}

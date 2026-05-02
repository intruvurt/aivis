import React, { useState, useCallback, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';
import { useEffectiveTheme } from '../stores/settingsStore';
import { useAnalysisStore } from '../stores/analysisStore';
import CitationTracker from '../components/CitationTracker';
import {
  Globe,
  Eye,
  Search,
  BarChart3,
  Target,
  TrendingUp,
  ArrowRight,
  Layers3,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  MessageSquare,
  Brain,
  Loader2,
  ExternalLink,
} from 'lucide-react';
import { meetsMinimumTier } from '@shared/types';
import { usePageMeta } from '../hooks/usePageMeta';
import UpgradeWall from '../components/UpgradeWall';
import PlatformProofLoopCard from '../components/PlatformProofLoopCard';
import { normalizePublicUrlInput } from '../utils/targetKey';
import PageQASection from '../components/PageQASection';
import { buildFaqSchema, buildWebPageSchema } from '../lib/seoSchema';

/* ── Static data ────────────────────────────────────── */
const AI_PLATFORMS = [
  { name: 'ChatGPT', color: 'ui-accent-text-strong', desc: 'Answer engine source under test' },
  { name: 'Perplexity', color: 'text-cyan-400', desc: 'Search-grounded answer source under test' },
  { name: 'Claude', color: 'text-violet-400', desc: 'Long-form answer source under test' },
  {
    name: 'Google AI',
    color: 'ui-accent-text-strong',
    desc: 'AI Overview and Gemini source under test',
  },
];

const PRESENCE_SIGNALS = [
  {
    icon: Eye,
    label: 'Direct Mention',
    detail: 'Your brand name appears explicitly in the AI-generated answer.',
  },
  {
    icon: ExternalLink,
    label: 'Citation Link',
    detail: 'The AI links to or references your domain as a source.',
  },
  {
    icon: MessageSquare,
    label: 'Contextual Reference',
    detail: 'Your brand is described or paraphrased without direct naming.',
  },
  {
    icon: AlertTriangle,
    label: 'Competitor Displacement',
    detail: 'A competitor appears in the answer space where you should be.',
  },
];

const VALUE_CARDS = [
  {
    icon: Globe,
    title: 'Gap: Missing presence on priority prompts',
    detail:
      'Identify prompts where your entity is absent or displaced when users ask category-defining questions.',
  },
  {
    icon: BarChart3,
    title: 'Evidence: Citation-state by prompt and engine',
    detail:
      'Capture direct mentions, citation links, uncited references, and competitor displacement as auditable records.',
  },
  {
    icon: Target,
    title: 'Fix: Evidence-linked remediation path',
    detail:
      'Map each missing or weak citation state to corrective actions in content structure, schema, and entity clarity.',
  },
  {
    icon: TrendingUp,
    title: 'Verification: Re-scan to prove lift',
    detail:
      'Re-run the same prompts and confirm citation-state movement from absent/uncited toward cited presence.',
  },
];

const WORKFLOW_STEPS = [
  {
    step: 1,
    label: 'Define scope',
    detail:
      'Provide a target URL to anchor entity extraction and prompt generation around your actual public surface.',
  },
  {
    step: 2,
    label: 'Run evidence capture',
    detail:
      'Execute prompts across AI engines and supporting search sources to collect answer-level citation evidence.',
  },
  {
    step: 3,
    label: 'Classify citation state',
    detail:
      'Label each result as cited, uncited, absent, or displaced so evidence can be traced to a concrete state.',
  },
  {
    step: 4,
    label: 'Generate fix graph',
    detail:
      'Attach corrective actions to every failing state so remediation is measurable and repeatable on re-scan.',
  },
];

const TIER_PATH = [
  {
    tier: 'Starter',
    title: 'Diagnostic baseline',
    detail:
      'Measure where citation-state fails and where competitor displacement is currently winning the answer surface.',
  },
  {
    tier: 'Signal',
    title: 'Cross-model validation',
    detail:
      'Strengthen confidence with triple-check verification, trend confidence, and cross-engine consistency checks.',
  },
  {
    tier: 'Score Fix',
    title: 'Remediation execution',
    detail:
      'Deploy evidence-linked fixes that target the exact prompts and states where citation fidelity is currently failing.',
  },
];

const ANSWER_PRESENCE_FAQ = [
  {
    question: 'What is Answer Presence tracking?',
    answer:
      'Answer Presence is a diagnostic layer that classifies your citation state across major answer engines. It records whether your entity is cited, uncited, absent, or displaced so each finding can be tied to a corrective action.',
  },
  {
    question: 'Which AI platforms are scanned?',
    answer:
      'The scan evaluates ChatGPT, Perplexity, Claude, and Google AI surfaces. Each engine is measured with the same prompt set to produce comparable citation-state evidence.',
  },
  {
    question: 'What is competitor displacement?',
    answer:
      'Competitor displacement is a failed citation outcome where another entity occupies the answer slot your brand should own. The report identifies the exact prompts, engines, and evidence traces involved.',
  },
  {
    question: 'What tier do I need for Answer Presence?',
    answer:
      'Answer Presence starts at Starter for diagnostic coverage. Alignment adds scheduling and multi-scan history. Signal adds triple-model validation, and Score Fix executes remediation tied to evidence from failed citation states.',
  },
  {
    question: 'How do I improve my answer presence?',
    answer:
      'Use the Gap -> Evidence -> Fix path: identify failing prompts, apply evidence-linked remediation, and rerun the same prompts to verify citation-state improvement.',
  },
];

export default function AnswerPresencePage() {
  const navigate = useNavigate();
  const { token, isAuthenticated, user } = useAuthStore();
  const effectiveTheme = useEffectiveTheme();
  const isLightTheme = effectiveTheme === 'light';
  const latestResult = useAnalysisStore((s) => s.result);

  usePageMeta({
    title: 'Answer Presence Engine - AI Platform Visibility',
    description:
      'Classify citation state across AI answer engines and map each absence or displacement to evidence-linked remediation.',
    path: '/answer-presence',
    structuredData: [
      buildWebPageSchema({
        path: '/answer-presence',
        name: 'AI Answer Presence Engine | AiVIS.biz',
        description:
          'Evidence-led answer visibility diagnostics that classify citation state and produce corrective action paths.',
      }),
      buildFaqSchema(ANSWER_PRESENCE_FAQ, { path: '/answer-presence' }),
    ],
  });

  React.useEffect(() => {
    if (!isAuthenticated) navigate('/auth?mode=signin');
  }, [isAuthenticated, navigate]);

  const userTier = (user?.tier as any) || 'observer';
  const hasAccess = meetsMinimumTier(userTier, 'starter');

  const pageTitleClass = isLightTheme ? 'text-slate-900' : 'text-white';
  const bodyTextClass = isLightTheme ? 'text-slate-600' : 'text-white/50';
  const mutedTextClass = isLightTheme ? 'text-slate-500' : 'text-white/45';
  const sectionCardClass = isLightTheme
    ? 'rounded-xl border border-slate-200 bg-white'
    : 'rounded-xl border border-slate-700 bg-slate-900';
  const inputClass = isLightTheme
    ? 'w-full pl-10 pr-4 py-3 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder-slate-400 focus:outline-none focus:border-orange-400 focus:ring-1 focus:ring-orange-400/25 transition'
    : 'w-full pl-10 pr-4 py-3 rounded-xl border border-slate-700 bg-slate-950 text-white placeholder-white/30 focus:outline-none focus:border-orange-400 focus:ring-1 focus:ring-orange-400/25 transition';

  const defaultUrl = latestResult?.url || '';
  const [urlInput, setUrlInput] = useState(defaultUrl);
  const [activeUrl, setActiveUrl] = useState(defaultUrl);
  const trackerRef = useRef<HTMLDivElement>(null);

  const handleUrlSubmit = useCallback(
    (e?: React.FormEvent) => {
      e?.preventDefault();
      const normalized = normalizePublicUrlInput(urlInput.trim());
      if (!normalized) return;
      setActiveUrl(normalized);
      setTimeout(() => trackerRef.current?.scrollIntoView({ behavior: 'smooth' }), 100);
    },
    [urlInput]
  );

  /* ── Upgrade wall for observer tier ── */
  if (!hasAccess) {
    return (
      <div className={`answer-presence-page ${isLightTheme ? 'answer-presence-page--light' : ''}`}>
        <div className="py-16">
          <h1 className={`text-2xl font-semibold mb-4 ${pageTitleClass}`}>
            Answer Presence Engine
          </h1>
          <p
            className={`text-lg mb-8 max-w-2xl ${isLightTheme ? 'text-slate-600' : 'text-white/60'}`}
          >
            Gap: your entity is absent or displaced on high-intent prompts. Evidence: this engine
            records citation-state across major answer systems. Fix: each failing state maps to
            remediation actions you can execute and verify on re-scan.
          </p>
          <UpgradeWall
            feature="Answer Presence Engine"
            description="Unlock evidence-linked citation diagnostics and remediation pathways."
            requiredTier="alignment"
          />

          {/* AI Platforms */}
          <div className="mt-12">
            <h2 className={`text-lg font-bold mb-4 ${pageTitleClass}`}>
              Evidence sources monitored
            </h2>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {AI_PLATFORMS.map((platform) => (
                <div key={platform.name} className={`${sectionCardClass} p-4 text-center`}>
                  <p className={`font-bold text-sm ${platform.color}`}>{platform.name}</p>
                  <p
                    className={`text-[11px] mt-1 ${isLightTheme ? 'text-slate-500' : 'text-white/40'}`}
                  >
                    {platform.desc}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Presence signal types */}
          <div className="mt-10">
            <h2 className={`text-lg font-bold mb-4 ${pageTitleClass}`}>Citation-state signals</h2>
            <div className="grid sm:grid-cols-2 gap-4">
              {PRESENCE_SIGNALS.map((signal) => (
                <div key={signal.label} className={`flex gap-3 ${sectionCardClass} p-4`}>
                  <signal.icon className="w-5 h-5 text-cyan-400 flex-shrink-0 mt-0.5" />
                  <div>
                    <p className={`font-semibold text-sm ${pageTitleClass}`}>{signal.label}</p>
                    <p className={`text-xs leading-relaxed ${mutedTextClass}`}>{signal.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Value cards */}
          <div className="mt-10 grid sm:grid-cols-2 gap-6">
            {VALUE_CARDS.map((card) => (
              <div key={card.title} className={`${sectionCardClass} p-6`}>
                <card.icon className="w-8 h-8 text-cyan-400 mb-3" />
                <h3 className={`font-semibold mb-2 ${pageTitleClass}`}>{card.title}</h3>
                <p className={`text-sm leading-relaxed ${bodyTextClass}`}>{card.detail}</p>
              </div>
            ))}
          </div>

          {/* Tier progression */}
          <div className="mt-12">
            <h2 className={`text-xl font-bold mb-6 ${pageTitleClass}`}>Tier progression</h2>
            <div className="space-y-4">
              {TIER_PATH.map((t, i) => (
                <div key={t.tier} className="flex gap-4 items-start">
                  <div className="flex-shrink-0 w-8 h-8 rounded-full bg-cyan-500/20 border border-cyan-400/30 flex items-center justify-center text-cyan-300 text-sm font-bold">
                    {i + 1}
                  </div>
                  <div>
                    <p className={`font-semibold ${pageTitleClass}`}>
                      {t.tier} - {t.title}
                    </p>
                    <p className={`text-sm ${bodyTextClass}`}>{t.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* ── Main page for Alignment+ ── */
  /* ── Main page for Starter+ ── */
  return (
    <div
      className={`answer-presence-page space-y-6 ${isLightTheme ? 'answer-presence-page--light' : ''}`}
    >
      <div className="max-w-6xl">
        {/* Header */}
        <div className="flex items-center gap-3 mb-2">
          <h1 className={`text-xl font-semibold ${pageTitleClass}`}>Answer Presence Engine</h1>
          <span className="ml-auto px-2 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/25 text-cyan-300 text-[10px] font-bold uppercase tracking-widest">
            Starter+
          </span>
        </div>
        <p className={`text-sm mb-8 max-w-2xl ${bodyTextClass}`}>
          Gap: detect where your entity fails to appear. Evidence: capture citation-state by prompt
          and engine. Fix: execute corrective actions and verify outcome shifts on re-scan.
        </p>

        {/* Platform overview */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-10">
          {AI_PLATFORMS.map((platform) => (
            <div key={platform.name} className={`${sectionCardClass} p-4`}>
              <p className={`font-bold text-sm ${platform.color}`}>{platform.name}</p>
              <p
                className={`text-[11px] mt-1 ${isLightTheme ? 'text-slate-500' : 'text-white/40'}`}
              >
                {platform.desc}
              </p>
            </div>
          ))}
        </div>

        {/* URL input form */}
        <form onSubmit={handleUrlSubmit} className="mb-10">
          <div className="flex gap-3">
            <div className="flex-1 relative">
              <Globe
                className={`absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 ${isLightTheme ? 'text-slate-400' : 'text-white/30'}`}
              />
              <input
                type="text"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="Enter URL to generate Gap -> Evidence -> Fix citation diagnostics..."
                className={inputClass}
              />
            </div>
            <button
              type="submit"
              disabled={!urlInput.trim()}
              className="px-6 py-3 rounded-xl bg-gradient-to-r from-cyan-600 to-[color:var(--accent-primary)] text-white font-semibold hover:from-cyan-500 hover:to-[color:var(--accent-primary-hover)] disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center gap-2"
            >
              <Eye className="w-4 h-4" />
              Scan Presence
            </button>
          </div>
        </form>

        {/* Citation tracker (reuses existing component) */}
        {activeUrl && (
          <div ref={trackerRef} className="mb-10">
            <CitationTracker url={activeUrl} token={token ?? undefined} userTier={userTier} />
          </div>
        )}

        {/* Empty state */}
        {!activeUrl && (
          <div className="text-center py-16">
            <Globe className="w-12 h-12 text-cyan-400/40 mx-auto mb-4" />
            <h3
              className={`text-lg font-semibold mb-2 ${isLightTheme ? 'text-slate-700' : 'text-white/70'}`}
            >
              Enter a URL to scan answer presence
            </h3>
            <p
              className={`text-sm max-w-md mx-auto ${isLightTheme ? 'text-slate-500' : 'text-white/40'}`}
            >
              The Answer Presence Engine runs your URL through AI platforms and web search engines
              to classify citation-state and return evidence-linked corrective actions.
            </p>
          </div>
        )}

        {/* How it works */}
        <div className="mt-12">
          <h2 className={`text-xl font-bold mb-6 flex items-center gap-2 ${pageTitleClass}`}>
            <Layers3 className="w-5 h-5 text-cyan-400" />
            Gap → Evidence → Fix execution
          </h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {WORKFLOW_STEPS.map((step) => (
              <div key={step.step} className={`${sectionCardClass} p-5`}>
                <div className="w-8 h-8 rounded-full bg-cyan-500/20 border border-cyan-400/30 flex items-center justify-center text-cyan-300 text-sm font-bold mb-3">
                  {step.step}
                </div>
                <h3 className={`font-semibold text-sm mb-1 ${pageTitleClass}`}>{step.label}</h3>
                <p className={`text-xs leading-relaxed ${mutedTextClass}`}>{step.detail}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Cross-links */}
        <div className="mt-10">
          <PlatformProofLoopCard />
        </div>

        <div className="mt-8 flex flex-wrap gap-3">
          <Link
            to="/app/prompt-intelligence"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-violet-400/20 bg-violet-500/10 text-violet-300 text-sm font-medium hover:bg-violet-500/20 transition"
          >
            <Brain className="w-4 h-4" /> Prompt Intelligence <ArrowRight className="w-3.5 h-3.5" />
          </Link>
          <Link
            to="/app/citations"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-violet-400/20 bg-violet-500/10 text-violet-300 text-sm font-medium hover:bg-violet-500/20 transition"
          >
            <Eye className="w-4 h-4" /> Citation Intelligence <ArrowRight className="w-3.5 h-3.5" />
          </Link>
          <Link
            to="/app/brand-integrity"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border ui-accent-border-soft ui-accent-bg-soft ui-accent-text text-sm font-medium hover:bg-[color:var(--accent-bg-strong)] transition"
          >
            <CheckCircle2 className="w-4 h-4" /> Brand Integrity{' '}
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      <PageQASection
        items={ANSWER_PRESENCE_FAQ}
        heading="Understanding citation-state diagnostics"
        className="mt-6"
      />
    </div>
  );
}

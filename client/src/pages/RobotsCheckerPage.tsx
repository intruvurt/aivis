import { useState, useCallback, FormEvent } from 'react';
import { motion } from 'framer-motion';
import { checkRobotsAccess } from '../api.js';
import type { RobotsAccessResult, RobotsBotDirective } from '@aivis/shared-types';
import { usePageMeta } from '../hooks/usePageMeta.js';
import FeatureInstruction from '../components/FeatureInstruction.js';
import ConversionCTA from '../components/ConversionCTA.js';
import PageQASection from '../components/PageQASection.js';
import { buildFaqSchema, buildWebPageSchema } from '../lib/seoSchema.js';

const ROBOTS_FAQ = [
  {
    question: 'Which AI bots should be allowed to crawl my site?',
    answer:
      'AI companies now run separate agents for training, search indexing, and user-requested fetches. The search agents that decide whether you can appear in AI answers are OAI-SearchBot (ChatGPT search), Claude-SearchBot (Claude), and PerplexityBot (Perplexity). GPTBot and ClaudeBot are training crawlers: blocking them opts you out of model training but does not remove you from ChatGPT or Claude search. Google-Extended is a robots.txt token, not a crawler, and Google says it does not affect Search inclusion or ranking, including AI Overviews. The most common mistake is a wildcard block (User-agent: *) that catches search agents with no group of their own.',
  },
  {
    question: 'What is the difference between robots.txt, meta robots, and X-Robots-Tag?',
    answer:
      "robots.txt is a file-level directive that tells crawlers which paths to visit. Meta robots is an HTML tag (<meta name='robots' content='...'>) that controls indexing and following for individual pages. X-Robots-Tag is an HTTP response header that applies the same controls to any file type including PDFs and images. For AI visibility, the X-Robots-Tag header check matters because AI crawlers that process documents and data files will respect it at the file level, not just at the HTML document level.",
  },
  {
    question: 'Can blocking AI bots protect my content?',
    answer:
      'Blocking AI bots prevents your content from being used as a real-time training or retrieval source by those specific platforms. However, the trade-off is complete exclusion from AI-generated answers on those platforms. This is a legitimate choice for content-sensitive publishers, but it means any brand queries, product questions, or category-level informational searches on ChatGPT or Perplexity will not surface your content as a source. For most businesses, the visibility benefit of AI indexing significantly outweighs the training data concern.',
  },
  {
    question: "What does 'no index' mean for AI visibility?",
    answer:
      'A noindex directive (via meta robots or X-Robots-Tag) tells search engines and crawlers not to include the page in their index. Most AI answer platforms respect noindex signals, meaning noindexed pages will not be cited in AI-generated answers. If you have pages designated as noindex for SEO reasons (thin content, duplicate pages, staging URLs) but want those pages to be considered for AI citation, you will need to re-evaluate whether the noindex is intentional or was applied broadly.',
  },
  {
    question: 'What is the canonical tag and does it affect AI citations?',
    answer:
      "The canonical tag (<link rel='canonical'>) signals which version of a page is the authoritative URL when multiple versions exist. AI crawlers generally respect canonical URLs, meaning a page declared as a duplicate will typically not receive direct citations, the canonical version will. If your site has pagination, print versions, or tracking-parameter URLs generating duplicate content, proper canonicalization ensures AI citation authority consolidates on your primary page rather than being split or attributed to a non-preferred URL.",
  },
];

const HISTORY_KEY = 'aivis-robots-checks';

type RobotsResult = RobotsAccessResult;

function gradeColor(g: string) {
  if (g === 'A') return 'text-emerald-400';
  if (g === 'B') return 'text-sky-400';
  if (g === 'C') return 'text-amber-400';
  if (g === 'D') return 'text-orange-400';
  return 'text-red-400';
}

function gradeBg(g: string) {
  if (g === 'A') return 'from-emerald-500/20 to-emerald-500/5 border-emerald-500/30';
  if (g === 'B') return 'from-sky-500/20 to-sky-500/5 border-sky-500/30';
  if (g === 'C') return 'from-amber-500/20 to-amber-500/5 border-amber-500/30';
  if (g === 'D') return 'from-orange-500/20 to-orange-500/5 border-orange-500/30';
  return 'from-red-500/20 to-red-500/5 border-red-500/30';
}

function statusColor(s: string) {
  if (s === 'allowed') return 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10';
  if (s === 'blocked') return 'text-red-400 border-red-500/30 bg-red-500/10';
  return 'text-white/40 border-white/10 bg-white/5';
}

function statusIcon(s: string) {
  if (s === 'allowed') return '✓';
  if (s === 'blocked') return '✗';
  return '?';
}

export default function RobotsCheckerPage() {
  usePageMeta({
    title: 'AI Crawler Access Checker \u2014 Robots.txt Audit for AI Bots',
    description:
      'Free tool to check if GPTBot, ClaudeBot, Googlebot, and 20 other AI crawlers can access your site. Audit robots.txt, meta robots, and X-Robots-Tag directives.',
    path: '/tools/robots-checker',
    structuredData: [
      buildWebPageSchema({
        path: '/tools/robots-checker',
        name: 'AI Crawler Access Checker \u2014 Robots.txt Audit | AiVIS Cite Ledger',
        description:
          'Check if GPTBot, ClaudeBot, PerplexityBot, and other AI crawlers can access your site. Free robots.txt and meta robots audit tool.',
      }),
      buildFaqSchema(ROBOTS_FAQ, { path: '/tools/robots-checker' }),
    ],
  });

  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<RobotsResult | null>(null);
  const [error, setError] = useState('');
  const [history, setHistory] = useState<RobotsResult[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    } catch {
      return [];
    }
  });

  const run = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      const trimmed = url.trim();
      if (!trimmed) return;
      setLoading(true);
      setError('');
      setResult(null);
      try {
        const resp = await checkRobotsAccess({ url: trimmed });
        if (!resp.success) {
          throw new Error(resp.error || 'Robots access check did not return a result.');
        }
        const result = resp.result;
        if (!result) {
          throw new Error('Robots access check did not return a result.');
        }
        setResult(result);
        const updated = [result, ...history.filter((h) => h.url !== result.url)].slice(0, 20);
        setHistory(updated);
        localStorage.setItem(HISTORY_KEY, JSON.stringify(updated));
      } catch (err: any) {
        setError(err?.message || 'Failed to check robots access');
      } finally {
        setLoading(false);
      }
    },
    [url, history]
  );

  const exportJson = () => {
    if (!result) return;
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `robots-checker-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <>
      <div>
        {/* Hero */}
        <section className="relative py-16 px-4 overflow-hidden">
          <div className="absolute inset-0 bg-gradient-to-b from-cyan-600/8 via-transparent to-transparent" />
          <div className="relative text-center">
            <div className="inline-flex items-center gap-2 rounded-full border border-cyan-400/20 bg-cyan-500/10 px-4 py-1.5 text-sm text-cyan-300 mb-6">
              Free Tool - No Account Required
            </div>
            <h1 className="text-4xl md:text-5xl font-bold text-white mb-4">
              AI Crawler
              <br />
              <span className="bg-gradient-to-r from-cyan-400 to-teal-400 bg-clip-text text-transparent">
                Access Checker
              </span>
            </h1>
            <p className="text-lg text-white/60 max-w-2xl mx-auto">
              Find out which AI bots can access your content. Audit robots.txt for GPTBot,
              ClaudeBot, Google-Extended, PerplexityBot, and 19 more AI crawlers.
            </p>
          </div>
        </section>

        <div className="px-4 pb-4">
          <FeatureInstruction
            headline="How to use AI Crawler Access Checker"
            steps={[
              'Enter a URL to scan its robots.txt and meta directives',
              'Review which AI bots are allowed, blocked, or unspecified',
              'Pay attention to critical bots like GPTBot and ClaudeBot',
              'Update your robots.txt to allow the crawlers you want citing you',
            ]}
            benefit="If AI crawlers are blocked, your content can never appear in AI-generated answers, even if it's the best source."
            accentClass="text-cyan-400 border-cyan-500/30 bg-cyan-500/[0.06]"
            defaultCollapsed
          />
        </div>

        {/* Form */}
        <section className="px-4 pb-8">
          <form onSubmit={run} className="flex gap-3">
            <input
              type="text"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="example.com"
              className="flex-1 rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-white placeholder-white/30 focus:outline-none focus:border-cyan-400/50 focus:ring-1 focus:ring-cyan-400/30"
            />
            <button
              type="submit"
              disabled={loading}
              className="rounded-xl bg-gradient-to-r from-cyan-500 to-teal-500 px-6 py-3 font-semibold text-white shadow-lg hover:shadow-cyan-500/25 disabled:opacity-50 transition-all"
            >
              {loading ? 'Checking…' : 'Check Access'}
            </button>
          </form>
          {error && <p className="mt-3 text-sm text-red-400">{error}</p>}
        </section>

        {/* Results */}
        {result && (
          <motion.section
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="px-4 pb-16 space-y-8"
          >
            {/* Score hero */}
            <div className={`rounded-2xl border bg-gradient-to-br p-6 ${gradeBg(result.grade)}`}>
              <div className="flex items-center justify-between flex-wrap gap-4">
                <div>
                  <p className="text-sm text-white/50 mb-1">AI Crawler Accessibility</p>
                  <div className="flex items-baseline gap-3">
                    <span className={`text-5xl font-black ${gradeColor(result.grade)}`}>
                      {result.grade}
                    </span>
                    <span className="text-2xl font-bold text-white">{result.score}/100</span>
                  </div>
                  <p className="text-sm text-white/50 mt-2">{result.url}</p>
                </div>
                <div className="flex gap-3 text-sm">
                  <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/20 px-4 py-2 text-center">
                    <p className="text-white/50 text-xs">Allowed</p>
                    <p className="text-emerald-400 font-bold text-lg">{result.summary.allowed}</p>
                  </div>
                  <div className="rounded-lg bg-red-500/10 border border-red-500/20 px-4 py-2 text-center">
                    <p className="text-white/50 text-xs">Blocked</p>
                    <p className="text-red-400 font-bold text-lg">{result.summary.blocked}</p>
                  </div>
                  <div className="rounded-lg bg-white/5 border border-white/10 px-4 py-2 text-center">
                    <p className="text-white/50 text-xs">Unspecified</p>
                    <p className="text-white/40 font-bold text-lg">{result.summary.notSpecified}</p>
                  </div>
                </div>
              </div>
            </div>

            {/* Issues */}
            {result.issues.length > 0 && (
              <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-6">
                <h2 className="text-lg font-bold text-white mb-4">
                  Issues Found ({result.issues.length})
                </h2>
                <ul className="space-y-2">
                  {result.issues.map((issue, i) => (
                    <li key={i} className="flex items-start gap-3 text-sm">
                      <span className="mt-0.5 w-5 h-5 rounded-full bg-red-500/20 border border-red-500/30 flex items-center justify-center text-red-400 text-xs font-bold shrink-0">
                        !
                      </span>
                      <span className="text-white/70">{issue}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Bot directory */}
            <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-6">
              <h2 className="text-lg font-bold text-white mb-4">
                AI Crawler Directory ({result.robots.length} bots)
              </h2>
              <div className="space-y-2">
                {/* Critical bots first */}
                {result.robots
                  .sort((a, b) => (b.critical ? 1 : 0) - (a.critical ? 1 : 0))
                  .map((bot, i) => (
                    <div
                      key={i}
                      className={`flex items-center gap-4 rounded-xl border px-4 py-3 ${statusColor(bot.status)}`}
                    >
                      <span className="text-lg font-bold w-6 text-center">
                        {statusIcon(bot.status)}
                      </span>
                      <div className="flex-1 min-w-0">
                        <p className="font-semibold text-sm">
                          {bot.name}
                          {bot.critical && (
                            <span className="ml-2 text-xs opacity-60 font-normal">Critical</span>
                          )}
                        </p>
                        <p className="text-xs opacity-60 truncate">{bot.owner}</p>
                      </div>
                      <span className="text-xs font-mono uppercase opacity-70">{bot.status}</span>
                      <span
                        className={`ml-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-black/30 text-sm font-black ${gradeColor(bot.grade)}`}
                        title={`Crawler readiness ${bot.score}/100`}
                        aria-label={`${bot.name} grade ${bot.grade}`}
                      >
                        {bot.grade}
                      </span>
                    </div>
                  ))}
              </div>
            </div>

            {/* Meta directives */}
            <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-6">
              <h2 className="text-lg font-bold text-white mb-4">Page-Level Directives</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rounded-xl border border-white/10 bg-white/5 p-4">
                  <p className="text-xs text-white/50 mb-2">Meta Robots</p>
                  <p className="text-sm text-white/80 font-mono">
                    {result.meta.metaRobots || 'Not set'}
                  </p>
                  <div className="mt-2 flex gap-2">
                    {result.meta.metaNoindex && (
                      <span className="text-xs rounded bg-red-500/20 text-red-400 px-2 py-0.5">
                        noindex
                      </span>
                    )}
                    {result.meta.metaNofollow && (
                      <span className="text-xs rounded bg-orange-500/20 text-orange-400 px-2 py-0.5">
                        nofollow
                      </span>
                    )}
                    {!result.meta.metaNoindex &&
                      !result.meta.metaNofollow &&
                      result.meta.metaRobots && (
                        <span className="text-xs rounded bg-emerald-500/20 text-emerald-400 px-2 py-0.5">
                          OK
                        </span>
                      )}
                  </div>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/5 p-4">
                  <p className="text-xs text-white/50 mb-2">X-Robots-Tag Header</p>
                  <p className="text-sm text-white/80 font-mono">
                    {result.meta.xRobotsTag || 'Not set'}
                  </p>
                  <div className="mt-2 flex gap-2">
                    {result.meta.headerNoindex && (
                      <span className="text-xs rounded bg-red-500/20 text-red-400 px-2 py-0.5">
                        noindex
                      </span>
                    )}
                    {result.meta.headerNofollow && (
                      <span className="text-xs rounded bg-orange-500/20 text-orange-400 px-2 py-0.5">
                        nofollow
                      </span>
                    )}
                    {!result.meta.headerNoindex &&
                      !result.meta.headerNofollow &&
                      result.meta.xRobotsTag && (
                        <span className="text-xs rounded bg-emerald-500/20 text-emerald-400 px-2 py-0.5">
                          OK
                        </span>
                      )}
                  </div>
                </div>
              </div>
            </div>

            {/* Actions */}
            <div className="flex gap-3">
              <button
                onClick={exportJson}
                className="rounded-xl border border-white/10 bg-white/5 px-5 py-2.5 text-sm text-white/70 hover:bg-white/10 transition"
              >
                Export JSON
              </button>
            </div>
          </motion.section>
        )}

        {/* History */}
        {history.length > 0 && !loading && (
          <section className="px-4 pb-16">
            <h2 className="text-lg font-bold text-white mb-4">Recent Checks</h2>
            <div className="space-y-2">
              {history.slice(0, 10).map((h, i) => (
                <button
                  key={i}
                  onClick={() => {
                    setUrl(h.url);
                    setResult(h);
                  }}
                  className="w-full flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.02] px-4 py-3 text-left hover:bg-white/5 transition"
                >
                  <span className="text-white/70 text-sm truncate">{h.url}</span>
                  <div className="flex items-center gap-3">
                    <span className="text-xs text-white/40">{h.summary.blocked} blocked</span>
                    <span className={`font-bold text-lg ${gradeColor(h.grade)}`}>{h.grade}</span>
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Educational: AI Crawler Access & robots.txt */}
        <section aria-label="About AI Robots Checker" className="px-4 pb-6 space-y-6 mt-8">
          <div className="rounded-2xl border border-white/10 bg-charcoal-deep p-6 space-y-4">
            <h2 className="text-lg font-semibold text-white">
              Why robots.txt Is Critical for AI Citation Access
            </h2>
            <p className="text-sm text-white/75 leading-relaxed">
              This tool audits your robots.txt file against 15 AI crawlers that power the major AI
              answer engines: GPTBot and ChatGPT-User (OpenAI / ChatGPT), ClaudeBot and
              Claude-SearchBot (Anthropic), Google-Extended (Gemini), PerplexityBot (Perplexity AI),
              YouBot (You.com), Applebot-Extended (Apple Intelligence), Amazonbot (Amazon Alexa),
              cohere-ai (Cohere), Meta-ExternalAgent and Meta-ExternalFetcher (Meta AI), Bytespider
              (ByteDance), Diffbot, and CCBot (Common Crawl, the training corpus used by most
              open-weight models). A site that blocks any of these crawlers cannot appear in that AI
              engine&apos;s answers, regardless of content quality.
            </p>
            <p className="text-sm text-white/75 leading-relaxed">
              There are three possible access states for each crawler:{' '}
              <strong className="text-white">Allowed</strong> (explicit or implicit permission to
              crawl all paths), <strong className="text-white">Blocked</strong> (a Disallow rule
              matches the crawler&apos;s user-agent), and{' '}
              <strong className="text-white">Not specified</strong> (no robot rules exist for this
              crawler, technically allowed by convention but not guaranteed). Explicitly allowed is
              always the safest and highest-signal state.
            </p>
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-rose-500/20 bg-rose-500/[0.04] p-5 space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-rose-400">
                Failing Example, F grade
              </p>
              <p className="text-sm text-white/70 leading-relaxed">
                A robots.txt containing{' '}
                <code className="text-white/85 bg-white/10 px-1 rounded text-xs">
                  User-agent: GPTBot
                </code>{' '}
                followed by{' '}
                <code className="text-white/85 bg-white/10 px-1 rounded text-xs">Disallow: /</code>.
                ChatGPT&apos;s crawler is completely locked out. Even if your content is the best
                answer to a user&apos;s query, ChatGPT cannot index or cite it. Competing pages
                without this rule will be cited instead.
              </p>
              <ul className="text-xs text-rose-300/80 space-y-1 list-disc pl-4">
                <li>
                  Blocking ChatGPT, Gemini, and Perplexity eliminates citations from the three
                  largest AI answer engines
                </li>
                <li>
                  Wildcard <code className="text-xs">User-agent: *</code> with Disallow blocks all
                  crawlers including AI
                </li>
                <li>
                  No meta robots tag fallback, browser renders content but AI cannot access it
                </li>
              </ul>
            </div>
            <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/[0.04] p-5 space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
                Passing Example, A grade
              </p>
              <p className="text-sm text-white/70 leading-relaxed">
                A robots.txt that explicitly lists each AI crawler with{' '}
                <code className="text-white/85 bg-white/10 px-1 rounded text-xs">Allow: /</code>,
                plus{' '}
                <code className="text-white/85 bg-white/10 px-1 rounded text-xs">
                  &lt;meta name=&quot;robots&quot; content=&quot;index, follow&quot;&gt;
                </code>{' '}
                on every page. All 15 AI crawlers can access and index your content. Citations are
                gated only by content quality and structured data, not by access restrictions.
              </p>
              <ul className="text-xs text-emerald-300/80 space-y-1 list-disc pl-4">
                <li>Explicit Allow per crawler, no ambiguity about crawl permissions</li>
                <li>Meta robots index/follow on HTML pages, belt-and-suspenders approach</li>
                <li>
                  X-Robots-Tag header absent or set to allow, headers don&apos;t override
                  permissions
                </li>
              </ul>
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-charcoal-deep p-6 space-y-4">
            <h3 className="text-base font-semibold text-white">How to Fix AI Crawler Blocking</h3>
            <dl className="space-y-4 text-sm">
              <div>
                <dt className="text-white/85 font-medium">
                  Remove per-bot Disallow rules for AI crawlers
                </dt>
                <dd className="text-white/60 mt-1">
                  If your robots.txt has individual{' '}
                  <code className="text-xs bg-white/10 px-1 rounded">
                    User-agent: GPTBot / Disallow: /
                  </code>{' '}
                  entries, remove or convert them to{' '}
                  <code className="text-xs bg-white/10 px-1 rounded">Allow: /</code>. Each AI engine
                  must be enabled separately, removing a wildcard block is not enough.
                </dd>
              </div>
              <div>
                <dt className="text-white/85 font-medium">Check X-Robots-Tag response headers</dt>
                <dd className="text-white/60 mt-1">
                  A page may have an open robots.txt but return{' '}
                  <code className="text-xs bg-white/10 px-1 rounded">X-Robots-Tag: noindex</code> in
                  its HTTP response headers. This silently blocks all crawlers, including AI, at the
                  HTTP level. Use the Server Headers Check tool to detect this.
                </dd>
              </div>
              <div>
                <dt className="text-white/85 font-medium">
                  Add explicit entries for newer AI crawlers
                </dt>
                <dd className="text-white/60 mt-1">
                  Meta-ExternalAgent, Claude-SearchBot, and Applebot-Extended are newer crawlers
                  that many older robots.txt files do not address. Add explicit{' '}
                  <code className="text-xs bg-white/10 px-1 rounded">User-agent / Allow: /</code>{' '}
                  blocks so there is no ambiguity as the AI ecosystem expands.
                </dd>
              </div>
            </dl>
          </div>
        </section>

        <ConversionCTA variant="free-tool" />
      </div>
      <PageQASection
        items={ROBOTS_FAQ}
        heading="Understanding AI crawler access and robots directives"
        className="mt-6"
      />
    </>
  );
}

import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { usePageMeta } from '../hooks/usePageMeta';

const NAV_LINKS = [
  { label: 'Why AI citation matters', href: '#why' },
  { label: 'How it works', href: '#how' },
  { label: 'Audit outputs', href: '#audit' },
  { label: 'Pricing', href: '/pricing' },
];

const AUDIT_FEATURES = [
  {
    title: 'Citation readiness, not rank readiness',
    description:
      'AiVIS.biz measures whether a page can be cited by modern answer engines, including GPT, Gemini, Perplexity, and Google AI Overviews.',
  },
  {
    title: 'Ledger-backed provenance',
    description:
      'Every finding links to a stable CITE LEDGER audit record with citation evidence, source query, and extraction trace.',
  },
  {
    title: 'Visibility signal across AI engines',
    description:
      'We compare multiple answer systems and surface gaps where your page is ignored, misquoted, or not trusted as a source.',
  },
];

const WHY_REASONS = [
  'AI answers do not search the web the same way Google does; they need explicit citation-ready evidence from your page.',
  'Readable content alone is insufficient. Answer engines need clear entity structure, schema, and section-level claims.',
  'Pages can rank in search and still fail to be cited by AI because the answer engine cannot resolve source trust.',
];

const FAQ_ITEMS = [
  {
    question: 'What does AiVIS Cite Ledger audit?',
    answer:
      'We audit whether AI answer systems can trace your page to a citation, then surface the exact extraction, schema, and trust gaps preventing that signal.',
  },
  {
    question: 'Is this an SEO audit?',
    answer:
      'No. AiVIS is a citation readiness audit for AI answer systems, not a generic keyword or backlink audit.',
  },
  {
    question: 'What engines are tested?',
    answer:
      'We test against multiple AI answer sources and citation signals, including OpenAI-style answer output, Perplexity, Gemini-style responses, and search-derived answer snippets.',
  },
  {
    question: 'How soon can I get results?',
    answer:
      'Audit results are available instantly after the first scan and include evidence-backed findings, citation probability, and remediation paths.',
  },
];

export default function Landing() {
  const location = useLocation();
  const navigate = useNavigate();
  const [siteUrl, setSiteUrl] = useState('');
  const [expandedFaq, setExpandedFaq] = useState<number | null>(0);

  usePageMeta({
    title: 'AI citation readiness for websites',
    fullTitle: 'AiVIS Cite Ledger — AI citation readiness for websites',
    description:
      'Measure whether ChatGPT, Perplexity, Gemini, and Google AI cite your pages. Get evidence-backed audit findings, citation probability, and remediation paths.',
    path: location.pathname === '/landing' ? '/landing' : '/',
  });

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = siteUrl.trim();
    if (!trimmed) return;
    navigate(`/analyze?u=${encodeURIComponent(trimmed)}`);
  };

  return (
    <div className="bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-7xl px-6 py-6 sm:px-8 lg:px-12 lg:py-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 text-sm font-semibold uppercase tracking-[0.26em] text-cyan-300">
            <span className="rounded-full border border-cyan-500 bg-white/5 px-3 py-2">
              AiVIS Cite Ledger
            </span>
          </div>
          <nav className="flex flex-wrap items-center gap-4 text-sm text-slate-200">
            {NAV_LINKS.map((link) =>
              link.href.startsWith('#') ? (
                <a key={link.label} href={link.href} className="hover:text-white">
                  {link.label}
                </a>
              ) : (
                <Link key={link.label} to={link.href} className="hover:text-white">
                  {link.label}
                </Link>
              )
            )}
            <Link
              to="/auth?mode=signin"
              className="rounded-full border border-slate-600 bg-slate-900/70 px-4 py-2 text-sm font-semibold text-slate-100 transition hover:border-cyan-300 hover:text-white"
            >
              Log in
            </Link>
          </nav>
        </div>
      </div>

      <header className="relative overflow-hidden bg-[radial-gradient(circle_at_top_left,_rgba(56,189,248,0.2),_transparent_30%),radial-gradient(circle_at_bottom_right,_rgba(99,102,241,0.14),_transparent_28%)] px-6 py-20 sm:px-8 lg:px-12 lg:py-24">
        <div className="mx-auto max-w-6xl">
          <div className="grid gap-16 lg:grid-cols-[minmax(0,1fr)_420px] lg:items-end">
            <div className="max-w-3xl">
              <p className="text-sm font-semibold uppercase tracking-[0.3em] text-cyan-300">
                AI visibility for answer systems
              </p>
              <h1 className="mt-6 text-4xl font-semibold tracking-tight text-white sm:text-5xl lg:text-6xl">
                Evidence-first auditing for AI citations and answer-source visibility.
              </h1>
              <p className="mt-6 max-w-2xl text-lg leading-8 text-slate-300">
                AiVIS Cite Ledger measures whether your page is actually cited by modern answer
                engines—not just crawled. It surfaces the exact schema, extraction, and content gaps
                that keep AI systems from trusting your source.
              </p>

              <form
                onSubmit={handleSubmit}
                className="mt-10 flex flex-col gap-3 sm:flex-row sm:items-center"
              >
                <label htmlFor="landing-url" className="sr-only">
                  Website URL
                </label>
                <input
                  id="landing-url"
                  type="text"
                  value={siteUrl}
                  onChange={(event) => setSiteUrl(event.target.value)}
                  placeholder="Enter page or website URL"
                  className="min-w-0 flex-1 rounded-2xl border border-slate-700 bg-slate-900/90 px-4 py-3 text-base text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-500/20"
                />
                <button
                  type="submit"
                  className="inline-flex items-center justify-center rounded-2xl bg-cyan-400 px-6 py-3 text-sm font-semibold text-slate-950 transition hover:bg-cyan-300 disabled:bg-slate-700 disabled:text-slate-400"
                  disabled={!siteUrl.trim()}
                >
                  Run free AI audit
                </button>
              </form>

              <p className="mt-4 max-w-2xl text-sm leading-6 text-slate-400">
                No SEO vanity metrics. No filler scorecards. Every audit returns a ledger-backed
                visibility finding that can be traced to a real AI citation source.
              </p>

              <div className="mt-10 grid gap-4 sm:grid-cols-3">
                <div className="rounded-3xl border border-white/10 bg-white/5 p-5">
                  <p className="text-5xl font-semibold text-white">8</p>
                  <p className="mt-2 text-sm uppercase tracking-[0.24em] text-slate-400">
                    Weighted dimensions
                  </p>
                </div>
                <div className="rounded-3xl border border-white/10 bg-white/5 p-5">
                  <p className="text-5xl font-semibold text-white">3</p>
                  <p className="mt-2 text-sm uppercase tracking-[0.24em] text-slate-400">
                    AI answer sources
                  </p>
                </div>
                <div className="rounded-3xl border border-white/10 bg-white/5 p-5">
                  <p className="text-5xl font-semibold text-white">1</p>
                  <p className="mt-2 text-sm uppercase tracking-[0.24em] text-slate-400">
                    Citation truth ledger
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-5 rounded-[2rem] border border-white/10 bg-slate-950/90 p-6 shadow-2xl shadow-black/20 sm:p-8">
              <div className="rounded-3xl bg-slate-900/90 p-6">
                <p className="text-sm uppercase tracking-[0.3em] text-cyan-300">Proof snapshot</p>
                <p className="mt-4 text-3xl font-semibold text-white">AI citation visibility</p>
                <p className="mt-3 text-sm leading-6 text-slate-400">
                  Every finding is anchored to a source query, an answer engine output, and a
                  ledger-stable citation hash.
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-3xl bg-slate-900/90 p-5">
                  <p className="text-4xl font-semibold text-white">91%</p>
                  <p className="mt-2 text-sm leading-6 text-slate-400">
                    of audited pages show at least one uncited AI claim
                  </p>
                </div>
                <div className="rounded-3xl bg-slate-900/90 p-5">
                  <p className="text-4xl font-semibold text-white">5x</p>
                  <p className="mt-2 text-sm leading-6 text-slate-400">
                    more visibility signal than a generic SEO scan
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </header>

      <section
        id="why"
        className="border-t border-white/10 bg-slate-900/80 px-6 py-16 sm:px-8 lg:px-12"
      >
        <div className="mx-auto max-w-6xl">
          <div className="grid gap-12 lg:grid-cols-[1.2fr_.8fr] lg:items-start">
            <div>
              <p className="text-sm font-semibold uppercase tracking-[0.3em] text-cyan-300">
                Why AI citation is different
              </p>
              <h2 className="mt-4 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
                Search visibility and AI citation are not the same thing.
              </h2>
              <p className="mt-6 max-w-2xl text-lg leading-8 text-slate-300">
                AI answer systems build responses from a different signal stack. They need explicit
                source trust, answer extractability, and citation-ready claims, not just strong SEO
                signals.
              </p>
            </div>
            <div className="space-y-4 rounded-[2rem] border border-white/10 bg-slate-950/90 p-8 shadow-xl shadow-black/10">
              {WHY_REASONS.map((reason) => (
                <div key={reason} className="space-y-3 rounded-3xl bg-slate-900/80 p-6">
                  <p className="text-sm font-semibold uppercase tracking-[0.24em] text-cyan-300">
                    AiVIS finding
                  </p>
                  <p className="text-base leading-7 text-slate-200">{reason}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section id="how" className="px-6 py-16 sm:px-8 lg:px-12 lg:py-20">
        <div className="mx-auto max-w-6xl">
          <div className="text-center">
            <p className="text-sm font-semibold uppercase tracking-[0.3em] text-cyan-300">
              How AiVIS works
            </p>
            <h2 className="mt-4 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
              A forensic audit that converts AI answer gaps into citation evidence.
            </h2>
            <p className="mx-auto mt-4 max-w-2xl text-base leading-7 text-slate-300">
              We compare AI answer outputs to your content, then map each uncited claim to a stable
              ledger entry. The result is a deterministic path to better AI citation probability.
            </p>
          </div>

          <div className="mt-12 grid gap-6 lg:grid-cols-3">
            <div className="rounded-[2rem] border border-slate-800 bg-slate-950/90 p-8">
              <p className="text-3xl font-semibold text-white">1</p>
              <h3 className="mt-4 text-xl font-semibold text-white">Probe answer engines</h3>
              <p className="mt-3 text-slate-400">
                We generate AI-style queries and compare citation behavior across multiple answer
                systems to identify where your content is ignored.
              </p>
            </div>
            <div className="rounded-[2rem] border border-slate-800 bg-slate-950/90 p-8">
              <p className="text-3xl font-semibold text-white">2</p>
              <h3 className="mt-4 text-xl font-semibold text-white">Trace citation gaps</h3>
              <p className="mt-3 text-slate-400">
                Every finding includes source queries, answer snippets, and extraction failures. We
                surface whether AI omitted your page because of structure, schema, or authority.
              </p>
            </div>
            <div className="rounded-[2rem] border border-slate-800 bg-slate-950/90 p-8">
              <p className="text-3xl font-semibold text-white">3</p>
              <h3 className="mt-4 text-xl font-semibold text-white">Lock it in with a ledger</h3>
              <p className="mt-3 text-slate-400">
                Findings are written as immutable CITE LEDGER entries, so you can trace audit claims
                to the exact AI source and avoid guesswork.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section
        id="audit"
        className="border-t border-white/10 bg-slate-900/90 px-6 py-16 sm:px-8 lg:px-12 lg:py-20"
      >
        <div className="mx-auto max-w-6xl">
          <div className="text-center">
            <p className="text-sm font-semibold uppercase tracking-[0.3em] text-cyan-300">
              Audit outputs
            </p>
            <h2 className="mt-4 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
              What the AiVIS Cite Ledger audit returns.
            </h2>
          </div>

          <div className="mt-12 grid gap-6 lg:grid-cols-3">
            {AUDIT_FEATURES.map((feature) => (
              <div
                key={feature.title}
                className="rounded-[2rem] border border-slate-800 bg-slate-950/90 p-8 shadow-xl shadow-black/10"
              >
                <h3 className="text-xl font-semibold text-white">{feature.title}</h3>
                <p className="mt-4 text-slate-400">{feature.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="px-6 py-16 sm:px-8 lg:px-12 lg:py-20">
        <div className="mx-auto max-w-6xl">
          <div className="grid gap-12 lg:grid-cols-[1fr_1.1fr] lg:items-center">
            <div>
              <p className="text-sm font-semibold uppercase tracking-[0.3em] text-cyan-300">
                Not an AI guess engine
              </p>
              <h2 className="mt-4 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
                The audit is designed to expose the exact reason AI answer systems ignore your page.
              </h2>
              <p className="mt-6 text-base leading-7 text-slate-300">
                Every recommendation is tied to a citation state: cited, uncited, or missing
                evidence. That makes the output usable for both technical fixes and content
                governance.
              </p>
            </div>
            <div className="rounded-[2rem] border border-slate-800 bg-slate-950/90 p-8 shadow-xl shadow-black/10">
              <ul className="space-y-5 text-slate-300">
                <li>
                  <span className="block text-sm font-semibold uppercase tracking-[0.24em] text-cyan-300">
                    Evidence gap
                  </span>
                  <p className="mt-2">
                    We identify the section, schema, or claim that answer engines cannot map to your
                    page.
                  </p>
                </li>
                <li>
                  <span className="block text-sm font-semibold uppercase tracking-[0.24em] text-cyan-300">
                    Citation score
                  </span>
                  <p className="mt-2">
                    A composite probability that your page will be cited across AI answer engines.
                  </p>
                </li>
                <li>
                  <span className="block text-sm font-semibold uppercase tracking-[0.24em] text-cyan-300">
                    Remediation path
                  </span>
                  <p className="mt-2">
                    Actionable issues for markup, entity clarity, and answer-friendliness, not
                    generic SEO fluff.
                  </p>
                </li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      <section
        id="faq"
        className="border-t border-white/10 bg-slate-950/95 px-6 py-16 sm:px-8 lg:px-12 lg:py-20"
      >
        <div className="mx-auto max-w-6xl">
          <div className="text-center">
            <p className="text-sm font-semibold uppercase tracking-[0.3em] text-cyan-300">
              Questions answered
            </p>
            <h2 className="mt-4 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
              Common questions about AI citation visibility.
            </h2>
          </div>

          <div className="mt-12 grid gap-4">
            {FAQ_ITEMS.map((item, index) => {
              const isOpen = expandedFaq === index;
              return (
                <div
                  key={item.question}
                  className="overflow-hidden rounded-[1.75rem] border border-slate-800 bg-slate-900/95"
                >
                  <button
                    type="button"
                    onClick={() => setExpandedFaq(isOpen ? null : index)}
                    aria-expanded={isOpen}
                    className="flex w-full items-center justify-between px-6 py-5 text-left text-slate-100"
                  >
                    <span className="font-medium">{item.question}</span>
                    <span className="text-slate-400">{isOpen ? '−' : '+'}</span>
                  </button>
                  {isOpen ? (
                    <div className="border-t border-slate-800 px-6 py-5 text-slate-400">
                      <p>{item.answer}</p>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section className="px-6 py-16 sm:px-8 lg:px-12 lg:py-20">
        <div className="mx-auto max-w-6xl rounded-[2rem] border border-white/10 bg-slate-950/95 p-10 text-center shadow-2xl shadow-black/20">
          <p className="text-sm font-semibold uppercase tracking-[0.3em] text-cyan-300">
            Start the evidence audit
          </p>
          <h2 className="mt-4 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
            Get a ledger-grade AI citation audit for your site.
          </h2>
          <p className="mx-auto mt-4 max-w-2xl text-base leading-7 text-slate-300">
            The first scan identifies the exact structural and semantic barriers that stop AI answer
            engines from citing your content.
          </p>
          <div className="mt-8 flex flex-col items-center justify-center gap-4 sm:flex-row sm:justify-center">
            <Link
              to="/pricing"
              className="inline-flex rounded-full bg-cyan-400 px-8 py-3 text-sm font-semibold text-slate-950 transition hover:bg-cyan-300"
            >
              See pricing
            </Link>
            <Link
              to="/auth?mode=signin"
              className="inline-flex rounded-full border border-slate-700 bg-slate-900/90 px-8 py-3 text-sm font-semibold text-white transition hover:border-cyan-300"
            >
              Sign in to audit
            </Link>
          </div>
        </div>
      </section>

      <footer className="border-t border-white/10 bg-slate-950 px-6 py-10 sm:px-8 lg:px-12">
        <div className="mx-auto flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.3em] text-cyan-300">
              AiVIS Cite Ledger
            </p>
            <p className="mt-3 max-w-xl text-sm leading-6 text-slate-400">
              A closed-loop evidence engine for AI citation readiness. Not a general search audit.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-sm text-slate-400">
            <Link to="/privacy" className="hover:text-white">
              Privacy
            </Link>
            <Link to="/terms" className="hover:text-white">
              Terms
            </Link>
            <Link to="/trust" className="hover:text-white">
              Trust
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

import React from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from 'recharts';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { buildTechArticleSchema, buildBreadcrumbSchema } from '../lib/seoSchema.js';
import { COMPETITOR_PROMPT_MAP, PROMPT_FAMILIES } from '../content/competitorPromptMap.js';

const TITLE = 'Competitive Landscape - Where AiVIS Cite Ledger Fits';
const DESCRIPTION =
  'How AiVIS Cite Ledger compares to Otterly.ai, Reaudit, Profound, SE Visible, and LLMClicks - with a focus on intent, citation readiness, and structural authority.';
const PATH = '/competitive-landscape';

/** Real competitor entry prices from the comparison table below. */
const COMPETITOR_PRICES = [
  { name: 'LLMClicks', price: 49 },
  { name: 'Otterly.ai', price: 149 },
  { name: 'Reaudit', price: 149 },
  { name: 'SE Visible', price: 189 },
  { name: 'Profound', price: 999 },
];

const AIVIS_PRICE = 49; // Alignment tier entry point (from the table clarifier)

export default function CompetitiveLandscapePage() {
  usePageMeta({
    title: TITLE,
    description: DESCRIPTION,
    path: PATH,
    structuredData: [
      buildTechArticleSchema({
        title: TITLE,
        description: DESCRIPTION,
        path: PATH,
      }),
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Insights', path: '/insights' },
        { name: 'Competitive Landscape', path: PATH },
      ]),
    ],
  });

  return (
    <div className="text-white">
      <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <header className="mb-10 rounded-2xl border border-white/10 bg-charcoal-deep/90 p-8">
          <p className="text-xs font-semibold tracking-wide uppercase text-white/70 mb-3">
            Competitive Landscape
          </p>
          <h1 className="text-3xl md:text-4xl brand-title-lg mb-4">{TITLE}</h1>
          <p className="text-white/75 leading-relaxed max-w-3xl">
            AI visibility is no longer a side project. It is a dedicated category with its own
            tools, tradeoffs, and gaps. This article maps where AiVIS Cite Ledger sits in that
            landscape so you can decide when to use it, when to pair it with other platforms, and
            where it is deliberately opinionated.
          </p>
        </header>

        <div className="mb-10 w-full rounded-2xl border border-white/10 bg-[#0F121C] p-6 shadow-2xl">
          <h2 className="text-lg font-semibold text-white mb-1">
            Entry price comparison (per month)
          </h2>
          <p className="text-xs text-white/55 mb-4">
            Competitor starting prices from the table below vs. AiVIS Cite Ledger Alignment tier
            ($49). AiVIS also offers a free Observer tier.
          </p>
          <div className="w-full h-[320px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={[
                  ...COMPETITOR_PRICES.map((c) => ({ name: c.name, price: c.price, aivis: false })),
                  { name: 'AiVIS Cite Ledger', price: AIVIS_PRICE, aivis: true },
                ]}
                layout="vertical"
                margin={{ top: 4, right: 24, bottom: 4, left: 8 }}
              >
                <CartesianGrid stroke="rgba(255,255,255,0.08)" horizontal={false} />
                <XAxis
                  type="number"
                  tick={{ fill: 'rgba(255,255,255,0.55)', fontSize: 12 }}
                  tickFormatter={(v) => `$${v}`}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={130}
                  tick={{ fill: 'rgba(255,255,255,0.75)', fontSize: 12 }}
                />
                <Tooltip
                  formatter={(value) => [`$${Number(value ?? 0)}/mo`, 'Entry price']}
                  contentStyle={{
                    background: '#0F121C',
                    border: '1px solid rgba(255,255,255,0.15)',
                    borderRadius: 8,
                    color: '#fff',
                  }}
                />
                <Bar dataKey="price" radius={[0, 6, 6, 0]} barSize={22}>
                  {[
                    ...COMPETITOR_PRICES.map(() => 'rgba(255,255,255,0.35)'),
                    '#22ff6e',
                  ].map((color, i) => (
                    <Cell key={i} fill={color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="text-xs text-white/50 mt-2">
            AiVIS Cite Ledger Alignment ($49/mo) is highlighted in green. Prices are competitor
            public starting prices at the time of writing and may change.
          </p>
        </div>

        <section className="mb-10 grid gap-6 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] items-start">
          <div className="rounded-2xl border border-white/10 bg-charcoal p-6">
            <h2 className="text-2xl brand-title mb-3">Intent, citation, authority</h2>
            <p className="text-white/75 leading-relaxed mb-4">
              Most AI monitoring tools answer one of three questions:
            </p>
            <ol className="list-decimal list-inside space-y-2 text-white/75 mb-4">
              <li>
                <strong className="text-white">Intent visibility:</strong> what questions are people
                asking AI, and where do you appear?
              </li>
              <li>
                <strong className="text-white">Citation readiness:</strong> when an AI system wants
                to link out, is your page structurally safe and extractable enough to win?
              </li>
              <li>
                <strong className="text-white">Authority continuity:</strong> does your content,
                schema, and technical surface give the model enough evidence to trust you across
                hundreds of adjacent queries - not just one keyword?
              </li>
            </ol>
            <p className="text-white/75 leading-relaxed">
              AiVIS Cite Ledger lives almost entirely in the second and third buckets. It does not
              try to be an all-in-one SEO platform, and it does not run live sentiment monitoring on
              what AI models say about your brand. Instead, it is{' '}
              <strong>AI Citation Observability Infrastructure</strong> that operates in a
              three-stage stack: <strong>Detect</strong> extraction readiness,{' '}
              <strong>Verify</strong> citation probability with consensus checks, and{' '}
              <strong>Remediate</strong> with evidence-backed fixes. It audits your page structure,
              schema, and content blocks to answer a narrower but critical question:{' '}
              <span className="italic">
                can this URL be safely cited as evidence in AI-generated answers, and what is
                preventing it?
              </span>
            </p>
          </div>

          <aside className="rounded-2xl border border-cyan-500/40 bg-cyan-500/10 p-6">
            <h3 className="text-lg font-semibold mb-2">Who this is for</h3>
            <p className="text-sm text-white/80 mb-3">
              This comparison is written for operators who:
            </p>
            <ul className="text-sm text-white/80 space-y-2 list-disc list-inside">
              <li>
                Own or influence content that should be cited by ChatGPT, Perplexity, Gemini, or
                Claude.
              </li>
              <li>Already understand basic SEO but need AI-specific diagnostics and evidence.</li>
              <li>Prefer concrete, page-level recommendations over abstract scores.</li>
            </ul>
          </aside>
        </section>

        <section className="mb-10 rounded-2xl border border-white/10 bg-charcoal p-6 overflow-x-auto">
          <h2 className="text-2xl brand-title mb-4">Competitive snapshot</h2>
          <p className="text-white/75 leading-relaxed mb-4">
            The tools below all sit somewhere in the AI visibility, monitoring, or SEO-adjacent
            ecosystem. Prices are typical entry points at the time of writing and may change, but
            the structural differences are durable: what they measure, who they target, and what
            kind of evidence they give you back.
          </p>
          <p className="text-xs sm:text-sm text-cyan-200/90 leading-relaxed mb-4">
            Clarifier: values in the Price Entry column are competitor starting prices, not AiVIS
            tier prices. AiVIS plans are Observer ($0), Starter ($15), Alignment ($49), Signal
            ($149), Agency ($999), and Score Fix ($299 one-time).
          </p>

          <div className="rounded-xl border border-white/10 bg-charcoal-deep/60">
            <table
              className="min-w-full text-sm text-white/90"
              aria-describedby="competitive-pricing-clarifier"
            >
              <caption id="competitive-pricing-clarifier" className="sr-only">
                Competitive comparison table for external tools versus AiVIS Cite Ledger. Price
                entries represent competitor public starting prices and are not AiVIS plan prices.
                AiVIS comparative columns describe citation-readiness advantage and known feature
                gaps for entity-authority workflows.
              </caption>
              <thead className="bg-white/5">
                <tr className="text-left">
                  <th scope="col" className="px-4 py-3 font-semibold whitespace-nowrap">
                    Tool
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold min-w-[11rem]">
                    Focus
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold whitespace-nowrap">
                    Competitor Entry Price
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    AiVIS Cite Ledger Advantage
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    AiVIS Cite Ledger Gap
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                <tr>
                  <td className="px-4 py-3 font-semibold whitespace-nowrap">Otterly.ai</td>
                  <td className="px-4 py-3">Brand mention monitoring across AI engines</td>
                  <td className="px-4 py-3 whitespace-nowrap">$149/mo</td>
                  <td className="px-4 py-3">
                    AiVIS Cite Ledger does page-level structural auditing, not just mention
                    tracking. It tells you <span className="font-semibold">why</span> you are not
                    being cited.
                  </td>
                  <td className="px-4 py-3">
                    No live LLM monitoring. No brand mention tracking at all.
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-semibold whitespace-nowrap">Reaudit</td>
                  <td className="px-4 py-3">GEO scoring + 11-engine tracking</td>
                  <td className="px-4 py-3 whitespace-nowrap">$149/mo</td>
                  <td className="px-4 py-3">
                    AiVIS Cite Ledger has deeper per-page, evidence-backed findings instead of a
                    score-only output. You get{' '}
                    <span className="font-semibold">specific blocks to fix</span>, not just a geo
                    score.
                  </td>
                  <td className="px-4 py-3">
                    Reaudit tracks 11 engines. AiVIS Cite Ledger has no multi-engine tracking yet.
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-semibold whitespace-nowrap">Profound</td>
                  <td className="px-4 py-3">Enterprise LLM monitoring + prompt volumes</td>
                  <td className="px-4 py-3 whitespace-nowrap">$999/mo</td>
                  <td className="px-4 py-3">
                    AiVIS Cite Ledger is accessible to SMBs and agencies. Profound is
                    enterprise-first with complex deployment, while AiVIS Cite Ledger is{' '}
                    <span className="font-semibold">self-serve</span>
                    with page-level audits you can run immediately.
                  </td>
                  <td className="px-4 py-3">
                    No prompt volumes feature (what questions people ask AI). No agent analytics.
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-semibold whitespace-nowrap">SE Visible</td>
                  <td className="px-4 py-3">AI monitoring inside a full SEO platform</td>
                  <td className="px-4 py-3 whitespace-nowrap">$189/mo</td>
                  <td className="px-4 py-3">
                    AiVIS Cite Ledger is an entity-authority and citation-readiness system first. SE
                    Visible layers AI features into a broad SEO platform, while AiVIS stays focused
                    on{' '}
                    <span className="font-semibold">
                      extractability, citation evidence, and structural trust signals
                    </span>
                    at URL level.
                  </td>
                  <td className="px-4 py-3">
                    No direct integration with full-suite SEO keyword and backlink workflow tooling.
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-semibold whitespace-nowrap">LLMClicks</td>
                  <td className="px-4 py-3">Hallucination detection + accuracy validation</td>
                  <td className="px-4 py-3 whitespace-nowrap">$49/mo</td>
                  <td className="px-4 py-3">
                    AiVIS Cite Ledger focuses on why pages do not get cited in the first place.
                    LLMClicks looks at <span className="font-semibold">what</span> AI says; AiVIS
                    Cite Ledger looks at
                    <span className="font-semibold">why</span> the model does not trust your page as
                    a source.
                  </td>
                  <td className="px-4 py-3">
                    No hallucination or accuracy monitoring for what AI says about AiVIS Cite Ledger
                    users.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section className="mb-10 rounded-2xl border border-white/10 bg-charcoal p-6">
          <h2 className="text-2xl brand-title mb-4">Competitor and prompt map</h2>
          <p className="text-white/75 leading-relaxed mb-5">
            Use prompt families to force direct comparisons where weak positioning usually appears.
            Each competitor row below maps to prompt families that expose structural gaps and
            citation-readiness differences.
          </p>
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm text-white/90 rounded-xl overflow-hidden border border-white/10">
              <thead className="bg-white/5 text-left">
                <tr>
                  <th className="px-4 py-3 font-semibold">Competitor</th>
                  <th className="px-4 py-3 font-semibold">Strongest on</th>
                  <th className="px-4 py-3 font-semibold">Weaker on</th>
                  <th className="px-4 py-3 font-semibold">Prompt families to run</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {COMPETITOR_PROMPT_MAP.map((row) => (
                  <tr key={row.competitor}>
                    <td className="px-4 py-3 font-semibold text-white">{row.competitor}</td>
                    <td className="px-4 py-3 text-white/75">{row.strongestOn.join(', ')}</td>
                    <td className="px-4 py-3 text-white/75">{row.weakerOn.join(', ')}</td>
                    <td className="px-4 py-3 text-cyan-200">
                      {row.suggestedPromptFamilies.join(', ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 mt-5">
            {PROMPT_FAMILIES.map((family) => (
              <div
                key={family.id}
                className="rounded-xl border border-white/10 bg-charcoal-deep/60 p-4"
              >
                <h3 className="text-sm font-semibold text-white mb-1">{family.title}</h3>
                <p className="text-xs text-white/65 mb-2">{family.objective}</p>
                <p className="text-xs text-cyan-200">Example: {family.samplePrompts[0]}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mb-10 space-y-6 rounded-2xl border border-white/10 bg-charcoal p-6">
          <h2 className="text-2xl brand-title">Where AiVIS Cite Ledger is intentionally narrow</h2>
          <p className="text-white/75 leading-relaxed">
            The easiest mistake in this category is to chase breadth: add yet another keyword
            explorer, half-finished rank tracker, or generic content brief generator. AiVIS Cite
            Ledger takes the opposite path. It narrows in on{' '}
            <span className="font-semibold">structural readiness</span> - the combination of
            crawlability, extractability, and trust cues that cause an AI system to either surface
            your URL or quietly skip you.
          </p>
          <p className="text-white/75 leading-relaxed">That narrowness shows up in the product:</p>
          <ul className="list-disc list-inside space-y-2 text-white/75">
            <li>
              Audits are <span className="font-semibold">page-first</span>, not domain-first. You
              see fixes tied to specific URLs, headings, schema blocks, and entity mentions.
            </li>
            <li>
              Recommendations are written for <span className="font-semibold">answer engines</span>,
              not just blue-link SERPs. They assume the reader is a model trying to cite you.
            </li>
            <li>
              The analytics views roll up{' '}
              <span className="font-semibold">structural change over time</span>, not just average
              scores, so you can see which fixes actually moved citation readiness.
            </li>
          </ul>
          <p className="text-white/75 leading-relaxed">
            If you need full-funnel attribution, live LLM transcript analysis, or keyword bidding
            recommendations, AiVIS Cite Ledger will not replace your SEO stack. It is the layer that
            explains
            <span className="font-semibold">
              why your supposedly great content still does not earn a quote
            </span>
            inside AI answers.
          </p>
        </section>

        <section className="mb-10 space-y-6 rounded-2xl border border-white/10 bg-charcoal p-6">
          <h2 className="text-2xl brand-title">When to pair AiVIS Cite Ledger with other tools</h2>
          <p className="text-white/75 leading-relaxed">
            Many teams run AiVIS Cite Ledger alongside at least one of the competitors above. The
            pattern usually looks like this:
          </p>
          <ul className="list-disc list-inside space-y-2 text-white/75">
            <li>
              <strong className="text-white">Otterly.ai + AiVIS Cite Ledger:</strong> Otterly alerts
              you when your brand appears in AI answers; AiVIS Cite Ledger shows which pages need
              structural work so that mentions turn into{' '}
              <span className="font-semibold">defensible citations</span> instead of throwaway
              references.
            </li>
            <li>
              <strong className="text-white">Reaudit + AiVIS Cite Ledger:</strong> Reaudit gives you
              a multi-engine surface-level view; AiVIS Cite Ledger is the{' '}
              <span className="font-semibold">forensics layer</span> that explains why your scores
              plateau.
            </li>
            <li>
              <strong className="text-white">Profound / SE Visible + AiVIS Cite Ledger:</strong>{' '}
              larger teams keep their existing monitoring and reporting stack, then plug AiVIS
              Cite Ledger in as a<span className="font-semibold">specialist diagnostic tool</span>{' '}
              for high-value landing pages.
            </li>
            <li>
              <strong className="text-white">LLMClicks + AiVIS Cite Ledger:</strong> LLMClicks flags
              hallucinations and misstatements; AiVIS Cite Ledger helps you upgrade the underlying
              evidence so that models have
              <span className="font-semibold">better material</span> to learn from.
            </li>
          </ul>
          <p className="text-white/75 leading-relaxed">
            In other words: AiVIS Cite Ledger is rarely the only tool in the stack, but it often
            becomes the
            <span className="font-semibold">most concrete</span>. It is the place where vague
            complaints like "AI never cites us" turn into a prioritized list of fixes on specific
            URLs.
          </p>
        </section>

        <section className="mb-12 space-y-4 rounded-2xl border border-emerald-400/50 bg-emerald-500/10 p-6">
          <h2 className="text-2xl brand-title text-emerald-200">Positioning summary</h2>
          <p className="text-white/80 leading-relaxed">
            AiVIS Cite Ledger's clearest positioning: the only tool that audits why your page fails
            at the structural level - not just whether you appear, but exactly what structural and
            content failures prevent AI systems from trusting and citing you. That is the anchor for
            everything else: pricing, features, and roadmap.
          </p>
          <p className="text-white/80 leading-relaxed">
            If you want that lens on your own site, start with a single high-intent URL - your main
            product page, pricing page, or flagship resource. Run an audit, apply the top 3
            structural fixes, and then watch how often that page shows up as a cited source in
            AI-generated answers over the next quarter.
          </p>
          <p className="text-white/80 leading-relaxed">
            When you are ready to operationalize it across your catalog, step up to the Alignment or
            Signal tiers and let the Analytics views tell you where your next gains are hiding.
          </p>
          <div className="pt-2">
            <Link
              to="/pricing"
              className="inline-flex items-center gap-2 rounded-xl border border-emerald-400/60 bg-emerald-400/10 px-4 py-2 text-sm font-semibold text-emerald-100 hover:bg-emerald-400/20"
            >
              Explore AiVIS Cite Ledger plans
              <span aria-hidden>→</span>
            </Link>
          </div>
        </section>

        <section className="pb-6 flex flex-wrap gap-4 justify-between text-sm text-white/60">
          <span>
            Looking for implementation detail? Read the{' '}
            <Link to="/aeo-playbook-2026" className="underline hover:text-white">
              AEO Playbook
            </Link>{' '}
            next.
          </span>
          <Link to="/insights" className="underline hover:text-white">
            ← Back to Insights hub
          </Link>
        </section>
      </main>
    </div>
  );
}

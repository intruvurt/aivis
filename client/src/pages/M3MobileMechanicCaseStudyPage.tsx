import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Target } from 'lucide-react';
import PublicPageFrame from '../components/PublicPageFrame.js';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { buildBreadcrumbSchema, buildFaqSchema, buildWebPageSchema } from '../lib/seoSchema.js';

const PAGE_PATH = '/case-studies/m3-mobile-mechanic-gainesville';

const BASELINE_SIGNALS = [
  'Local service business with geographic intent already present in the market.',
  'Operational proof signals exist: real services, real service area, real transaction context.',
  'Review, directory, and community ecosystems can reinforce entity trust without synthetic content inflation.',
  'AiVIS can use the business as a live retrieval benchmark instead of a hypothetical demo brand.',
] as const;

const CASE_BLOCKS = [
  {
    title: 'Entity clarity is present but under-explained',
    gap: 'AI systems can detect a local operator, but the business identity is not yet packaged as a stable, answer-ready entity.',
    evidence:
      'The baseline audit finished at 60/100 with mixed citation coverage. That score implies AI systems can see parts of the entity, but the trust graph is not strong enough to make retrieval consistent.',
    fix: 'Publish one canonical business narrative across homepage, service pages, schema, and external profiles: who the business is, what it does, where it operates, and which services it handles on-site.',
  },
  {
    title: 'Service extraction is not yet structured for answer engines',
    gap: 'Local service queries often ask for a job, location, urgency, and trust signal in one prompt. Flat service copy rarely survives that compression cleanly.',
    evidence:
      'The current opportunity set includes alternator repair, brake repair, emergency roadside work, and other mobile-mechanic intents tied to Gainesville, Georgia. Those are high-value prompts because they are already phrased like answer-engine questions.',
    fix: 'Create answer-first service pages with direct definitions, service-area references, bounded pricing context, FAQ blocks, and schema that matches visible copy.',
  },
  {
    title: 'Third-party corroboration is available but not yet organized into a citation graph',
    gap: 'A local business can earn trust from reviews, local discussions, and community mentions, but AI systems need those signals to resolve into one entity instead of scattered fragments.',
    evidence:
      'The business has a structural advantage many AI visibility vendors do not have: verified local intent, operational evidence, and a natural review ecosystem. That is the raw material for a real citation graph.',
    fix: 'Use Google Business Profile activity, repair explainers, community posts, local mentions, and short-form video to create consistent references that reinforce the same entity string and service scope.',
  },
  {
    title: 'AiVIS can turn this into proof, not just advice',
    gap: 'Most AI visibility products speak in abstractions because they do not operate a real-world test case with geographic trust signals.',
    evidence:
      'M3 Mason Mobile Mechanic can be audited, remediated, and re-audited in public. That gives AiVIS a before-state, a fix path, and a measurable retrieval delta on a real service business.',
    fix: 'Treat this property as a standing case file: publish the baseline, document each structural change, re-run the audit after each release, and expose what changed in interpretation and citation coverage.',
  },
] as const;

const EXECUTION_STEPS = [
  'Lock one canonical identity string across site copy, profiles, and structured data.',
  'Ship local service pages for the highest-value retrieval prompts first.',
  'Expand corroboration across review, social, video, and community surfaces using the same entity naming.',
  'Re-audit after each release and publish the delta as a public AiVIS evidence log.',
] as const;

const FAQ_ITEMS = [
  {
    question: 'Why is M3 Mason Mobile Mechanic a strong AiVIS case study?',
    answer:
      'M3 Mason Mobile Mechanic is a strong AiVIS case study because it is a real local service business with geographic trust signals, operational evidence, and natural third-party corroboration opportunities. That makes it a better proof surface than a theoretical AI SEO demo site.',
  },
  {
    question: 'What does the 60 out of 100 audit score mean in this case?',
    answer:
      'The 60 out of 100 audit score means the business already shows some citation and trust potential, but the entity graph, service extraction, and corroboration layers are not yet consistent enough to support reliable AI retrieval across answer engines.',
  },
  {
    question: 'What is the first corrective action path for this case file?',
    answer:
      'The first corrective action path is to standardize entity identity and publish answer-first local service pages for the highest-intent prompts. That creates a stable base for schema alignment, third-party corroboration, and re-audit comparisons.',
  },
] as const;

export default function M3MobileMechanicCaseStudyPage() {
  usePageMeta({
    title: 'M3 Mason Mobile Mechanic Case Study | AiVIS Cite Ledger',
    description:
      'Baseline AiVIS case file for M3 Mason Mobile Mechanic in Gainesville, Georgia: 60/100 audit score, mixed citation coverage, and the structural fix path for local AI retrieval.',
    path: PAGE_PATH,
    structuredData: [
      buildWebPageSchema({
        path: PAGE_PATH,
        name: 'M3 Mason Mobile Mechanic Case Study | AiVIS Cite Ledger',
        description:
          'Evidence-led baseline case file showing how AiVIS can turn a real local service business into a measurable AI visibility proof surface.',
      }),
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Case Studies', path: PAGE_PATH },
      ]),
      buildFaqSchema(FAQ_ITEMS, { path: PAGE_PATH }),
    ],
  });

  return (
    <PublicPageFrame
      icon={Target}
      title="M3 Mason Mobile Mechanic: Local AI Visibility Case File"
      subtitle="Baseline audit: 60/100 with mixed citation coverage and a clear structural remediation path"
      backTo="/"
      routeSummary="This page turns a live local-business audit into a public evidence file: current state, citation blockers, and the next release path AiVIS can verify."
      citationSources={[
        'https://m3auto.setmore.com',
        'https://aivis.biz/methodology',
        'https://developers.google.com/search/docs/appearance/structured-data/intro-structured-data',
      ]}
    >
      <section className="mb-8 rounded-xl border border-cyan-500/30 bg-cyan-500/[0.04] p-5">
        <p className="mb-2 text-xs uppercase tracking-[0.16em] text-cyan-300/80">Direct answer</p>
        <p className="text-base leading-relaxed text-white">
          M3 Mason Mobile Mechanic is exactly the kind of business AiVIS should use as a public
          proof surface: a real local operator with geographic trust signals, operational evidence,
          and a credible path to stronger AI retrieval once entity identity, service extraction, and
          corroboration are tightened.
        </p>
        <p className="mt-3 text-sm leading-relaxed text-slate-300">
          The baseline audit for m3auto.setmore.com completed at{' '}
          <strong className="text-white">60/100</strong>. That is not a finished success story. It
          is a strong starting position with visible upside because the trust assets already exist
          in the business model.
        </p>
      </section>

      <section className="mb-10 grid gap-6 lg:grid-cols-[1.15fr_0.85fr]">
        <div className="rounded-xl border border-white/10 bg-white/[0.02] p-5">
          <p className="mb-3 text-xs uppercase tracking-[0.16em] text-amber-300/80">
            Why this matters
          </p>
          <h2 className="mb-3 text-xl font-semibold text-white">
            A local service business can prove AI visibility better than a generic software demo
          </h2>
          <p className="text-sm leading-relaxed text-slate-300">
            AI systems trust verified local entities, operational consistency, third-party mentions,
            service evidence, and review ecosystems. M3 already has access to those trust classes.
            The missing piece is packaging them into a machine-readable, citation-ready structure.
          </p>
        </div>

        <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.04] p-5">
          <p className="mb-3 text-xs uppercase tracking-[0.16em] text-emerald-300/80">
            Current advantage
          </p>
          <ul className="space-y-3 text-sm leading-relaxed text-slate-200">
            {BASELINE_SIGNALS.map((item) => (
              <li key={item} className="flex gap-3">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>
      <section className="mb-10 rounded-xl border border-emerald-500/20 bg-emerald-500/[0.04] p-5">
        <p className="mb-2 text-xs uppercase tracking-[0.16em] text-emerald-300/80">Proof visual</p>
        <h2 className="mb-4 text-xl font-semibold text-white">
          Baseline vs post-remediation score movement belongs in the case file
        </h2>
        <img
          src="/images/case-study-score-lift.png"
          alt="Case study score lift chart showing measurable retrieval improvement after remediation"
          className="w-full rounded-lg border border-emerald-300/20 bg-black/20"
          loading="lazy"
          decoding="async"
        />
        <p className="mt-3 text-sm leading-relaxed text-slate-200">
          This chart is the canonical outcome surface for this page: it should be updated only after
          each re-audit so every movement can be traced to a published remediation release.
        </p>
      </section>

      <section className="mb-10">
        <h2 className="mb-5 text-xl font-semibold text-white">Gap -&gt; Evidence -&gt; Fix</h2>
        <div className="grid gap-4 lg:grid-cols-2">
          {CASE_BLOCKS.map((block) => (
            <article
              key={block.title}
              className="rounded-xl border border-white/10 bg-white/[0.02] p-5"
            >
              <h3 className="mb-4 text-lg font-semibold text-white">{block.title}</h3>
              <div className="space-y-4 text-sm leading-relaxed text-slate-300">
                <div>
                  <p className="mb-1 text-xs uppercase tracking-[0.16em] text-rose-300/80">Gap</p>
                  <p>{block.gap}</p>
                </div>
                <div>
                  <p className="mb-1 text-xs uppercase tracking-[0.16em] text-cyan-300/80">
                    Evidence
                  </p>
                  <p>{block.evidence}</p>
                </div>
                <div>
                  <p className="mb-1 text-xs uppercase tracking-[0.16em] text-emerald-300/80">
                    Fix
                  </p>
                  <p>{block.fix}</p>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="mb-10 rounded-xl border border-white/10 bg-white/[0.02] p-6">
        <p className="mb-2 text-xs uppercase tracking-[0.16em] text-amber-300/80">Execution path</p>
        <h2 className="mb-4 text-xl font-semibold text-white">
          What the next release loop should look like
        </h2>
        <div className="grid gap-3 md:grid-cols-2">
          {EXECUTION_STEPS.map((step, index) => (
            <div key={step} className="rounded-lg border border-white/10 bg-black/20 p-4">
              <p className="mb-2 text-xs uppercase tracking-[0.14em] text-slate-400">
                Step {index + 1}
              </p>
              <p className="text-sm leading-relaxed text-slate-200">{step}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mb-10 grid gap-6 md:grid-cols-2">
        <div className="rounded-xl border border-white/10 bg-white/[0.02] p-5">
          <p className="mb-3 text-xs uppercase tracking-[0.16em] text-cyan-300/80">
            AiVIS proof value
          </p>
          <p className="text-sm leading-relaxed text-slate-300">
            If AiVIS can show that a real mobile mechanic in Gainesville becomes easier for answer
            engines to identify, summarize, and cite after structural remediation, that is stronger
            than another abstract article about AI SEO. It demonstrates operational visibility
            engineering on a business with real local demand and real-world trust constraints.
          </p>
        </div>

        <div className="rounded-xl border border-white/10 bg-white/[0.02] p-5">
          <p className="mb-3 text-xs uppercase tracking-[0.16em] text-cyan-300/80">
            Integrity note
          </p>
          <p className="text-sm leading-relaxed text-slate-300">
            This page is intentionally a baseline case file, not a fabricated before-and-after win.
            The current evidence supports a 60/100 starting score, mixed citation coverage, and a
            credible fix path. The next claim should only be published after a re-audit confirms a
            measurable retrieval change.
          </p>
        </div>
      </section>

      <section className="mb-10 rounded-xl border border-white/10 bg-white/[0.02] p-6">
        <h2 className="mb-4 text-xl font-semibold text-white">Case-file FAQ</h2>
        <div className="space-y-4">
          {FAQ_ITEMS.map((item) => (
            <div key={item.question} className="rounded-lg border border-white/10 bg-black/20 p-4">
              <h3 className="mb-2 text-sm font-semibold text-white">{item.question}</h3>
              <p className="text-sm leading-relaxed text-slate-300">{item.answer}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-10 flex flex-col gap-4 rounded-xl border border-white/10 bg-white/[0.02] p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-base font-semibold text-white">
            Use the case file, then test the same system on your site
          </p>
          <p className="mt-1 text-sm text-slate-400">
            Review the methodology, then run a live citation audit on a page that matters.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link
            to="/methodology"
            className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-4 py-2 text-sm font-medium text-slate-200 transition-colors hover:border-white/25 hover:text-white"
          >
            Review methodology <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            to="/"
            className="inline-flex items-center gap-2 rounded-lg border border-cyan-500/30 px-4 py-2 text-sm font-medium text-cyan-300 transition-colors hover:bg-white/5"
          >
            Run your citation scan <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </section>
    </PublicPageFrame>
  );
}

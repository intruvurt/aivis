import React from 'react';
import { Link } from 'react-router-dom';
import {
  Radar,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  ResponsiveContainer,
  Legend,
} from 'recharts';
import { usePageMeta } from '../hooks/usePageMeta.js';
import {
  buildBreadcrumbSchema,
  buildItemListSchema,
  buildWebPageSchema,
  buildFaqSchema,
  buildSharedProductSchema,
} from '../lib/seoSchema.js';
import { PROMPT_FAMILIES } from '../content/competitorPromptMap.js';
import TopicClusterRail from '../components/TopicClusterRail.js';

const competitors = [
  {
    name: 'Semrush',
    category: 'Traditional SEO suite',
    realTimeAudit: 'Partial',
    multiModelChecks: 'No',
    evidenceLayer: 'Limited',
    aiCitationTesting: 'No',
    aiVisibilityScore: 'Partial',
  },
  {
    name: 'Ahrefs',
    category: 'Backlinks + SEO intelligence',
    realTimeAudit: 'Partial',
    multiModelChecks: 'No',
    evidenceLayer: 'Limited',
    aiCitationTesting: 'No',
    aiVisibilityScore: 'Partial',
  },
  {
    name: 'Surfer SEO',
    category: 'Content optimization',
    realTimeAudit: 'Partial',
    multiModelChecks: 'No',
    evidenceLayer: 'Limited',
    aiCitationTesting: 'No',
    aiVisibilityScore: 'Limited',
  },
  {
    name: 'Clearscope',
    category: 'Content scoring',
    realTimeAudit: 'No',
    multiModelChecks: 'No',
    evidenceLayer: 'Limited',
    aiCitationTesting: 'No',
    aiVisibilityScore: 'Limited',
  },
  {
    name: 'MarketMuse',
    category: 'Content planning',
    realTimeAudit: 'No',
    multiModelChecks: 'No',
    evidenceLayer: 'Limited',
    aiCitationTesting: 'No',
    aiVisibilityScore: 'Limited',
  },
  {
    name: 'RankScale',
    category: 'AI-enhanced SEO',
    realTimeAudit: 'Partial',
    multiModelChecks: 'No',
    evidenceLayer: 'No',
    aiCitationTesting: 'No',
    aiVisibilityScore: 'No',
  },
];

const comparisonLinks: { name: string; path: string }[] = [
  { name: 'AiVIS Cite Ledger vs Semrush', path: '/compare/aivis-vs-semrush' },
  { name: 'AiVIS Cite Ledger vs Ahrefs', path: '/compare/aivis-vs-ahrefs' },
  { name: 'AiVIS Cite Ledger vs RankScale', path: '/compare/aivis-vs-rankscale' },
  { name: 'AiVIS Cite Ledger vs Otterly.AI', path: '/compare/aivis-vs-otterly' },
  { name: 'AiVIS Cite Ledger vs Profound.ai', path: '/compare/aivis-vs-profound' },
  { name: 'AiVIS Cite Ledger vs Reaudit', path: '/compare/aivis-vs-reaudit' },
];

/** Map a capability cell value ("Yes" | "Partial" | "Limited" | "No") to a 0-100 score. */
function capabilityScore(value: string): number {
  const v = value.toLowerCase();
  if (v === 'yes') return 100;
  if (v === 'partial') return 60;
  if (v === 'limited') return 30;
  return 0;
}

/** Build radar series for a single competitor from the real comparison data. */
function buildRadarSeries(name: string, c: (typeof competitors)[number]) {
  return {
    name,
    'Real-time URL audit': capabilityScore(c.realTimeAudit),
    'Multi-model checks': capabilityScore(c.multiModelChecks),
    'Evidence layer': capabilityScore(c.evidenceLayer),
    'AI citation testing': capabilityScore(c.aiCitationTesting),
    'AI visibility score': capabilityScore(c.aiVisibilityScore),
  };
}

const AIVIS_RADAR = {
  name: 'AiVIS Cite Ledger',
  'Real-time URL audit': 100,
  'Multi-model checks': 100,
  'Evidence layer': 100,
  'AI citation testing': 100,
  'AI visibility score': 100,
};

const RADAR_AXES = [
  'Real-time URL audit',
  'Multi-model checks',
  'Evidence layer',
  'AI citation testing',
  'AI visibility score',
];

const RADAR_COLORS = ['#22ff6e', '#0ea5e9', '#f59e0b', '#f43f5e', '#a78bfa', '#34d399', '#fb923c'];

const comparisonFaq = [
  {
    question: 'How should I use these comparison pages?',
    answer:
      'Use them for high-intent prompts where buyers compare alternatives. Each page should answer category fit, technical differentiation, and remediation depth in the first screen.',
  },
  {
    question: 'What prompts should these pages target?',
    answer:
      'Prioritize comparison prompts, implementation prompts, and proof prompts. Those families produce the highest displacement risk in AI-generated answers.',
  },
  {
    question: 'How do I validate improvement?',
    answer:
      'Re-run prompt families weekly, then compare citation-state movement against structural changes on each comparison page.',
  },
];

const COMPARE_QUERY_CLUSTERS = [
  {
    title: 'Alternative Evaluation Queries',
    summary:
      'Anchors aligned to users comparing AI visibility tooling with transactional purchase intent.',
    links: [
      {
        label: 'Best AI Search visibility tool in 2026: AiVIS Cite Ledger vs Semrush',
        to: '/compare/aivis-vs-semrush',
        context: 'legacy SEO vs citation-layer fit',
        promptFamilyId: 'comparison',
        telemetryTag: 'compare_cluster_semrush_eval',
      },
      {
        label: 'AiVIS Cite Ledger vs Ahrefs for AI citation readiness',
        to: '/compare/aivis-vs-ahrefs',
        context: 'backlink stack vs answer-engine diagnostics',
        promptFamilyId: 'comparison',
        telemetryTag: 'compare_cluster_ahrefs_eval',
      },
      {
        label: 'AiVIS Cite Ledger vs RankScale for answer engine visibility',
        to: '/compare/aivis-vs-rankscale',
        context: 'AI-enhanced SEO vs evidence-led remediation',
        promptFamilyId: 'comparison',
        telemetryTag: 'compare_cluster_rankscale_eval',
      },
    ],
  },
  {
    title: 'Decision-To-Implementation Queries',
    summary: 'Anchors aligned to users ready to run audits, validate outcomes and ship fixes.',
    links: [
      {
        label: 'How to improve AI citation readiness after choosing a platform',
        to: '/guide',
        context: 'baseline to retest workflow',
        promptFamilyId: 'implementation',
        telemetryTag: 'compare_cluster_implementation_workflow',
      },
      {
        label: 'AI search visibility benchmark and proof criteria',
        to: '/compare/ai-visibility-platform-benchmark-2026',
        context: 'evidence-led benchmark framing',
        promptFamilyId: 'proof',
        telemetryTag: 'compare_cluster_benchmark_proof',
      },
      {
        label: 'Run AI citation analysis now',
        to: '/app/analyze',
        context: 'fast conversion to live scan',
        promptFamilyId: 'implementation',
        telemetryTag: 'compare_cluster_run_audit',
      },
    ],
  },
] as const;

export default function ComparisonPage() {
  usePageMeta({
    title: 'AiVIS Cite Ledger vs Alternatives | AI Search Visibility Tool Comparison',
    description:
      'Compare AiVIS Cite Ledger vs Semrush, Ahrefs, Surfer SEO, Clearscope and MarketMuse for AI citation-readiness and answer engine visibility.',
    path: '/compare',
    structuredData: [
      buildItemListSchema(
        competitors.map((c) => ({ name: `${c.name} – ${c.category}`, path: '/compare' }))
      ),
      buildWebPageSchema({
        path: '/compare',
        name: 'AiVIS Cite Ledger vs Alternatives | AI Visibility Tool Comparison',
        description:
          'Side-by-side comparison of AiVIS Cite Ledger against traditional SEO and AI visibility tools.',
      }),
      buildFaqSchema(comparisonFaq, { path: '/compare' }),
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Comparison', path: '/compare' },
      ]),
      buildSharedProductSchema(),
    ],
  });

  return (
    <div className="text-white py-10">
      <section className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 pb-12">
        <div className="card-charcoal rounded-2xl p-6 border border-white/10">
          <div className="mb-5">
            <h1 className="text-2xl font-semibold text-white">
              AiVIS Cite Ledger vs Top Alternatives
            </h1>
            <p className="text-white/60 text-sm mt-1">
              See the exact boundary: what AiVIS Cite Ledger checks that traditional SEO suites and
              lighter AI tools usually miss.
            </p>
          </div>

          <section className="mb-6 rounded-xl border border-cyan-400/20 bg-cyan-500/[0.08] p-4">
            <h2 className="text-lg font-semibold text-white mb-2">Quick answer</h2>
            <p className="text-sm text-white/75 leading-relaxed">
              Traditional SEO platforms optimize page rank and backlinks. AiVIS Cite Ledger focuses
              on answer-engine citation readiness: whether AI systems can extract, trust and cite
              your content with evidence-linked corrective actions.
            </p>
          </section>

          <TopicClusterRail
            className="mb-6"
            eyebrow="Compare hub conversion clusters"
            heading="High-intent comparison query paths"
            description="These anchors are tuned to converting comparison families: alternative evaluation, proof validation, and direct audit activation."
            telemetrySource="compare_cluster_rail"
            pageContext="compare_hub"
            clusters={COMPARE_QUERY_CLUSTERS}
          />

          <div className="mb-6 rounded-xl border border-white/10 bg-charcoal-light/40 p-3">
            <h2 className="text-sm font-semibold text-white/80 mb-2">
              Capability coverage — AiVIS Cite Ledger vs alternatives
            </h2>
            <div className="w-full h-[420px]">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart
                  cx="50%"
                  cy="50%"
                  outerRadius="72%"
                  data={RADAR_AXES.map((axis) => {
                    const row: Record<string, string | number> = { axis };
                    row['AiVIS Cite Ledger'] = AIVIS_RADAR[axis as keyof typeof AIVIS_RADAR];
                    competitors.forEach((c, i) => {
                      row[c.name] = buildRadarSeries(c.name, c)[
                        axis as keyof ReturnType<typeof buildRadarSeries>
                      ];
                    });
                    return row;
                  })}
                >
                  <PolarGrid stroke="rgba(255,255,255,0.15)" />
                  <PolarAngleAxis
                    dataKey="axis"
                    tick={{ fill: 'rgba(255,255,255,0.7)', fontSize: 12 }}
                  />
                  <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} />
                  <Radar
                    name="AiVIS Cite Ledger"
                    dataKey="AiVIS Cite Ledger"
                    stroke="#22ff6e"
                    fill="#22ff6e"
                    fillOpacity={0.35}
                    strokeWidth={2}
                  />
                  {competitors.map((c, i) => (
                    <Radar
                      key={c.name}
                      name={c.name}
                      dataKey={c.name}
                      stroke={RADAR_COLORS[(i + 1) % RADAR_COLORS.length]}
                      fill={RADAR_COLORS[(i + 1) % RADAR_COLORS.length]}
                      fillOpacity={0.08}
                      strokeWidth={1.5}
                    />
                  ))}
                  <Legend wrapperStyle={{ fontSize: 12, color: 'rgba(255,255,255,0.7)' }} />
                </RadarChart>
              </ResponsiveContainer>
            </div>
            <p className="text-xs text-white/50 mt-2">
              Scores are derived from the capability table below (Yes = 100, Partial = 60, Limited =
              30, No = 0). This is a positioning snapshot, not an independent benchmark.
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <thead>
                <tr className="border-b border-white/10 text-left text-white/70">
                  <th className="py-3 pr-4 font-medium">Platform</th>
                  <th className="py-3 pr-4 font-medium">Primary Category</th>
                  <th className="py-3 pr-4 font-medium">Real-Time URL Audit</th>
                  <th className="py-3 pr-4 font-medium">Triple-Check / Multi-Model</th>
                  <th className="py-3 pr-4 font-medium">Evidence Layer</th>
                  <th className="py-3 pr-4 font-medium">AI Citation Testing</th>
                  <th className="py-3 font-medium">AI Visibility Scoring</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-white/10/60 bg-charcoal/30">
                  <td className="py-3 pr-4 font-semibold text-white">AiVIS Cite Ledger</td>
                  <td className="py-3 pr-4 text-white/80">AiVIS Cite Ledger | CITE LEDGER </td>
                  <td className="py-3 pr-4 text-white/80">Yes</td>
                  <td className="py-3 pr-4 text-white/80">Yes (Signal + Score Fix)</td>
                  <td className="py-3 pr-4 text-white/80">Yes (BRAG)</td>
                  <td className="py-3 pr-4 text-white/80">Yes (Signal + Score Fix)</td>
                  <td className="py-3 text-white/80">Yes</td>
                </tr>
                {competitors.map((c) => (
                  <tr key={c.name} className="border-b border-white/10/40 last:border-b-0">
                    <td className="py-3 pr-4 text-white/80 font-medium">{c.name}</td>
                    <td className="py-3 pr-4 text-white/65">{c.category}</td>
                    <td className="py-3 pr-4 text-white/65">{c.realTimeAudit}</td>
                    <td className="py-3 pr-4 text-white/65">{c.multiModelChecks}</td>
                    <td className="py-3 pr-4 text-white/65">{c.evidenceLayer}</td>
                    <td className="py-3 pr-4 text-white/65">{c.aiCitationTesting}</td>
                    <td className="py-3 text-white/65">{c.aiVisibilityScore}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="text-xs text-white/50 mt-4">
            Compare surfaces a positioning snapshot: where your brand appears in AI-generated
            answers relative to category competitors. This is not an independent benchmark. It is a
            retrieval-grounded view of the current citation landscape. For public claim boundaries,
            see{' '}
            <Link to="/methodology" className="text-white/80 hover:text-white">
              Claims & Methodology
            </Link>
            .
          </p>

          {/* ── Detailed Comparison Links ── */}
          <div className="mt-8 border-t border-white/10 pt-6">
            <h2 className="text-lg font-semibold text-white mb-3">Detailed Comparisons</h2>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {comparisonLinks.map((l) => (
                <Link
                  key={l.path}
                  to={l.path}
                  className="rounded-lg border border-white/10 bg-white/[0.03] px-4 py-3 text-sm text-white/75 hover:text-white hover:border-cyan-400/30 hover:bg-cyan-500/[0.06] transition"
                >
                  {l.name} &rarr;
                </Link>
              ))}
            </div>
          </div>

          <div className="mt-8 border-t border-white/10 pt-6">
            <h2 className="text-lg font-semibold text-white mb-3">Prompt Families To Prioritize</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {PROMPT_FAMILIES.map((family) => (
                <div
                  key={family.id}
                  className="rounded-lg border border-white/10 bg-white/[0.03] p-3"
                >
                  <p className="text-sm font-semibold text-white">{family.title}</p>
                  <p className="text-xs text-white/55 mt-1">{family.objective}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-8 border-t border-white/10 pt-6 flex flex-wrap gap-3">
            <Link
              to="/compare/ai-visibility-platform-benchmark-2026"
              className="rounded-lg border border-white/10 bg-white/[0.03] px-4 py-2 text-sm text-white/75 hover:text-white"
            >
              2026 benchmark comparison
            </Link>
            <Link
              to="/research/ai-citation-patterns-2026"
              className="rounded-lg border border-white/10 bg-white/[0.03] px-4 py-2 text-sm text-white/75 hover:text-white"
            >
              Original citation research
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}

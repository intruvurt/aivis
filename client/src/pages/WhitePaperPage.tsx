import React from 'react';
import { Link } from 'react-router-dom';
import { FileText } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta';
import PublicPageFrame from '../components/PublicPageFrame';
import {
  BASE_URL,
  buildWebPageSchema,
  buildBreadcrumbSchema,
  buildFounderPersonSchema,
  buildOrganizationRef,
} from '../lib/seoSchema';

const PAGE_TITLE =
  'AI Citation Readiness and Evidence-Linked Audit Systems: The CITE LEDGER Framework';
const PAGE_URL = `${BASE_URL}/white-paper`;
const WHITE_PAPER_PDF_PATH = '/aivis-cite-ledger-ai-citation-readiness-white-paper.pdf';
const WHITE_PAPER_PDF_URL = `${BASE_URL}${WHITE_PAPER_PDF_PATH}`;

const schema = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'ScholarlyArticle',
      '@id': `${PAGE_URL}#article`,
      headline: PAGE_TITLE,
      name: PAGE_TITLE,
      description:
        'Defines the scoring model across ten scoring families (avs-v3), BRAG evidence protocol, and CITE LEDGER infrastructure for transforming web content into structured, verifiable citation-ready records. Bridges the gap between traditional SEO and structural requirements of retrieval-augmented generation systems.',
      url: PAGE_URL,
      sameAs: [WHITE_PAPER_PDF_URL],
      datePublished: '2026-05-01',
      dateModified: '2026-06-21',
      version: '1.0',
      inLanguage: 'en',
      author: buildFounderPersonSchema(),
      publisher: buildOrganizationRef(),
      about: [
        { '@type': 'Thing', name: 'AI citation readiness' },
        { '@type': 'Thing', name: 'CITE LEDGER evidence framework' },
        { '@type': 'Thing', name: 'BRAG evidence protocol' },
        { '@type': 'Thing', name: 'structured data for AI systems' },
        { '@type': 'Thing', name: 'retrieval-augmented generation' },
        { '@type': 'Thing', name: 'answer engine optimization' },
      ],
      keywords:
        'AI citation readiness, CITE LEDGER, BRAG evidence, structured data, RAG, AEO, entity authority, ten scoring families avs-v3',
      isAccessibleForFree: true,
      encoding: {
        '@type': 'MediaObject',
        '@id': `${PAGE_URL}#pdf`,
        name: `${PAGE_TITLE} (PDF)`,
        contentUrl: WHITE_PAPER_PDF_URL,
        encodingFormat: 'application/pdf',
      },
      license: 'https://creativecommons.org/licenses/by/4.0/',
    },
    buildWebPageSchema({
      path: '/white-paper',
      name: 'White Paper | AiVIS Cite Ledger, AI Citation Readiness & CITE LEDGER Framework',
      description:
        'Full white paper PDF defining the scoring model across ten scoring families (avs-v3), BRAG evidence protocol, and CITE LEDGER infrastructure for AI-readable, citation-ready web content.',
    }),
    buildBreadcrumbSchema([
      { name: 'Home', path: '/' },
      { name: 'White Paper', path: '/white-paper' },
    ]),
  ],
};

const SECTIONS = [
  {
    id: 'abstract',
    label: 'Abstract',
    content: [
      'Retrieval-augmented generation (RAG) systems and AI answer engines do not rank websites. They extract structured representations of entities, claims, and authorities from web content and encode them into citation decisions that are invisible to traditional analytics.',
      'This paper defines the CITE LEDGER framework, a deterministic pipeline for measuring, recording, and improving the probability that a web entity is correctly identified, attributed, and cited within AI-generated answers. The framework operationalizes citation readiness as a composite score across ten scoring families (avs-v3) grounded in crawl-observable, hash-locked evidence records.',
      'We introduce the BRAG zero-hallucination evidence gate as the audit trail that connects each dimension score to a real on-page or off-page signal. Claims that cannot be retrieved or verified are marked unknown rather than being smoothed into the score. We describe the pipeline architecture, scoring model, grade thresholds, and corrective action path that collectively form the AiVIS Cite Ledger visibility engine.',
    ],
  },
  {
    id: 'problem',
    label: '1. The Citation Readiness Problem',
    content: [
      'Search engine optimization operates on the assumption that visibility is a function of ranking signals. Answer engine optimization faces a structurally different problem: an entity can rank first in Google and fail to appear in any AI-generated answer about its own category.',
      'AI systems extract entities from web content during pre-training and at inference time through retrieval. Both stages require structured, unambiguous, machine-readable declarations of who an entity is, what it does, and why it should be trusted. Most websites provide none of this.',
      'The gap between appearing in search and being cited in AI answers is the citation readiness gap. It is caused by three structural failures: (1) absent or incomplete entity declarations in schema.org JSON-LD, (2) content that lacks extractable factual claims, and (3) technical barriers that prevent AI crawlers from accessing page content.',
      'These failures are not visible to traditional analytics tools because they manifest at the extraction layer, not the ranking layer. Addressing them requires a different class of audit, one that models what an AI system would attempt to extract, what it would find, and what it would record.',
    ],
  },
  {
    id: 'dimensions',
    label: '2. Scoring Across Ten Weighted Families (avs-v3)',
    content: [
      'The AiVIS Cite Ledger composite score (0–100) is computed across ten scoring families. The model was originally described as a 7-dimension framework (legacy); avs-v3 (June 2026) rebalanced weights away from basic hygiene toward the signals that actually drive AI citation — entity clarity, structured data quality, and off-page authority. The ten families and their production weights are listed below.',
      'Families sum to 100. The ecommerce family (not listed) applies conditionally to SaaS and commerce verticals; it carries a 0 base weight and is only activated when platform signals are detected.',
    ],
    table: [
      {
        dim: 'Schema & Structured Data',
        weight: '18%',
        basis:
          'JSON-LD presence (hard blocker if absent), schema type coverage, entity references, relationship completeness, syntax validity, multi-type diversity',
      },
      {
        dim: 'Entity & Heading Signals',
        weight: '14%',
        basis:
          'Single H1 presence (hard blocker if absent), H2 section structure, title-to-OG title semantic consistency, entity declaration clarity',
      },
      {
        dim: 'Authority & E-E-A-T',
        weight: '12%',
        basis:
          'Off-page citation signals: Knowledge Graph entity record, SERP top-10 organic presence, featured snippet or knowledge panel ownership, external source citations on-page',
      },
      {
        dim: 'Meta Tags & Open Graph',
        weight: '10%',
        basis:
          'Title tag presence (hard blocker), meta description, OG title and description, OG image, HTML lang attribute',
      },
      {
        dim: 'Content Depth',
        weight: '10%',
        basis:
          'Word count ≥ 300, question-style H2 headings for snippet eligibility, TL;DR or summary block presence',
      },
      {
        dim: 'Crawlability & Bot Access',
        weight: '8%',
        basis:
          'robots.txt accessible, AI crawlers (GPTBot, etc.) not blocked (hard blocker if blocked), llms.txt advisory file',
      },
      {
        dim: 'Renderability & Page Speed',
        weight: '8%',
        basis:
          'Page load under 3 s, LCP under 2500 ms, images present, image alt text coverage ≥ 80%',
      },
      {
        dim: 'Citation Signal Quality',
        weight: '8%',
        basis:
          'Meta description length 25–160 chars for snippet eligibility, meta/OG description consistency, TL;DR positioned at top',
      },
      {
        dim: 'Indexability & Link Graph',
        weight: '6%',
        basis:
          'Canonical URL set, internal links present for crawl-graph connectivity, external links present, XML sitemap accessible',
      },
      {
        dim: 'Security & Trust Signals',
        weight: '6%',
        basis:
          'HTTPS canonical URL, language/hreflang targeting, zero evidence contradictions across metadata',
      },
    ],
    contentAfterTable: [
      'Composite score = sum of per-family scores. Each family starts at its maximum weight; failing rules deduct points within that family. Raw score is then subject to hard-blocker caps: one blocker → cap 79; three or more blockers → cap 59.',
      'Hard blockers: (1) AI crawlers blocked in robots.txt, (2) missing JSON-LD structured data, (3) missing title tag, (4) missing H1. Any single hard blocker prevents a score above 79 regardless of other dimension performance. This reflects the structural reality that AI systems cannot correctly attribute or extract content when these signals are absent.',
      'Structural score vs. authority score: the platform reports a separate structural score (page-only signals, normalized from the 88% of weight that excludes authority) and an authority score (the authority family normalized to 0–100). A high structural score with a low authority score indicates a technically well-optimized but under-cited entity — common for new domains with strong on-page practices.',
    ],
  },
  {
    id: 'grade-thresholds',
    label: '3. Grade Thresholds and Citation Probability Bands',
    content: [
      'Score bands map to five citation readiness tiers. Each tier predicts a qualitative citation outcome class rather than an exact probability, because citation behavior varies across AI models and query types.',
    ],
    gradeTable: [
      {
        grade: 'A',
        band: '85–100',
        tier: 'Elite',
        outcome:
          'Extractable, attributable, and citation-probable. Entity schema is complete and content is dense with structured claims.',
      },
      {
        grade: 'B',
        band: '70–84',
        tier: 'Ready',
        outcome:
          'Likely to appear in AI answers for on-brand queries. Minor structural improvements can push to Elite.',
      },
      {
        grade: 'C',
        band: '50–69',
        tier: 'Partial',
        outcome:
          'May appear in AI answers but is often displaced by better-structured competitors. Schema gaps and content depth are primary failure modes.',
      },
      {
        grade: 'D',
        band: '30–49',
        tier: 'Blocked',
        outcome:
          'Rarely cited. Critical structural failures present. AI systems cannot reliably extract an entity identity from the page.',
      },
      {
        grade: 'F',
        band: '0–29',
        tier: 'Invisible',
        outcome:
          'Effectively absent from AI answer systems. Crawler access may be blocked or content is too thin to produce extractable representations.',
      },
    ],
  },
  {
    id: 'brag',
    label: '4. BRAG Evidence Protocol',
    content: [
      'BRAG is the zero-hallucination evidence gate inside AiVIS Cite Ledger. The protocol defines the evidence chain that connects each dimension score to a crawl-observable signal. No dimension score may be assigned without at least one traceable BRAG entry, and no unsupported claim is allowed to bypass the gate.',
      'Each BRAG entry records: (1) the signal type (e.g., json_ld_schemas, robots_txt, word_count), (2) the measured value, (3) the target threshold, (4) the pass/fail status, and (5) the citation probability impact.',
      'BRAG entries are hash-locked at scan time and written to the CITE LEDGER. They cannot be retroactively modified. This makes the audit reproducible: any auditor running the same scan against the same URL state should arrive at the same BRAG entries and the same composite score.',
      'The protocol prevents two common audit failure modes: (a) fabricated findings not backed by observable signals, and (b) inflated scores from over-crediting partial signal presence. BRAG requires a measured value and a target threshold for every entry, and marks unsupported states unknown instead of guessing through them.',
    ],
  },
  {
    id: 'cite-ledger',
    label: '5. CITE LEDGER Infrastructure',
    content: [
      'The CITE LEDGER is the persistent, immutable record layer that stores every citation test result, dimension score, BRAG entry, and scan metadata for a given URL at a given point in time.',
      'Each ledger record is keyed to a scan_id that serves as the traceability root for all downstream outputs: recommendations, fix plans, score comparisons, and re-audit deltas. No output produced by the AiVIS Cite Ledger pipeline may reference a claim not traceable to a scan_id and its associated ledger entries.',
      'The ledger architecture separates three concerns: (1) the citation test layer, which records raw AI model outputs and search signal extractions; (2) the dimension scoring layer, which aggregates signal measurements into weighted scores; and (3) the registry layer, which maintains current and historical visibility state per entity.',
      'Registry values are always derived from committed ledger rows. They cannot be manually authored or overridden. This guarantees that visibility scores reflect actual crawl state rather than editorial claims.',
    ],
  },
  {
    id: 'pipeline',
    label: '6. Audit Execution Pipeline',
    content: [
      'A full AiVIS Cite Ledger audit traverses eight stages in deterministic order. Stages 5–6 run concurrently. Stages 7–8 are strictly sequential and immutable.',
    ],
    steps: [
      {
        step: '1',
        label: 'Input Validation',
        detail:
          'Sanitize input, validate URL, enforce Zod schema. Reject malformed payloads before any DB or AI call.',
      },
      {
        step: '2',
        label: 'Authentication & Tier Resolution',
        detail: 'Validate JWT, resolve user tier from users table, enforce email verification.',
      },
      {
        step: '3',
        label: 'Usage Enforcement',
        detail:
          'Check monthly scan count against tier limits. Pre-execution usage lock written before scan begins.',
      },
      {
        step: '4',
        label: 'Entity Extraction',
        detail: 'Puppeteer scrape of target URL. Build structured entity graph from page content.',
      },
      {
        step: '5–6',
        label: 'Parallel Signal Layer',
        detail:
          'Citation testing, web search validation, AI provider inference, mention tracking, and SERP signals all run concurrently.',
      },
      {
        step: '6',
        label: 'Citation Resolution Gate',
        detail:
          'Every AI claim is either citation-backed (matched to a real signal) or labeled uncited and flagged in the ledger.',
      },
      {
        step: '7',
        label: 'Ledger Commit',
        detail:
          'Citation records written to CITE LEDGER with scan_id. Hash-locked. No post-write mutation permitted.',
      },
      {
        step: '8',
        label: 'Registry Derivation',
        detail:
          'Compute visibility_registry aggregates only from committed ledger rows. Assemble and cache structured response.',
      },
    ],
  },
  {
    id: 'entity-authority',
    label: '7. Entity Authority and the sameAs Signal',
    content: [
      'Entity authority measures how many independent, verifiable sources co-reference the same entity. In schema.org terms, this is the sameAs property, a list of external profile URLs that collectively anchor the entity identity across the web graph.',
      'For a person entity (founder, author, researcher), sameAs should include professional profiles (LinkedIn, ORCID, GitHub), community presence (Indie Hackers, Product Hunt), and academic records (Zenodo, ResearchGate). Each additional sameAs link reduces entity ambiguity and increases the probability that AI training corpora correctly identify the entity.',
      'For an organization entity, sameAs should include the canonical domain, official social profiles, community directories, and any third-party publisher listings. The completeness of the sameAs array is a primary signal in the Schema & Structured Data dimension.',
      'AiVIS Cite Ledger treats incomplete sameAs arrays as a medium-priority finding in the Entity & Heading Signals dimension (14% weight). The fix is always the same: enumerate every verified, publicly accessible external profile and add it to the JSON-LD Person or Organization schema.',
    ],
  },
  {
    id: 'conclusion',
    label: '8. Conclusion',
    content: [
      'The transition from search-ranking optimization to citation-readiness engineering requires a different set of instruments. PageRank, domain authority, and backlink counts measure properties that AI answer systems do not directly evaluate.',
      'Citation readiness is a structural property of a web entity: how completely it is declared, how densely it embeds verifiable claims, and how accessible it is to AI crawlers. These properties are measurable, auditable, and improvable through targeted structural changes.',
      'The CITE LEDGER framework provides a deterministic basis for measuring citation readiness, recording evidence, and generating traceable corrective actions. The scoring model across ten weighted families (avs-v3) is calibrated to be honest — most websites score C or D — because the purpose of the audit is to identify real gaps, not generate optimistic reports.',
      'Version 1.0 of this white paper defines the foundational architecture. avs-v3 (June 2026) significantly rebalanced the scoring model: authority signals (12%) were introduced from zero, entity and heading signals rose to 14%, and basic hygiene families (crawlability, indexability, renderability) were reduced because they are table-stakes differentiators that a tidy but anonymous site can ace while remaining effectively uncited. Future versions will address multi-entity citation graphs, temporal visibility decay, and adversarial citation displacement patterns.',
    ],
  },
  {
    id: 'citation',
    label: 'How to Cite',
    content: [
      'Mason, R. (2026). AI Citation Readiness and Evidence-Linked Audit Systems: The CITE LEDGER Framework (Version 1.0). AiVIS Cite Ledger. https://aivis.biz/white-paper',
    ],
  },
];

export default function WhitePaperPage() {
  usePageMeta({
    title: 'White Paper | AiVIS Cite Ledger, AI Citation Readiness & CITE LEDGER Framework',
    description:
      'Full white paper defining the scoring model across ten scoring families (avs-v3), BRAG evidence protocol, and CITE LEDGER infrastructure for AI-readable, citation-ready web content.',
    path: '/white-paper',
    structuredData: schema,
  });

  return (
    <PublicPageFrame
      icon={FileText}
      title={PAGE_TITLE}
      subtitle="Evidence-backed citation readiness framework and public PDF"
    >
      <main id="white-paper-main-content" aria-label="White paper content">
        <article className="max-w-6xl mx-auto px-5 py-12" aria-labelledby="white-paper-heading">
          <nav className="text-xs text-white/40 mb-8 flex items-center gap-1.5">
            <Link to="/" className="hover:text-white/70 transition-colors">
              Home
            </Link>
            <span>/</span>
            <span className="text-white/60">White Paper</span>
          </nav>

          <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-2 mb-3">
                <span className="dt-badge">White Paper</span>
                <span className="text-xs text-white/40">v1.0 · May 2026</span>
              </div>
              <h1
                id="white-paper-heading"
                className="text-2xl font-medium text-white leading-tight"
              >
                {PAGE_TITLE}
              </h1>
              <p className="text-sm text-white/55 mt-2">
                Public access to the full PDF, with browser-native viewing opened in a separate tab.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <a
                href={WHITE_PAPER_PDF_PATH}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 rounded-lg border border-white/20 text-white/85 hover:border-[#22ff6e] hover:text-[#22ff6e] transition-colors text-sm"
              >
                Open PDF in New Tab
              </a>
              <a
                href={WHITE_PAPER_PDF_PATH}
                download
                className="px-4 py-2 rounded-lg bg-[#22ff6e] text-black font-medium hover:brightness-110 transition text-sm"
              >
                Download PDF
              </a>
            </div>
          </header>

          <section
            className="rounded-xl border border-white/10 bg-black/20 p-8"
            aria-labelledby="white-paper-access-heading"
          >
            <div className="mx-auto max-w-3xl">
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-6 md:p-8">
                <div className="text-[11px] uppercase tracking-[0.24em] text-white/45">
                  Access Path
                </div>
                <h2 id="white-paper-access-heading" className="mt-3 text-xl font-medium text-white">
                  Open the white paper in your browser PDF viewer
                </h2>
                <p className="mt-3 text-sm leading-6 text-white/65">
                  Inline framing is disabled under the current security policy, so the PDF is served
                  through direct navigation instead of an embedded viewer. Use the actions above to
                  open the document in a new tab or download a local copy.
                </p>

                <div className="mt-6 grid gap-3 sm:grid-cols-2">
                  <a
                    href={WHITE_PAPER_PDF_PATH}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-xl border border-white/15 bg-white/[0.02] px-4 py-4 transition-colors hover:border-[#22ff6e] hover:text-[#22ff6e]"
                  >
                    <div className="text-sm font-medium text-white">Browser viewer</div>
                    <div className="mt-1 text-xs text-white/55">
                      Opens the canonical PDF URL in a separate tab.
                    </div>
                  </a>
                  <a
                    href={WHITE_PAPER_PDF_PATH}
                    download
                    className="rounded-xl border border-[#22ff6e]/30 bg-[#22ff6e]/10 px-4 py-4 transition-colors hover:border-[#22ff6e] hover:bg-[#22ff6e]/15"
                  >
                    <div className="text-sm font-medium text-white">Direct download</div>
                    <div className="mt-1 text-xs text-white/60">
                      Saves the source PDF without relying on a frame preview.
                    </div>
                  </a>
                </div>
              </div>
            </div>
          </section>

          {/* ── Full text body ── */}
          <div className="mt-12 space-y-12 max-w-3xl mx-auto">
            {SECTIONS.map((section) => (
              <section key={section.id} id={section.id} className="scroll-mt-24">
                <h2 className="text-base font-semibold text-white mb-4 pb-2 border-b border-white/[0.08]">
                  {section.label}
                </h2>

                {section.content?.map((para, i) => (
                  <p key={i} className="text-sm leading-7 text-white/70 mb-4">
                    {para}
                  </p>
                ))}

                {'table' in section && Array.isArray(section.table) && (
                  <div className="overflow-x-auto mt-4 mb-4">
                    <table className="w-full text-sm border-collapse">
                      <thead>
                        <tr className="border-b border-white/10">
                          <th className="text-left py-2 pr-4 text-[11px] uppercase tracking-wider text-white/40 font-medium w-48">
                            Dimension
                          </th>
                          <th className="text-left py-2 pr-4 text-[11px] uppercase tracking-wider text-white/40 font-medium w-16">
                            Weight
                          </th>
                          <th className="text-left py-2 text-[11px] uppercase tracking-wider text-white/40 font-medium">
                            Signals Evaluated
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {section.table.map((row) => (
                          <tr key={row.dim} className="border-b border-white/[0.05]">
                            <td className="py-3 pr-4 text-white font-medium align-top">
                              {row.dim}
                            </td>
                            <td className="py-3 pr-4 text-[#22ff6e] font-mono align-top">
                              {row.weight}
                            </td>
                            <td className="py-3 text-white/60 align-top">{row.basis}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {'gradeTable' in section && Array.isArray(section.gradeTable) && (
                  <div className="overflow-x-auto mt-4 mb-4">
                    <table className="w-full text-sm border-collapse">
                      <thead>
                        <tr className="border-b border-white/10">
                          <th className="text-left py-2 pr-3 text-[11px] uppercase tracking-wider text-white/40 font-medium">
                            Grade
                          </th>
                          <th className="text-left py-2 pr-3 text-[11px] uppercase tracking-wider text-white/40 font-medium">
                            Score
                          </th>
                          <th className="text-left py-2 pr-3 text-[11px] uppercase tracking-wider text-white/40 font-medium">
                            Tier
                          </th>
                          <th className="text-left py-2 text-[11px] uppercase tracking-wider text-white/40 font-medium">
                            Citation Outcome
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {section.gradeTable.map((row) => (
                          <tr key={row.grade} className="border-b border-white/[0.05]">
                            <td className="py-3 pr-3 text-[#22ff6e] font-mono font-bold align-top">
                              {row.grade}
                            </td>
                            <td className="py-3 pr-3 text-white font-mono align-top">{row.band}</td>
                            <td className="py-3 pr-3 text-white/80 align-top">{row.tier}</td>
                            <td className="py-3 text-white/60 align-top">{row.outcome}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {'steps' in section && Array.isArray(section.steps) && (
                  <ol className="mt-4 mb-4 space-y-3">
                    {section.steps.map((s) => (
                      <li key={s.step} className="flex gap-4">
                        <span className="shrink-0 w-8 h-8 rounded-full bg-[#22ff6e]/10 border border-[#22ff6e]/30 flex items-center justify-center text-xs font-mono text-[#22ff6e]">
                          {s.step}
                        </span>
                        <div className="pt-1">
                          <span className="text-sm font-medium text-white">{s.label}</span>
                          <span className="text-sm text-white/55 ml-2">— {s.detail}</span>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}

                {'contentAfterTable' in section &&
                  Array.isArray(section.contentAfterTable) &&
                  section.contentAfterTable.map((para, i) => (
                    <p key={i} className="text-sm leading-7 text-white/70 mb-4">
                      {para}
                    </p>
                  ))}
              </section>
            ))}
          </div>
        </article>
      </main>
    </PublicPageFrame>
  );
}

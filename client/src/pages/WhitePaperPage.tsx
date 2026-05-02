import React from 'react';
import { Link } from 'react-router-dom';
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

const schema = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'ScholarlyArticle',
      '@id': `${PAGE_URL}#article`,
      headline: PAGE_TITLE,
      name: PAGE_TITLE,
      description:
        'Defines the six-dimension scoring model, BRAG evidence protocol, and CITE LEDGER infrastructure for transforming web content into structured, verifiable citation-ready records. Bridges the gap between traditional SEO and structural requirements of retrieval-augmented generation systems.',
      url: PAGE_URL,
      datePublished: '2026-05-01',
      dateModified: '2026-05-01',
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
        'AI citation readiness, CITE LEDGER, BRAG evidence, structured data, RAG, AEO, entity authority, six-dimension scoring',
      isAccessibleForFree: true,
      license: 'https://creativecommons.org/licenses/by/4.0/',
    },
    buildWebPageSchema({
      path: '/white-paper',
      name: 'White Paper | AiVIS.biz — AI Citation Readiness & CITE LEDGER Framework',
      description:
        'Full white paper defining the six-dimension scoring model, BRAG evidence protocol, and CITE LEDGER infrastructure for AI-readable, citation-ready web content.',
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
      'This paper defines the CITE LEDGER framework — a deterministic pipeline for measuring, recording, and improving the probability that a web entity is correctly identified, attributed, and cited within AI-generated answers. The framework operationalizes citation readiness as a six-dimensional composite score grounded in crawl-observable, hash-locked evidence records.',
      'We introduce the BRAG (Based-Retrieval-Auditable-Grading) evidence protocol as the audit trail that connects each dimension score to a real on-page or off-page signal. We describe the pipeline architecture, scoring model, grade thresholds, and corrective action path that collectively form the AiVIS.biz visibility engine.',
    ],
  },
  {
    id: 'problem',
    label: '1. The Citation Readiness Problem',
    content: [
      'Search engine optimization operates on the assumption that visibility is a function of ranking signals. Answer engine optimization faces a structurally different problem: an entity can rank first in Google and fail to appear in any AI-generated answer about its own category.',
      'AI systems extract entities from web content during pre-training and at inference time through retrieval. Both stages require structured, unambiguous, machine-readable declarations of who an entity is, what it does, and why it should be trusted. Most websites provide none of this.',
      'The gap between appearing in search and being cited in AI answers is the citation readiness gap. It is caused by three structural failures: (1) absent or incomplete entity declarations in schema.org JSON-LD, (2) content that lacks extractable factual claims, and (3) technical barriers that prevent AI crawlers from accessing page content.',
      'These failures are not visible to traditional analytics tools because they manifest at the extraction layer, not the ranking layer. Addressing them requires a different class of audit — one that models what an AI system would attempt to extract, what it would find, and what it would record.',
    ],
  },
  {
    id: 'dimensions',
    label: '2. Seven-Dimension Scoring Model',
    content: [
      'The AiVIS.biz composite score is computed across seven weighted dimensions. Each dimension maps to a measurable class of on-page or technical signals. The weights below are the canonical production weights and are aligned with the live platform scoring system.',
    ],
    table: [
      {
        dim: 'Schema & Structured Data',
        weight: '20%',
        basis:
          'JSON-LD presence, type appropriateness, entity references, schema validity, relationship completeness',
      },
      {
        dim: 'Content Depth',
        weight: '18%',
        basis:
          'Word count, topical coverage, factual claim density, explanatory depth, originality',
      },
      {
        dim: 'Technical Trust',
        weight: '15%',
        basis: 'Crawl/index reliability, rendering integrity, robots/sitemap consistency, canonical access',
      },
      {
        dim: 'Meta Tags & Open Graph',
        weight: '15%',
        basis:
          'Title specificity, meta description completeness, Open Graph, canonical consistency',
      },
      {
        dim: 'AI Readability',
        weight: '12%',
        basis: 'Direct answer density, Q&A structure, extractable claims, atomic fact presence',
      },
      {
        dim: 'Heading Structure',
        weight: '10%',
        basis: 'H1 clarity, heading hierarchy, section scannability, subheading coverage',
      },
      {
        dim: 'Security & Trust',
        weight: '10%',
        basis: 'HTTPS/TLS posture, security headers, session trust and source reliability signals',
      },
    ],
    contentAfterTable: [
      'Composite score formula: (Schema & Structured Data × 0.20) + (Content Depth × 0.18) + (Technical Trust × 0.15) + (Meta Tags & Open Graph × 0.15) + (AI Readability × 0.12) + (Heading Structure × 0.10) + (Security & Trust × 0.10).',
      'Hard-blocker rule: zero schema coverage caps the composite score at 52 regardless of all other dimension scores. This reflects the empirical finding that AI systems with no structured entity declaration are unable to correctly attribute claims to a source, regardless of content quality.',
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
      'BRAG stands for Based-Retrieval-Auditable-Grading. The protocol defines the evidence chain that connects each dimension score to a crawl-observable signal. No dimension score may be assigned without at least one traceable BRAG entry.',
      'Each BRAG entry records: (1) the signal type (e.g., json_ld_schemas, robots_txt, word_count), (2) the measured value, (3) the target threshold, (4) the pass/fail status, and (5) the citation probability impact.',
      'BRAG entries are hash-locked at scan time and written to the CITE LEDGER. They cannot be retroactively modified. This makes the audit reproducible: any auditor running the same scan against the same URL state should arrive at the same BRAG entries and the same composite score.',
      'The protocol prevents two common audit failure modes: (a) fabricated findings not backed by observable signals, and (b) inflated scores from over-crediting partial signal presence. BRAG requires a measured value and a target threshold for every entry — vague assessments are structurally excluded.',
    ],
  },
  {
    id: 'cite-ledger',
    label: '5. CITE LEDGER Infrastructure',
    content: [
      'The CITE LEDGER is the persistent, immutable record layer that stores every citation test result, dimension score, BRAG entry, and scan metadata for a given URL at a given point in time.',
      'Each ledger record is keyed to a scan_id that serves as the traceability root for all downstream outputs: recommendations, fix plans, score comparisons, and re-audit deltas. No output produced by the AiVIS.biz pipeline may reference a claim not traceable to a scan_id and its associated ledger entries.',
      'The ledger architecture separates three concerns: (1) the citation test layer, which records raw AI model outputs and search signal extractions; (2) the dimension scoring layer, which aggregates signal measurements into weighted scores; and (3) the registry layer, which maintains current and historical visibility state per entity.',
      'Registry values are always derived from committed ledger rows. They cannot be manually authored or overridden. This guarantees that visibility scores reflect actual crawl state rather than editorial claims.',
    ],
  },
  {
    id: 'pipeline',
    label: '6. Audit Execution Pipeline',
    content: [
      'A full AiVIS.biz audit traverses eight stages in deterministic order. Stages 5–6 run concurrently. Stages 7–8 are strictly sequential and immutable.',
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
      'Entity authority measures how many independent, verifiable sources co-reference the same entity. In schema.org terms, this is the sameAs property — a list of external profile URLs that collectively anchor the entity identity across the web graph.',
      'For a person entity (founder, author, researcher), sameAs should include professional profiles (LinkedIn, ORCID, GitHub), community presence (Indie Hackers, Product Hunt), and academic records (Zenodo, ResearchGate). Each additional sameAs link reduces entity ambiguity and increases the probability that AI training corpora correctly identify the entity.',
      'For an organization entity, sameAs should include the canonical domain, official social profiles, community directories, and any third-party publisher listings. The completeness of the sameAs array is a primary signal in the Schema Coverage dimension.',
      'AiVIS.biz treats incomplete sameAs arrays as a medium-priority finding. The fix is always the same: enumerate every verified, publicly accessible external profile and add it to the JSON-LD Person or Organization schema.',
    ],
  },
  {
    id: 'conclusion',
    label: '8. Conclusion',
    content: [
      'The transition from search-ranking optimization to citation-readiness engineering requires a different set of instruments. PageRank, domain authority, and backlink counts measure properties that AI answer systems do not directly evaluate.',
      'Citation readiness is a structural property of a web entity: how completely it is declared, how densely it embeds verifiable claims, and how accessible it is to AI crawlers. These properties are measurable, auditable, and improvable through targeted structural changes.',
      'The CITE LEDGER framework provides a deterministic basis for measuring citation readiness, recording evidence, and generating traceable corrective actions. The six-dimension scoring model is calibrated to be honest — most websites score C or D — because the purpose of the audit is to identify real gaps, not to generate optimistic reports.',
      'Version 1.0 of this white paper defines the foundational architecture. Future versions will address multi-entity citation graphs, temporal visibility decay, and adversarial citation displacement patterns.',
    ],
  },
  {
    id: 'citation',
    label: 'How to Cite',
    content: [
      'Mason, R. (2026). AI Citation Readiness and Evidence-Linked Audit Systems: The CITE LEDGER Framework (Version 1.0). AiVIS.biz / Intruvurt Labs. https://aivis.biz/white-paper',
    ],
  },
];

export default function WhitePaperPage() {
  usePageMeta({
    title: 'White Paper | AiVIS.biz — AI Citation Readiness & CITE LEDGER Framework',
    description:
      'Full white paper defining the six-dimension scoring model, BRAG evidence protocol, and CITE LEDGER infrastructure for AI-readable, citation-ready web content.',
    canonical: PAGE_URL,
    schema,
  });

  return (
    <PublicPageFrame>
      <article className="max-w-3xl mx-auto px-5 py-12">
        {/* Breadcrumb */}
        <nav className="text-xs text-white/40 mb-8 flex items-center gap-1.5">
          <Link to="/" className="hover:text-white/70 transition-colors">
            Home
          </Link>
          <span>/</span>
          <span className="text-white/60">White Paper</span>
        </nav>

        {/* Header */}
        <header className="mb-10">
          <div className="inline-flex items-center gap-2 mb-4">
            <span className="dt-badge">White Paper</span>
            <span className="text-xs text-white/40">v1.0 · May 2026</span>
          </div>
          <h1 className="text-2xl font-medium text-white leading-tight mb-4">{PAGE_TITLE}</h1>
          <p className="text-sm text-white/55 leading-relaxed mb-5">
            Ryan Mason · AiVIS.biz / Intruvurt Labs ·{' '}
            <a
              href="https://orcid.org/0009-0008-3844-4738"
              target="_blank"
              rel="noopener noreferrer"
              className="text-white/60 hover:text-[#22ff6e] transition-colors underline underline-offset-2"
            >
              ORCID 0009-0008-3844-4738
            </a>
          </p>
          <div className="flex flex-wrap gap-2 text-xs">
            {[
              'AI citation readiness',
              'CITE LEDGER',
              'BRAG evidence',
              'structured data',
              'RAG systems',
              'AEO',
            ].map((tag) => (
              <span
                key={tag}
                className="rounded-full border border-white/10 px-2.5 py-0.5 text-white/50"
              >
                {tag}
              </span>
            ))}
          </div>
        </header>

        {/* TOC */}
        <nav className="dt-card mb-10 p-5" aria-label="Table of contents">
          <p className="text-xs font-semibold uppercase tracking-widest text-white/40 mb-3">
            Contents
          </p>
          <ol className="space-y-1.5 text-sm">
            {SECTIONS.map((s) => (
              <li key={s.id}>
                <a
                  href={`#${s.id}`}
                  className="text-white/60 hover:text-[#22ff6e] transition-colors"
                >
                  {s.label}
                </a>
              </li>
            ))}
          </ol>
        </nav>

        {/* Sections */}
        <div className="space-y-12">
          {SECTIONS.map((section) => (
            <section key={section.id} id={section.id}>
              <h2 className="text-base font-semibold text-white mb-4 border-b border-white/10 pb-2">
                {section.label}
              </h2>
              {section.content.map((para, i) => (
                <p key={i} className="text-sm text-white/70 leading-relaxed mb-3">
                  {para}
                </p>
              ))}

              {/* Dimension weight table */}
              {'table' in section && section.table && (
                <div className="overflow-x-auto my-5">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-white/10">
                        <th className="text-left py-2 pr-4 text-white/40 font-medium">Dimension</th>
                        <th className="text-left py-2 pr-4 text-white/40 font-medium">Weight</th>
                        <th className="text-left py-2 text-white/40 font-medium">Signal basis</th>
                      </tr>
                    </thead>
                    <tbody>
                      {section.table.map((row) => (
                        <tr key={row.dim} className="border-b border-white/5">
                          <td className="py-2 pr-4 text-white/70 font-medium whitespace-nowrap">
                            {row.dim}
                          </td>
                          <td className="py-2 pr-4 text-[#22ff6e] font-mono">{row.weight}</td>
                          <td className="py-2 text-white/50 leading-relaxed">{row.basis}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Content after table */}
              {'contentAfterTable' in section &&
                section.contentAfterTable?.map((para, i) => (
                  <p key={i} className="text-sm text-white/70 leading-relaxed mb-3">
                    {para}
                  </p>
                ))}

              {/* Grade table */}
              {'gradeTable' in section && section.gradeTable && (
                <div className="overflow-x-auto my-5">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-white/10">
                        <th className="text-left py-2 pr-3 text-white/40 font-medium">Grade</th>
                        <th className="text-left py-2 pr-3 text-white/40 font-medium">Score</th>
                        <th className="text-left py-2 pr-3 text-white/40 font-medium">Tier</th>
                        <th className="text-left py-2 text-white/40 font-medium">
                          Citation outcome
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {section.gradeTable.map((row) => (
                        <tr key={row.grade} className="border-b border-white/5">
                          <td className="py-2 pr-3 text-[#22ff6e] font-mono font-bold">
                            {row.grade}
                          </td>
                          <td className="py-2 pr-3 text-white/60 font-mono">{row.band}</td>
                          <td className="py-2 pr-3 text-white/70 whitespace-nowrap">{row.tier}</td>
                          <td className="py-2 text-white/50 leading-relaxed">{row.outcome}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Pipeline steps */}
              {'steps' in section && section.steps && (
                <ol className="space-y-3 mt-4">
                  {section.steps.map((s) => (
                    <li key={s.step} className="flex gap-3 text-sm">
                      <span className="shrink-0 w-6 h-6 rounded-full border border-white/15 flex items-center justify-center text-xs text-white/40 font-mono mt-0.5">
                        {s.step}
                      </span>
                      <div>
                        <span className="text-white/80 font-medium">{s.label}</span>
                        <span className="text-white/50"> — {s.detail}</span>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          ))}
        </div>

        {/* Footer links */}
        <footer className="mt-16 pt-8 border-t border-white/10">
          <div className="flex flex-wrap gap-4 text-xs text-white/40">
            <Link to="/methodology" className="hover:text-white/70 transition-colors">
              Methodology
            </Link>
            <Link to="/about" className="hover:text-white/70 transition-colors">
              About AiVIS.biz
            </Link>
            <Link to="/blogs" className="hover:text-white/70 transition-colors">
              Blog
            </Link>
            <a
              href="https://orcid.org/0009-0008-3844-4738"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-white/70 transition-colors"
            >
              ORCID
            </a>
          </div>
          <p className="text-xs text-white/25 mt-4">
            © 2026 AiVIS.biz / Intruvurt Labs. Licensed under{' '}
            <a
              href="https://creativecommons.org/licenses/by/4.0/"
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-2 hover:text-white/50 transition-colors"
            >
              CC BY 4.0
            </a>
            .
          </p>
        </footer>
      </article>
    </PublicPageFrame>
  );
}

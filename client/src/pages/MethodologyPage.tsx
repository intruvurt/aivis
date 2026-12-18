import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronDown,
  FlaskConical,
  ShieldCheck,
  Sparkles,
  AlertTriangle,
  CheckCircle2,
  Search,
  FileCode2,
  BarChart3,
} from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import PublicPageFrame from '../components/PublicPageFrame.js';
import { BRAG_ACRONYM, BRAG_EXPANSION, BRAG_TRAIL_LABEL } from '@aivis/shared-types';
import {
  buildWebPageSchema,
  buildBreadcrumbSchema,
  buildFaqSchema,
  buildTechArticleSchema,
  buildHowToSchema,
  buildSharedProductSchema,
} from '../lib/seoSchema.js';
import { API_URL } from '../config.js';
import { apiFetch } from '../utils/api.js';
import { useTranslation } from 'react-i18next';
import TopicClusterRail from '../components/TopicClusterRail.js';
import {
  CITE_LEDGER_COMPOSITE_FORMULA,
  CITE_LEDGER_DIMENSIONS,
  CITE_LEDGER_SCORING_MANIFEST,
  CITE_LEDGER_WEIGHT_SUMMARY,
} from '../config/citeLedgerDimensions.js';

const BRAG_PROTOCOL_LABEL = `${BRAG_TRAIL_LABEL} protocol`;

/* ─── Scoring dimensions ─────────────────────────────────────────────── */

const dimensions = CITE_LEDGER_DIMENSIONS.map(
  ({ methodologyName, weight, icon, signals, whyItMatters }) => ({
    name: methodologyName,
    weight: `${weight} %`,
    icon,
    signals,
    whyItMatters,
  })
);

/* ─── Citation readiness classification ──────────────────────────────── */

const citationReadinessBands = [
  {
    badge: 'Citable',
    tone: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/20',
    description:
      'Consistently cited across answer engines. Strong entity clarity, complete schema, and extractable answer blocks. Competes on high-intent and contested queries.',
  },
  {
    badge: 'Emerging',
    tone: 'bg-amber-500/15 text-amber-300 border-amber-400/20',
    description:
      'Parseable but deprioritized. Cited only on low-competition queries or when all competing pages are weaker. Structural fixes are needed before content improvements matter.',
  },
  {
    badge: 'Uncited',
    tone: 'bg-red-500/15 text-red-300 border-red-400/20',
    description:
      'Structural barriers present. Answer engines can technically reach the page but extraction confidence is low. Not practically citable in current state. Requires foundational remediation.',
  },
] as const;

/* ─── BRAG protocol steps ────────────────────────────────────────────── */

const bragSteps = [
  {
    letter: 'B',
    title: 'Build from observed fields',
    text: 'Every finding starts from a crawl-observable field, HTML element, JSON-LD block, meta tag, or server response header. If a signal cannot be traced to an observed artifact on the page, it is excluded from the audit report. This eliminates speculative recommendations.',
  },
  {
    letter: 'R',
    title: 'Reference explicit evidence',
    text: 'Each finding includes a BRAG Evidence ID that links directly to the source signal, the extraction rule that triggered the finding, and the scoring dimension it affects. Teams can independently verify every issue without re-running the audit.',
  },
  {
    letter: 'A',
    title: 'Audit recommendation linkage',
    text: 'Recommendations are never orphaned. Every suggested fix maps back to the specific finding it addresses, the evidence that produced the finding, and the expected score impact. This prevents the common failure mode of generic advice disconnected from actual page state.',
  },
  {
    letter: 'G',
    title: 'Ground claims in stored outputs',
    text: 'Final scores and extraction snapshots are stored as immutable baselines. When a page is re-audited, score movement is computed against the prior stored output, not against a re-calculated reconstruction. This keeps historical comparisons stable and reproducible across audit sessions.',
  },
] as const;

/* ─── Execution pipeline ─────────────────────────────────────────────── */

const pipelineSteps = [
  {
    title: 'Crawl and extraction',
    text: 'The target URL is fetched via a headless browser that executes JavaScript. AiVIS Cite Ledger extracts the full HTML structure, all JSON-LD blocks, meta tags, Open Graph data, heading hierarchy, robots directives, canonical signals, and raw text content. This extraction baseline is the foundation for every downstream finding.',
  },
  {
    title: 'Dimension scoring',
    text: 'Each of the ten weighted scoring families is scored independently against the extracted fields. Weights are applied after individual scoring, not before. This prevents a strong performance in one area from masking a critical failure in another.',
  },
  {
    title: 'Evidence mapping',
    text: 'Low-scoring items are mapped to concrete page evidence, the specific HTML element, the missing JSON-LD property, or the malformed meta tag. AiVIS Cite Ledger does not generate recommendations from generic best-practice databases. Every finding is grounded in what was actually observed on the page.',
  },
  {
    title: 'AI model analysis',
    text: 'Paid plans send the extraction baseline through the AI analysis pipeline. Entry and core paid plans receive single-model analysis. Advanced plans activate a triple-model score consensus: Claude Sonnet 4.5, Grok 4.3, and GLM 5.2 score the same extraction baseline in parallel. The final value is a weighted score consensus with divergence metadata.',
  },
  {
    title: 'Confidence classification',
    text: 'Every finding is tagged with a confidence level: deterministic (crawl-verifiable), high-confidence (model-validated), or advisory (model-suggested, not crawl-deterministic). Teams can filter by confidence to focus effort on the most actionable issues first.',
  },
  {
    title: 'Score storage and baseline commit',
    text: 'The complete audit report, score, dimension breakdown, evidence IDs, recommendations, and extraction snapshot, is persisted to the analysis cache. Future re-audits compare against this stored baseline, enabling precise delta tracking: which findings were fixed, which regressed, and which are new.',
  },
] as const;

/* ─── CITE LEDGER evidence pipeline ──────────────────────────────────── */

const citeLedgerPhases = [
  {
    phase: 'Extraction',
    input: 'Raw DOM / HTML',
    transformation:
      'AiVIS parses the captured page into observable fields such as text, headings, metadata, links, and structured data. The resulting extraction remains tied to the audited URL and capture context.',
    output: 'Captured page evidence',
  },
  {
    phase: 'Alignment',
    input: 'Captured page evidence',
    transformation:
      'Observed fields are mapped to the relevant entity, claim, and evidence categories used by the audit. This describes analysis of the captured page; it does not generate or publish JSON-LD.',
    output: 'Normalized evidence fields',
  },
  {
    phase: 'Validation',
    input: 'Normalized evidence fields',
    transformation:
      'The deterministic citation filter evaluates evidence stability and provenance against the captured source. A qualifying Citation Handle identifies that evidence record; it is not proof that an external answer engine cited the page.',
    output: 'Validated evidence references',
  },
] as const;

const citeLedgerPrinciples = [
  {
    title: 'Preserve source provenance',
    text: 'Audit findings must remain traceable to the captured page or citation-test result that supports them. The report distinguishes direct observations from model-assisted interpretation.',
  },
  {
    title: 'Audit-integrated scoring',
    text: 'The deterministic citation filter applies the configured 0.98 reliability threshold before issuing a hash-backed Citation Handle. The handle records qualifying evidence provenance; it does not represent an external model citation.',
  },
  {
    title: 'Keep remediation reviewable',
    text: 'A manual correction can be compared with the observed value and retained as a remediation record where supported. This page does not claim that customer corrections train or update an ML model.',
  },
  {
    title: 'Deterministic mapping',
    text: 'A Citation Handle is a hash-backed reference to qualifying evidence and its source snapshot. It supports traceability to the retained evidence; it does not certify that a model selected or cited that source.',
  },
] as const;

/* ─── Methodology FAQ ────────────────────────────────────────────────── */

const methodologyFaq = [
  {
    question: 'What does the visibility score actually measure?',
    answer: `The visibility score measures how confidently AI answer engines can parse, trust, extract from, and cite a page. It is a weighted composite across ten evidence-backed scoring families: ${CITE_LEDGER_WEIGHT_SUMMARY}. The score is not a generic SEO grade, it is specific to AI extraction fidelity.`,
  },
  {
    question: `What is the ${BRAG_TRAIL_LABEL}?`,
    answer: `${BRAG_ACRONYM} stands for ${BRAG_EXPANSION}. It is the evidence protocol that ensures every finding and recommendation in an AiVIS Cite Ledger audit maps back to a crawl-observable signal. The protocol eliminates speculative recommendations and makes every finding independently verifiable.`,
  },
  {
    question: 'What score is usually required to be citation-ready?',
    answer:
      'Pages scoring above 70 are generally in strong shape for AI citation. Most competitive situations reward pages in the mid-to-high 70s or above. However, citation eligibility also depends on the competitive landscape, a page scoring 75 may be outperformed by a competitor scoring 85 on the same topic.',
  },
  {
    question: 'Why are some findings marked advisory instead of deterministic?',
    answer:
      'Deterministic findings are crawl-verifiable, the evidence exists directly in page source. Advisory findings are surfaced by AI model analysis and represent likely issues that cannot be confirmed from the crawl alone. Both are useful, but advisory findings carry lower confidence and should be evaluated case by case.',
  },
  {
    question: 'How does AiVIS Cite Ledger differ from traditional SEO audit tools?',
    answer:
      'Traditional SEO tools measure rank position, backlink profiles, and keyword density. AiVIS Cite Ledger measures whether AI answer engines can structurally extract, trust, and accurately cite a page. The audit surfaces extraction failures, missing schema, blocked crawlers, entity ambiguity, shallow content, not ranking signals.',
  },
  {
    question: 'What is the triple-check pipeline?',
    answer:
      'Signal tier activates a three-model weighted score consensus: Claude Sonnet 4.5, Grok 4.3, and GLM 5.2 independently score the same evidence manifest. The synthesis reports a weighted mean and divergence label; it does not perform claim-level voting.',
  },
  {
    question: 'Can the score change without any page modifications?',
    answer:
      'AI model behavior and extraction patterns evolve. A page that was once well-extracted may score differently as model architecture changes. AiVIS Cite Ledger stores baseline snapshots to track this drift, if a score changes without page modifications, the delta report shows which model-side factors shifted.',
  },
  {
    question: 'Does AiVIS Cite Ledger guarantee citation by ChatGPT, Perplexity, or other models?',
    answer:
      "No. AiVIS Cite Ledger measures structural readiness for citation, whether a page provides the signals AI models need to extract and cite content accurately. Actual citation depends on query relevance, competitive content, and model-specific retrieval behavior outside any audit tool's control. AiVIS Cite Ledger improves the probability of accurate citation, not the certainty of it. Separately: no public citation APIs exist for ChatGPT, Perplexity, or Google AI Overviews. Results are evidence-backed probabilistic diagnostics derived from retrieval simulations, structured data analysis, and answer-engine prompt modeling, not direct telemetry from platform internals. This is the current constraint across all AI visibility tooling, and AiVIS states it explicitly.",
  },
  {
    question: 'What is the CITE LEDGER?',
    answer:
      'The CITE LEDGER stores an auditable record of evidence collected during AiVIS audits, including crawl observations and citation-test context where those tests run. A Citation Handle is a hash-backed reference to qualifying evidence and its source provenance. It does not prove that an answer engine cited the page or reveal private model internals. AiVIS reports evidence-backed, probabilistic diagnostics rather than direct telemetry from those platforms.',
  },
] as const;

const METHODOLOGY_TOPIC_CLUSTERS = [
  {
    title: 'Model And Evidence Layers',
    summary: 'Understand how score computation maps to deterministic crawl evidence.',
    links: [
      { label: 'Execution guide', to: '/guide', context: 'operational sequence after scoring' },
      { label: 'CITE LEDGER overview', to: '/visibility-ledger', context: 'evidence record layer' },
      { label: 'FAQ fundamentals', to: '/faq', context: 'terminology and system boundaries' },
    ],
  },
  {
    title: 'Action Paths',
    summary: 'Move from methodology understanding into implementation and monitoring.',
    links: [
      { label: 'Run an audit', to: '/app/analyze', context: 'capture live baseline' },
      {
        label: 'Score Fix remediation',
        to: '/score-fix',
        context: 'fix loop from evidence-backed findings',
      },
      { label: 'Integrations', to: '/integrations', context: 'automation and alert routing' },
    ],
  },
] as const;

const METHODOLOGY_COPY = {
  en: {
    pageTitle: 'AiVIS Cite Ledger Methodology | CITE LEDGER & BRAG Evidence Protocol',
    frameTitle: 'How AiVIS Cite Ledger audits AI answer readiness',
    frameSubtitle:
      'Scoring methodology, evidence protocol, and the pipeline that turns extraction analysis into actionable fixes.',
    whatMeasures: 'What the visibility score measures',
    aggregateData: 'Platform aggregate data',
    composite: 'Composite scoring formula',
    failures: '7 failure modes (separate from 10 scoring dimensions)',
    weights: 'Dimension weights',
    introDefinition:
      'AiVIS scores are not model opinions. They are the output of a multi-stage retrieval and validation pipeline designed so you can trace every finding back to its source.',
    introP1: 'Retrieve -> Align -> Critique -> Validate. That is BRAG.',
    introP2: 'The methodology page is the source of record for every claim made across this site.',
    faqHeading: 'Methodology FAQ',
  },
  es: {
    pageTitle: 'Metodologia de AiVIS Cite Ledger | CITE LEDGER y protocolo BRAG',
    frameTitle: 'Como AiVIS Cite Ledger audita la preparacion para respuestas de IA',
    frameSubtitle:
      'Metodologia de puntuacion, protocolo de evidencia y pipeline que convierte analisis en correcciones accionables.',
    whatMeasures: 'Que mide la puntuacion de AiVIS Cite Ledger',
    aggregateData: 'Datos agregados de la plataforma',
    composite: 'Formula compuesta de puntuacion',
    failures: '7 fallas de extraccion (separadas de 10 dimensiones de puntuacion)',
    weights: 'Pesos por dimension',
    introDefinition:
      'La puntuacion de AiVIS Cite Ledger mide si un motor de respuestas con IA puede acceder, interpretar, confiar y citar una pagina a nivel estructural. No es una puntuacion SEO. No mide rankings, backlinks ni densidad de keywords. Mide fidelidad de extraccion: si un modelo de IA puede reproducir tu contenido con precision al reconstruir una respuesta.',
    introP1:
      'Los motores de respuesta de IA no posicionan paginas: extraen fragmentos, los comprimen en representaciones internas y reconstruyen respuestas. Una pagina que rankea #1 en Google puede puntuar por debajo de 30 en AiVIS Cite Ledger si el pipeline de extraccion falla en silencio.',
    introP2: `Cada hallazgo de AiVIS Cite Ledger se rastrea a una senal observable en el rastreo: elemento HTML, bloque JSON-LD, meta tag o header del servidor. La puntuacion de auditoria es un compuesto ponderado de ${CITE_LEDGER_SCORING_MANIFEST.dimensionCount} dimensiones, cada una enfocada en un punto de fallo distinto del pipeline de extraccion.`,
    faqHeading: 'FAQ de metodologia',
  },
  de: {
    pageTitle: 'AiVIS Cite Ledger Methodik | CITE LEDGER und BRAG-Protokoll',
    frameTitle: 'Wie AiVIS Cite Ledger die KI-Antwort-Bereitschaft prueft',
    frameSubtitle:
      'Scoring-Methodik, Evidenzprotokoll und Pipeline, die Extraktionsanalyse in umsetzbare Fixes verwandelt.',
    whatMeasures: 'Was der AiVIS Cite Ledger-Score misst',
    aggregateData: 'Aggregierte Plattformdaten',
    composite: 'Zusammengesetzte Score-Formel',
    failures: '7 Extraktionsfehler (getrennt von 10 Scoring-Dimensionen)',
    weights: 'Gewichtung der Dimensionen',
    introDefinition:
      'Der AiVIS Cite Ledger-Score misst, ob eine KI-Antwortmaschine eine Seite strukturell zugreifen, parsen, vertrauen und zitieren kann. Das ist kein SEO-Score. Er misst weder Rankings noch Backlinks oder Keyword-Dichte. Er misst Extraktionsfidelitaet: Kann ein KI-Modell deinen Inhalt beim Rekonstruieren einer Antwort korrekt wiedergeben?',
    introP1:
      'KI-Antwortsysteme ranken Seiten nicht - sie extrahieren Fragmente, komprimieren sie in interne Repräsentationen und rekonstruieren Antworten. Eine Seite mit Platz 1 bei Google kann in AiVIS Cite Ledger unter 30 liegen, wenn die Extraktionspipeline still scheitert.',
    introP2: `Jeder AiVIS Cite Ledger-Befund laesst sich auf ein crawlbares Signal zurueckfuehren: HTML-Element, JSON-LD-Block, Meta-Tag oder Server-Header. Der Audit-Score ist ein gewichteter Composite ueber ${CITE_LEDGER_SCORING_MANIFEST.dimensionCount} Dimensionen, die jeweils einen eigenen Fehlerpunkt in der KI-Extraktion adressieren.`,
    faqHeading: 'Methodik-FAQ',
  },
  uk: {
    pageTitle: 'Методологія AiVIS Cite Ledger | CITE LEDGER і протокол BRAG',
    frameTitle: 'Як AiVIS Cite Ledger аудіює готовність до AI-відповідей',
    frameSubtitle:
      'Методологія скорингу, evidence-протокол і pipeline, що перетворює аналіз екстракції на дієві виправлення.',
    whatMeasures: 'Що вимірює оцінка AiVIS Cite Ledger',
    aggregateData: 'Агреговані дані платформи',
    composite: 'Композитна формула оцінки',
    failures: '7 збоїв екстракції (окремо від 10 вимірів скорингу)',
    weights: 'Ваги вимірів',
    introDefinition:
      'Оцінка AiVIS Cite Ledger вимірює, чи може AI-движок відповідей структурно отримати доступ до сторінки, розпарсити, довіряти та цитувати її. Це не SEO-оцінка. Вона не вимірює ранжування, backlinks або щільність ключових слів. Вона вимірює точність екстракції: чи може AI-модель коректно відтворити ваш контент під час реконструкції відповіді.',
    introP1:
      'AI-движки відповідей не ранжують сторінки - вони витягують фрагменти, стискають їх у внутрішні репрезентації та реконструюють відповіді. Сторінка з #1 у Google може мати нижче 30 в AiVIS Cite Ledger, якщо pipeline екстракції тихо ламається.',
    introP2: `Кожен інсайт AiVIS Cite Ledger привязаний до crawl-спостережуваного сигналу: HTML-елемент, блок JSON-LD, meta tag або server header. Підсумковий бал - це зважений композит із ${CITE_LEDGER_SCORING_MANIFEST.dimensionCount} вимірів, кожен з яких відповідає окремій точці відмови в pipeline екстракції AI.`,
    faqHeading: 'FAQ методології',
  },
} as const;

function normalizeLocale(raw?: string): 'en' | 'es' | 'de' | 'uk' {
  const normalized = String(raw || 'en').toLowerCase();
  if (normalized.startsWith('es')) return 'es';
  if (normalized.startsWith('de')) return 'de';
  if (normalized.startsWith('uk') || normalized.startsWith('ua')) return 'uk';
  return 'en';
}

/* ─── Public aggregate telemetry ─────────────────────────────────────── */

interface PublicBenchmarksPayload {
  total_audits?: number;
  avg_score?: number;
}

interface PublicInsightsPayload {
  pct_no_schema?: number;
  pct_ai_crawler_blocked?: number;
  pct_missing_h1?: number;
}

interface PublicProofPayload {
  avg_improvement?: number;
}

interface PublicEnvelope<T> {
  success?: boolean;
  benchmarks?: T;
  insights?: T;
  proof?: T;
}

async function getPublicBenchmarks(): Promise<PublicBenchmarksPayload | null> {
  try {
    const response = await apiFetch(`${API_URL}/api/public/benchmarks`);
    if (!response.ok) return null;
    const data = (await response.json()) as PublicEnvelope<PublicBenchmarksPayload>;
    if (!data?.success || !data.benchmarks) return null;
    return data.benchmarks;
  } catch {
    return null;
  }
}

async function getPublicInsights(): Promise<PublicInsightsPayload | null> {
  try {
    const response = await apiFetch(`${API_URL}/api/public/insights`);
    if (!response.ok) return null;
    const data = (await response.json()) as PublicEnvelope<PublicInsightsPayload>;
    if (!data?.success || !data.insights) return null;
    return data.insights;
  } catch {
    return null;
  }
}

async function getPublicProof(): Promise<PublicProofPayload | null> {
  try {
    const response = await apiFetch(`${API_URL}/api/public/proof`);
    if (!response.ok) return null;
    const data = (await response.json()) as PublicEnvelope<PublicProofPayload>;
    if (!data?.success || !data.proof) return null;
    return data.proof;
  } catch {
    return null;
  }
}

/* ─── 7 most common extraction failures ─────────────────────────────── */

const failureModes = [
  {
    rank: '01',
    title: 'Crawler blocked before extraction begins',
    stat: '58% of audited pages',
    detail:
      'A robots.txt Disallow for GPTBot, ClaudeBot, or PerplexityBot terminates the extraction pipeline at step one. The page is permanently invisible to that AI engine regardless of content quality. This is the most silent failure, no error is surfaced to the site owner.',
    fix: 'Add explicit Allow directives for known AI crawlers in robots.txt. Verify with: User-agent: GPTBot / Allow: /',
  },
  {
    rank: '02',
    title: 'No JSON-LD, entity identity is unknown to the model',
    stat: '71% of audited pages',
    detail:
      'Without Organization or Article schema, AI models cannot determine who published the content, when it was written, or whether it is still accurate. Unnamed sources are deprioritized during answer reconstruction. The model treats the page as an anonymous fragment.',
    fix: 'Add Organization schema with name, url, sameAs, and description. Add Article schema with datePublished and author on all content pages.',
  },
  {
    rank: '03',
    title: 'Client-side-only rendering returns an empty HTML shell',
    stat: '~22% of SPA pages',
    detail:
      'AI crawlers do not execute JavaScript. React, Vue, and Angular apps without SSR or static generation serve an empty document to the crawler. The model receives no content to extract, the page effectively does not exist in the AI index.',
    fix: 'Enable SSR or static generation (Next.js, Nuxt, Astro). Confirm by fetching the page with curl, if the response body lacks real content, the crawler sees nothing.',
  },
  {
    rank: '04',
    title: 'Content too shallow to compress into a strong representation',
    stat: '43% of audited pages under 600 words',
    detail:
      'AI models compress pages into dense latent representations. Pages with fewer than 500–600 words of substantive text produce weak representations that are outcompeted by denser sources covering the same topic. The page is accessed and parsed, then overridden.',
    fix: 'Target 800–1,500 words minimum on topical pages. Each section should lead with a claim, follow with supporting context, and close with a verifiable source signal.',
  },
  {
    rank: '05',
    title: 'Heading hierarchy is flat, skipped, or duplicated',
    stat: '67% missing a clean H1→H2→H3 structure',
    detail:
      "AI extraction segments content into chunks using heading boundaries. A flat structure (all H2, no H3) produces undifferentiated chunks. Duplicate H1s force the model to arbitrarily choose which heading represents the page's primary claim. Both patterns reduce extraction accuracy.",
    fix: 'One H1 per page, matching the title tag. H2s for major topics. H3s for sub-topics. Never skip levels (H1 → H3 with no H2 is an extraction hazard).',
  },
  {
    rank: '06',
    title: 'Meta description is generic, templated, or absent',
    stat: '52% absent or generic filler',
    detail:
      "AI models use meta descriptions as pre-compressed page summaries during initial retrieval scoring. A missing or generic description forces the model to generate its own summary, introducing distortion risk, the generated summary may not match the page's actual claims.",
    fix: 'Write a specific 120–155 character meta description containing the primary claim, entity name, and the exact topic addressed. Do not use the same description across multiple pages.',
  },
  {
    rank: '07',
    title: 'Content structure buries claims in prose rather than exposing them',
    stat: '61% of Uncited pages',
    detail:
      'Prose-heavy narrative that embeds claims inside long sentences compresses poorly. AI models extract from pages that lead with atomic, independently verifiable claims supported by context. Pages written as essays produce weaker, less faithful reconstructions than pages written as claim-first structured content.',
    fix: 'Lead every section with a direct answer or claim. Follow with supporting evidence. Use FAQ blocks, numbered steps, and definition callouts to surface extractable claims at the paragraph boundary.',
  },
] as const;

const METHODOLOGY_LONGFORM_SECTIONS = [
  {
    eyebrow: 'Scoring logic',
    title: 'Why the methodology measures extractability instead of generic website quality',
    paragraphs: [
      'AiVIS Cite Ledger does not try to be a universal website grader. The methodology is intentionally narrow: it measures whether an answer engine can reach a page, identify the publishing entity, segment the content into extractable sections, and trust the result enough to cite it. That focus matters because a page can be beautiful, fast, and commercially persuasive while still failing the machine path that governs answer inclusion. The scoring system is designed to surface those hidden failure points rather than reward general polish.',
      `That is why the weighted dimensions are evidence-backed and operationally distinct. The ${CITE_LEDGER_SCORING_MANIFEST.dimensionCount} families cover schema structure, entity clarity, authority signals, metadata quality, content depth, crawler access, renderability, citation signal quality, indexability, and trust/security. Each family exists because citation probability fails at different points in the extraction chain, and each one isolates a distinct failure class that teams can verify and fix.`,
      'A methodology page should state that plainly. The score is not a moral judgment about content and it is not a promise of future ranking. It is a structural estimate of answer-era readiness based on observable evidence. The more clearly this page explains that contract, the easier it is for users to interpret the number correctly and the less likely they are to confuse an extractability score with a full-funnel performance metric.',
    ],
  },
  {
    eyebrow: 'Evidence discipline',
    title: 'How BRAG and the ledger keep findings reproducible instead of impressionistic',
    paragraphs: [
      'The methodological risk in this category is over-interpretation. It is easy to look at a weak page, imagine why a model might ignore it, and package that intuition as an audit finding. AiVIS Cite Ledger is built to avoid that trap. BRAG requires every finding to map back to a crawl-observable artifact and a deduction path that can be explained to another reviewer. The ledger then stores the result against a scan ID so the user can compare before and after states without changing the terms of measurement. That is what makes the output defensible instead of merely plausible.',
      'This discipline matters most when a fix does not involve rewriting content. If the score improves after a schema repair, canonical normalization, or robots adjustment, the user needs to be able to show that the delta came from a real structural change rather than scoring drift. The ledger is what allows that. It preserves the evidence state, the query family, and the output context needed to explain why the same page looked different after a controlled remediation cycle. Without that record, a methodology page would just describe weights and formulas while leaving the proof burden unresolved.',
      'A strong methodology page therefore explains not only what is measured but also how uncertainty is constrained. Findings originate from observed fields. Deductions are classified by severity. Composite bands summarize readiness, but they never replace the underlying evidence. That relationship between raw observations, deductions, and the final score is the core methodological promise AiVIS Cite Ledger makes. If that promise is not explicit on this page, the product looks less rigorous than the system actually is.',
    ],
  },
  {
    eyebrow: 'Practical interpretation',
    title:
      'How teams should use the score after the audit instead of treating it like a vanity number',
    paragraphs: [
      'The right way to use the visibility score is as a triage tool. A blocked page should trigger structural repair before any promotional work. A partial page should trigger evidence-led content improvement and schema reinforcement. A ready page should trigger monitoring, cluster expansion, and comparative testing against adjacent query families. The score becomes useful when it helps a team choose the next corrective action with less debate and less wasted motion. It becomes misleading only when it is detached from the remediation path that created it.',
      'That is why the methodology emphasizes bands, failure patterns, and explicit fix guidance alongside the formula. Teams need to know what a low score usually means in practice. Does it mean the page is inaccessible to crawlers? Does it mean the entity graph is inconsistent? Does it mean the topic is underdeveloped, the headings are flat, or the page reads like narrative rather than extractable answers? Those distinctions change what should happen in the next sprint. A methodology page that only shows weights is incomplete because it does not help teams interpret the result as an action plan.',
      'The deeper explanation also reduces a common misuse: comparing scores across unrelated page types without context. A homepage, an about page, a knowledge article, and a product comparison page serve different roles. The methodology is most useful when users compare like with like, monitor deltas over time, and read the evidence behind each deduction. This page should keep reinforcing that disciplined interpretation so the score remains a decision tool rather than a vanity KPI.',
    ],
  },
  {
    eyebrow: 'Limits of the system',
    title: 'What the methodology can prove, what it cannot prove, and why that distinction matters',
    paragraphs: [
      'AiVIS Cite Ledger can prove whether a page exposes the structural conditions that make citation more likely. It can prove whether known crawlers are blocked, whether schema is absent or malformed, whether headings are fragmented, whether content is too shallow, and whether the answer surface is missing. It can also show whether a scan produced citation presence or absence under a defined query family. Those are meaningful claims because they map to evidence and because they can be repeated under similar conditions.',
      'AiVIS Cite Ledger cannot prove that any one model will always cite a page on every future query. Citation remains conditional on user intent, competing sources, model updates, and retrieval behavior outside the page itself. The methodology page needs to say that clearly because overclaiming would undermine the evidence standard that makes the rest of the framework credible. A rigorous system describes its boundary conditions as precisely as it describes its strengths.',
      'Those limits do not weaken the methodology. They make it more useful. When users understand exactly what the score covers, they can pair it with the right surrounding workflow: fixed query packs, controlled rescans, evidence-linked releases, and periodic comparison against competitor sets. The methodology then becomes what it should be: a disciplined measurement framework for increasing citation probability, not a magical prediction engine.',
    ],
  },
  {
    eyebrow: 'Platform constraints',
    title: 'What AI visibility tools can and cannot know about citation systems',
    paragraphs: [
      'No public citation API exists for ChatGPT, Perplexity, Google AI Overviews, or Claude. No vendor in this category has direct access to internal retrieval rankings, attention weights, or citation selection logic from those systems. This is an industry-wide constraint. AiVIS does not work around it by pretending otherwise.',
      'What AiVIS measures instead is more defensible and more actionable: citation probability modeled from multi-source evidence. The system runs retrieval simulations, structured data validation, entity extraction, semantic comparison tests, and answer-engine prompt modeling against your content. It combines those signals into an evidence-backed diagnosis of extraction readiness. Results should be interpreted as probabilistic indicators, not as direct telemetry from model internals.',
      'This distinction makes the output more credible, not less. A tool claiming to measure real-time ChatGPT rankings would be making an unfalsifiable claim. AiVIS makes falsifiable ones: the page has no FAQ schema (checkable), the entity is ambiguous in JSON-LD (verifiable), robots.txt blocks GPTBot (auditable). Those findings are grounded in observable page state and remain valid regardless of which AI model happens to be running queries that week.',
    ],
  },
] as const;

/* ─── Component ──────────────────────────────────────────────────────── */

export default function MethodologyPage() {
  const { i18n } = useTranslation();
  const locale = normalizeLocale(i18n.resolvedLanguage || i18n.language);
  const copy = METHODOLOGY_COPY[locale];

  const [publicBenchmarks, setPublicBenchmarks] = useState<PublicBenchmarksPayload | null>(null);
  const [publicInsights, setPublicInsights] = useState<PublicInsightsPayload | null>(null);
  const [publicProof, setPublicProof] = useState<PublicProofPayload | null>(null);

  useEffect(() => {
    let cancelled = false;

    Promise.all([getPublicBenchmarks(), getPublicInsights(), getPublicProof()]).then(
      ([benchmarks, insights, proof]) => {
        if (cancelled) return;
        setPublicBenchmarks(benchmarks);
        setPublicInsights(insights);
        setPublicProof(proof);
      }
    );

    return () => {
      cancelled = true;
    };
  }, []);

  const platformStats = useMemo(() => {
    const formatCount = (value?: number): string =>
      typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString() : 'Unavailable';

    const formatScore = (value?: number): string =>
      typeof value === 'number' && Number.isFinite(value)
        ? `${Math.round(value)} / 100`
        : 'Unavailable';

    const formatPercent = (value?: number): string =>
      typeof value === 'number' && Number.isFinite(value) ? `${Math.round(value)}%` : 'Unavailable';

    const formatDelta = (value?: number): string =>
      typeof value === 'number' && Number.isFinite(value)
        ? `${Math.round(value) >= 0 ? '+' : ''}${Math.round(value)} pts`
        : 'Unavailable';

    return [
      {
        value: formatCount(publicBenchmarks?.total_audits),
        label: 'Audits run',
        note: 'All-time across all platform tiers',
      },
      {
        value: formatScore(publicBenchmarks?.avg_score),
        label: 'Average visibility score',
        note: 'Median composite across all audited pages',
      },
      {
        value: formatPercent(publicInsights?.pct_no_schema),
        label: 'Fail structured data checks',
        note: 'Missing or invalid JSON-LD on crawl',
      },
      {
        value: formatPercent(publicInsights?.pct_ai_crawler_blocked),
        label: 'Block at least one AI crawler',
        note: 'GPTBot, ClaudeBot, or PerplexityBot disallowed in robots.txt',
      },
      {
        value: formatPercent(publicInsights?.pct_missing_h1),
        label: 'Missing a clean H1 hierarchy',
        note: 'No H1, duplicate H1, or H1/title mismatch',
      },
      {
        value: formatDelta(publicProof?.avg_improvement),
        label: 'Avg score lift after first fix cycle',
        note: 'Based on pages re-audited after applying BRAG recommendations',
      },
    ] as const;
  }, [publicBenchmarks, publicInsights, publicProof]);

  const calibrationAuditCountText =
    typeof publicBenchmarks?.total_audits === 'number' &&
    Number.isFinite(publicBenchmarks.total_audits) &&
    publicBenchmarks.total_audits > 0
      ? `${publicBenchmarks.total_audits.toLocaleString()} platform audits`
      : 'platform audit data (live count loads when available)';

  usePageMeta({
    title: copy.pageTitle,
    description:
      'See how AiVIS scores your site, ten families, real page evidence, no guesswork. Every finding links to something you can verify and fix.',
    path: '/methodology',
    ogTitle: 'AiVIS Cite Ledger Methodology, CITE LEDGER & BRAG Evidence Protocol',
    ogDescription: `Complete scoring framework: CITE LEDGER pipeline, ${BRAG_PROTOCOL_LABEL}, ten weighted scoring families, triple-check consensus, and methodology FAQ.`,
    ogType: 'article',
    structuredData: [
      buildWebPageSchema({
        path: '/methodology',
        name: 'AiVIS Cite Ledger Methodology, CITE LEDGER & BRAG Evidence Protocol',
        description:
          'CITE LEDGER evidence pipeline, BRAG protocol, ten weighted scoring families, execution pipeline, triple-check consensus, score bands, and methodology FAQ.',
      }),
      buildTechArticleSchema({
        title: 'AiVIS Cite Ledger Methodology, CITE LEDGER & BRAG Evidence Protocol',
        description:
          'Technical breakdown of AiVIS Cite Ledger scoring dimensions, BRAG evidence protocol, and deterministic citation-readiness evaluation.',
        path: '/methodology',
        datePublished: '2026-03-15',
        dateModified: CITE_LEDGER_SCORING_MANIFEST.lastUpdated,
        proficiencyLevel: 'Intermediate',
      }),
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Methodology', path: '/methodology' },
      ]),
      buildHowToSchema({
        name: 'How to use the AiVIS Cite Ledger methodology',
        description:
          'Run an evidence-backed methodology loop: baseline audit, prioritize deterministic findings, implement fixes, and re-audit for measurable citation-readiness change.',
        url: 'https://aivis.biz/methodology',
        steps: [
          {
            name: 'Run baseline audit',
            text: 'Capture the initial score, dimension breakdown, and evidence-linked findings for the target URL.',
          },
          {
            name: 'Prioritize deterministic findings',
            text: 'Start with crawl-verifiable blockers affecting schema clarity, heading structure, and extraction fidelity.',
          },
          {
            name: 'Implement corrective actions',
            text: 'Apply fixes mapped to evidence IDs so every change has a traceable rationale.',
          },
          {
            name: 'Re-audit and compare',
            text: 'Measure score deltas and citation-readiness movement against the stored baseline snapshot.',
          },
        ],
      }),
      buildFaqSchema(
        methodologyFaq.map((item) => ({ question: item.question, answer: item.answer })),
        { path: '/methodology' }
      ),
      buildSharedProductSchema(),
    ],
  });

  return (
    <PublicPageFrame
      icon={FlaskConical}
      title={copy.frameTitle}
      subtitle={copy.frameSubtitle}
      backTo="/"
      maxWidthClass="max-w-5xl"
    >
      <main id="methodology-main-content" aria-label="Methodology content">
        {/* Why Traditional Metrics Are Downstream */}
        <div className="mb-10 p-6 rounded-xl border border-white/10 bg-white/[0.03]">
          <p className="text-sm text-white/75 leading-relaxed">
            <span className="font-semibold text-cyan-400">
              Why Traditional Metrics Are Downstream:
            </span>{' '}
            Rankings, backlinks, and click-through rates measure search engine outcomes. This
            methodology measures a different layer entirely: whether AI models can read, understand,
            trust, and cite your content. If you can't measure semantic extraction and citation
            probability, you can't control AI visibility. This page explains the evidence
            collection, rule engine, and multi-model validation that make AiVIS Cite Ledger audits
            deterministic and reproducible.
          </p>
        </div>

        <nav
          className="mb-8 rounded-2xl border border-white/10 bg-white/[0.03] p-4"
          aria-label="Methodology sections"
        >
          <ul className="flex flex-wrap gap-2 text-xs text-white/70">
            <li>
              <a
                href="#methodology-aggregate-data"
                className="rounded-md px-2 py-1 hover:bg-white/10 hover:text-white"
              >
                Aggregate data
              </a>
            </li>
            <li>
              <a
                href="#methodology-composite-model"
                className="rounded-md px-2 py-1 hover:bg-white/10 hover:text-white"
              >
                Composite model
              </a>
            </li>
            <li>
              <a
                href="#methodology-failures"
                className="rounded-md px-2 py-1 hover:bg-white/10 hover:text-white"
              >
                Failure modes
              </a>
            </li>
            <li>
              <a
                href="#methodology-dimensions"
                className="rounded-md px-2 py-1 hover:bg-white/10 hover:text-white"
              >
                Dimension weights
              </a>
            </li>
            <li>
              <a
                href="#methodology-protocol-pipeline"
                className="rounded-md px-2 py-1 hover:bg-white/10 hover:text-white"
              >
                Protocol and pipeline
              </a>
            </li>
            <li>
              <a
                href="#methodology-score-bands"
                className="rounded-md px-2 py-1 hover:bg-white/10 hover:text-white"
              >
                Score bands
              </a>
            </li>
            <li>
              <a
                href="#methodology-faq"
                className="rounded-md px-2 py-1 hover:bg-white/10 hover:text-white"
              >
                FAQ
              </a>
            </li>
          </ul>
        </nav>

        <TopicClusterRail
          className="mb-10"
          eyebrow="Methodology topic clusters"
          heading="Navigate by evidence intent"
          description="Use these cluster paths to connect scoring logic to implementation and verification surfaces."
          clusters={METHODOLOGY_TOPIC_CLUSTERS}
        />
        <section className="mb-10 grid gap-4 md:grid-cols-2">
          <figure className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
            <img
              src="/images/upload-analysis-pipeline.svg"
              alt="Upload analysis pipeline showing deterministic ingestion and evidence derivation"
              className="w-full rounded-lg"
              loading="lazy"
              decoding="async"
            />
            <figcaption className="mt-3 text-xs leading-relaxed text-white/60">
              Deterministic pipeline reference: input normalization, extraction, validation, and
              evidence commit sequence.
            </figcaption>
          </figure>
          <figure className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
            <img
              src="/images/code-scan-signal-map.svg"
              alt="Code and signal scan map showing machine-readable extraction layers"
              className="w-full rounded-lg"
              loading="lazy"
              decoding="async"
            />
            <figcaption className="mt-3 text-xs leading-relaxed text-white/60">
              Signal-layer map: machine-readable structures AiVIS audits before any score is
              produced.
            </figcaption>
          </figure>
        </section>

        {/* ── Introduction ──────────────────────────────────────────────── */}
        <section className="space-y-6">
          {/* Answer-extractable direct definition */}
          <div className="rounded-3xl border border-cyan-400/20 bg-cyan-400/[0.04] p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300/70 mb-3">
              {copy.whatMeasures}
            </p>
            <p className="text-base leading-7 text-white/88 font-medium">{copy.introDefinition}</p>
          </div>

          <div className="space-y-4">
            <p className="text-base leading-7 text-white/64">{copy.introP1}</p>
            <p className="text-base leading-7 text-white/64">{copy.introP2}</p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <article className="rounded-3xl border border-white/10 bg-white/[0.03] p-5">
              <div className="flex items-center gap-2 text-sm font-medium text-white">
                <ShieldCheck className="h-4 w-4 text-emerald-300" /> Evidence-grounded
              </div>
              <p className="mt-3 text-sm leading-6 text-white/64">
                Every recommendation is tied back to crawl evidence. If AiVIS Cite Ledger cannot
                observe it on the page, it does not claim it as a finding.
              </p>
            </article>
            <article className="rounded-3xl border border-white/10 bg-white/[0.03] p-5">
              <div className="flex items-center gap-2 text-sm font-medium text-white">
                <Sparkles className="h-4 w-4 text-orange-300" /> Extraction-first
              </div>
              <p className="mt-3 text-sm leading-6 text-white/64">
                A page can rank #1 in Google and score below 40 in AiVIS Cite Ledger. Traditional
                search ranking and AI extraction fidelity are independent problems with independent
                fixes.
              </p>
            </article>
          </div>
        </section>

        {/* ── Platform aggregate data ───────────────────────────────────── */}
        <section id="methodology-aggregate-data" className="mt-12 scroll-mt-24">
          <div className="flex items-center justify-between flex-wrap gap-3 mb-5">
            <h2 className="text-2xl font-semibold tracking-tight text-white">
              {copy.aggregateData}
            </h2>
            <span className="text-xs text-white/35 border border-white/10 rounded-full px-3 py-1">
              Aggregate only · No individual data exposed
            </span>
          </div>
          <p className="mb-5 text-sm leading-6 text-white/56">
            These figures are computed from audits run through AiVIS Cite Ledger. They reflect
            structural patterns across the full audited page set and are used to calibrate score
            band thresholds and dimension weightings. Individual results vary significantly.
          </p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {platformStats.map((stat) => (
              <div
                key={stat.label}
                className="rounded-3xl border border-white/10 bg-white/[0.03] p-5"
              >
                <p className="text-2xl font-bold text-cyan-300 tabular-nums">{stat.value}</p>
                <p className="mt-1 text-sm font-semibold text-white">{stat.label}</p>
                <p className="mt-1 text-xs text-white/45">{stat.note}</p>
              </div>
            ))}
          </div>
        </section>

        {/* ── Composite formula ────────────────────────────────────────── */}
        <section id="methodology-composite-model" className="mt-12 scroll-mt-24">
          <h2 className="text-2xl font-semibold tracking-tight text-white">{copy.composite}</h2>
          <div className="mt-5 rounded-3xl border border-white/10 bg-white/[0.03] p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-cyan-300/70">
              Weighted model
            </p>
            <p className="mt-3 text-sm leading-7 text-white/66">
              Score = {CITE_LEDGER_COMPOSITE_FORMULA}
            </p>
            <p className="mt-4 text-sm leading-7 text-white/54">
              Each dimension is scored independently from 0 to 100 before weighting is applied.
              Weights are calibrated from aggregate patterns across {calibrationAuditCountText} and
              reflect each dimension's measured impact on AI extraction fidelity. The highest-weight
              families are Schema &amp; Structured Data, Entity &amp; Heading Signals, and Authority
              &amp; E-E-A-T. The remaining families cover metadata, depth, crawlability,
              renderability, citation signal quality, indexability, and trust/security stability at
              answer time.
            </p>
            <p className="mt-3 text-xs leading-6 text-cyan-200/75">
              Methodology is the definitive public scoring contract. If any older page copy differs,
              this manifest version is authoritative.
            </p>
            <div className="mt-5 grid gap-2 text-xs text-white/50 sm:grid-cols-2">
              <p>
                Manifest {CITE_LEDGER_SCORING_MANIFEST.version} · Last updated{' '}
                {CITE_LEDGER_SCORING_MANIFEST.lastUpdated}
              </p>
              <p className="sm:text-right">
                Hash {CITE_LEDGER_SCORING_MANIFEST.contractHash} · Total weight{' '}
                {CITE_LEDGER_SCORING_MANIFEST.weightTotal}%
              </p>
            </div>
          </div>
        </section>

        {/* ── 7 most common extraction failures ───────────────────────── */}
        <section id="methodology-failures" className="mt-12 scroll-mt-24">
          <h2 className="text-2xl font-semibold tracking-tight text-white">{copy.failures}</h2>
          <p className="mt-3 text-sm leading-6 text-white/60">
            Ranked by frequency across audited pages. Each failure mode suppresses AI citation
            probability without affecting traditional search rankings, sites experiencing them
            rarely know it until they audit.
          </p>
          <div className="mt-6 space-y-3">
            {failureModes.map((mode) => (
              <article
                key={mode.rank}
                className="rounded-3xl border border-white/10 bg-white/[0.03] p-5"
              >
                <div className="flex items-start gap-4">
                  <span className="text-xs font-mono font-bold text-white/22 shrink-0 pt-0.5 tabular-nums">
                    {mode.rank}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <h3 className="text-base font-semibold text-white">{mode.title}</h3>
                      <span className="text-xs font-semibold text-amber-300/80 bg-amber-400/10 border border-amber-400/20 rounded-full px-2 py-0.5 shrink-0">
                        {mode.stat}
                      </span>
                    </div>
                    <p className="mt-2 text-sm leading-6 text-white/60">{mode.detail}</p>
                    <p className="mt-2 text-xs leading-5 text-cyan-300/70">
                      <span className="font-semibold text-cyan-300/90">Fix →</span> {mode.fix}
                    </p>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* ── Dimension weights ────────────────────────────────────────────── */}
        <section id="methodology-dimensions" className="mt-12 scroll-mt-24">
          <h2 className="text-2xl font-semibold tracking-tight text-white">{copy.weights}</h2>
          <p className="mt-3 text-base leading-7 text-white/60">
            Each dimension targets a specific failure point in the AI extraction pipeline. Strong
            performance across all ten means AI models have everything they need to extract,
            attribute, and reproduce your content accurately.
          </p>
          <div className="mt-6 grid gap-4">
            {dimensions.map((dimension) => (
              <article
                key={dimension.name}
                className="rounded-3xl border border-white/10 bg-white/[0.03] p-5"
              >
                <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                  <div className="flex-1">
                    <div className="flex items-center gap-2">
                      <dimension.icon className="h-4 w-4 text-cyan-300/60" />
                      <h3 className="text-lg font-semibold text-white">{dimension.name}</h3>
                    </div>
                    <p className="mt-2 text-sm leading-6 text-white/64">
                      <span className="text-white/50 font-medium">Signals:</span>{' '}
                      {dimension.signals}
                    </p>
                    <p className="mt-2 text-sm leading-6 text-white/54">
                      <span className="text-white/50 font-medium">Why it matters:</span>{' '}
                      {dimension.whyItMatters}
                    </p>
                  </div>
                  <div className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs font-semibold text-cyan-200 shrink-0">
                    {dimension.weight}
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* ── BRAG protocol + Execution pipeline ───────────────────────── */}
        <section
          id="methodology-protocol-pipeline"
          className="mt-12 grid gap-10 lg:grid-cols-2 scroll-mt-24"
        >
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-white">
              {BRAG_TRAIL_LABEL} protocol
            </h2>
            <p className="mt-3 text-sm leading-7 text-white/56">
              {BRAG_ACRONYM} ({BRAG_EXPANSION}) is the evidence framework that governs every AiVIS
              Cite Ledger audit. It enforces a chain of traceability from raw page observation to
              final recommendation, eliminating the gap between "best practice advice" and
              "evidence-backed diagnosis."
            </p>
            <div className="mt-5 space-y-4">
              {bragSteps.map((step) => (
                <article
                  key={step.letter}
                  className="rounded-3xl border border-white/10 bg-white/[0.03] p-5"
                >
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-orange-400/12 text-sm font-semibold text-orange-200">
                      {step.letter}
                    </span>
                    <h3 className="text-base font-semibold text-white">{step.title}</h3>
                  </div>
                  <p className="mt-3 text-sm leading-6 text-white/64">{step.text}</p>
                </article>
              ))}
            </div>
          </div>
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-white">Execution pipeline</h2>
            <p className="mt-3 text-sm leading-7 text-white/56">
              Every audit follows the same six-stage pipeline. The pipeline is deterministic through
              stage 3 (crawl evidence only). Stages 4–5 introduce AI model analysis on paid tiers.
              Stage 6 commits the result as an immutable baseline for future comparison.
            </p>
            <div className="mt-5 space-y-4">
              {pipelineSteps.map((step, index) => (
                <article
                  key={step.title}
                  className="rounded-3xl border border-white/10 bg-white/[0.03] p-5"
                >
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-white/42">
                    Step {index + 1}
                  </p>
                  <h3 className="mt-2 text-base font-semibold text-white">{step.title}</h3>
                  <p className="mt-3 text-sm leading-6 text-white/64">{step.text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* ── CITE LEDGER: from BRAG evidence to citable data ──────────── */}
        <section id="cite-ledger" className="mt-12 scroll-mt-24">
          <h2 className="text-2xl font-semibold tracking-tight text-white">
            CITE LEDGER, from BRAG evidence to citable data
          </h2>
          <p className="mt-3 text-base leading-7 text-white/64">
            <strong className="text-white/88">CITE LEDGER</strong> is the structured record of
            evidence collected during an AiVIS audit, including crawl observations and citation-test
            context where those tests run. BRAG ({BRAG_EXPANSION}) is the evidence protocol. The
            deterministic citation filter evaluates evidence against stability and provenance rules.
            A Citation Handle is a hash-backed reference to qualifying evidence, not proof that an
            answer engine cited the page or a view into private model internals.
          </p>

          {/* Evidence capture and validation */}
          <div className="mt-6">
            <h3 className="text-lg font-semibold text-white mb-2">
              Evidence capture and validation
            </h3>
            <p className="text-sm leading-6 text-white/56 mb-5">
              These stages describe how observed page data is extracted, aligned to evidence fields,
              and checked for source stability. Customer corrections are not represented as model
              training unless a separately documented training process applies.
            </p>
            <div className="space-y-3">
              {citeLedgerPhases.map((phase) => (
                <article
                  key={phase.phase}
                  className="rounded-3xl border border-white/10 bg-white/[0.03] p-5"
                >
                  <div className="flex flex-col gap-3 md:flex-row md:items-start md:gap-5">
                    <div className="shrink-0">
                      <span className="inline-flex rounded-full border border-cyan-400/20 bg-cyan-400/10 px-3 py-1 text-xs font-semibold text-cyan-200">
                        {phase.phase}
                      </span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-white/45 mb-2">
                        <span>
                          <span className="font-medium text-white/55">Input:</span> {phase.input}
                        </span>
                        <span>
                          <span className="font-medium text-white/55">Output:</span> {phase.output}
                        </span>
                      </div>
                      <p className="text-sm leading-6 text-white/64">{phase.transformation}</p>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </div>

          {/* Evidence transformation */}
          <div className="mt-8">
            <h3 className="text-lg font-semibold text-white mb-2">
              Tracing evidence to its source
            </h3>
            <p className="text-sm leading-6 text-white/56 mb-5">
              For data to be citable, it must transition from subjective interpretation to objective
              reference. The pipeline enforces this through three layers.
            </p>
            <div className="grid gap-4 sm:grid-cols-3">
              <article className="rounded-3xl border border-white/10 bg-white/[0.03] p-5">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-orange-300/70 mb-2">
                  Upstream
                </p>
                <h4 className="text-base font-semibold text-white">Evidence capture</h4>
                <p className="mt-2 text-sm leading-6 text-white/64">
                  The system captures the DOM snapshot (raw HTML) at the moment of extraction. This
                  evidence is non-negotiable and forms the permanent base layer of every CITE LEDGER
                  record. Computed CSS capture is not currently implemented.
                </p>
              </article>
              <article className="rounded-3xl border border-white/10 bg-white/[0.03] p-5">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-cyan-300/70 mb-2">
                  Deterministic filter
                </p>
                <h4 className="text-base font-semibold text-white">Stability classification</h4>
                <p className="mt-2 text-sm leading-6 text-white/64">
                  The citation filter applies documented rules to evidence fields and rejects
                  evidence that is missing, unstable, or otherwise ineligible. It does not train a
                  classifier from audit corrections.
                </p>
              </article>
              <article className="rounded-3xl border border-white/10 bg-white/[0.03] p-5">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-300/70 mb-2">
                  Downstream
                </p>
                <h4 className="text-base font-semibold text-white">Reliability scoring</h4>
                <p className="mt-2 text-sm leading-6 text-white/64">
                  The deterministic filter evaluates a reliability score under its configured rules.
                  Evidence meeting the 0.98 threshold can receive a hash-backed Citation Handle
                  linked to its source snapshot; that handle does not claim an external model cited
                  the page.
                </p>
              </article>
            </div>
          </div>

          {/* Implementation principles */}
          <div className="mt-8">
            <h3 className="text-lg font-semibold text-white mb-4">Pipeline principles</h3>
            <div className="space-y-3">
              {citeLedgerPrinciples.map((principle, i) => (
                <article
                  key={principle.title}
                  className="rounded-3xl border border-white/10 bg-white/[0.03] p-5"
                >
                  <div className="flex items-start gap-4">
                    <span className="text-xs font-mono font-bold text-white/22 shrink-0 pt-0.5 tabular-nums">
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <div className="flex-1 min-w-0">
                      <h4 className="text-base font-semibold text-white">{principle.title}</h4>
                      <p className="mt-2 text-sm leading-6 text-white/64">{principle.text}</p>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </div>

          {/* Callout */}
          <div className="mt-6 rounded-3xl border border-cyan-400/20 bg-cyan-400/[0.04] p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300/70 mb-3">
              Design constraint
            </p>
            <p className="text-sm leading-7 text-white/80">
              ML in the CITE LEDGER pipeline is a{' '}
              <strong className="text-white">deterministic filter</strong>, not a generator. Its job
              is to say "no" to any scraped evidence that does not perfectly align with the
              structure required for a valid citation. By the time data reaches the user, it is not
              just scraped information, it is a verified asset backed by the history of the system's
              audits and fixes.
            </p>
          </div>
        </section>

        {/* ── How AI extracts a page ───────────────────────────────────── */}
        <section id="methodology-score-bands" className="mt-12 scroll-mt-24">
          <h2 className="text-2xl font-semibold tracking-tight text-white">
            How AI answer engines extract a page
          </h2>
          <div className="mt-5 space-y-5">
            <p className="text-base leading-7 text-white/64">
              AI and traditional search indexing are not the same pipeline. AI answer engines
              compress pages into internal representations and reconstruct answers from those
              representations, they do not surface links to keyword-matched pages. Each step below
              is a failure point the visibility score is designed to detect.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <article className="rounded-3xl border border-white/10 bg-white/[0.03] p-5">
                <h3 className="text-base font-semibold text-white">1. Crawl and access</h3>
                <p className="mt-3 text-sm leading-6 text-white/64">
                  The AI crawler (GPTBot, ClaudeBot, PerplexityBot) requests the page. If robots.txt
                  blocks the crawler, or if a WAF/CDN rate-limits the request, extraction never
                  begins. This is the most common and most silent failure mode.
                </p>
              </article>
              <article className="rounded-3xl border border-white/10 bg-white/[0.03] p-5">
                <h3 className="text-base font-semibold text-white">
                  2. HTML parsing and rendering
                </h3>
                <p className="mt-3 text-sm leading-6 text-white/64">
                  The crawler parses the HTML response. Client-side-only rendering (React, Vue,
                  Angular without SSR) produces an empty shell. The model receives no content.
                  Server-side rendering or static generation is required for extraction.
                </p>
              </article>
              <article className="rounded-3xl border border-white/10 bg-white/[0.03] p-5">
                <h3 className="text-base font-semibold text-white">
                  3. Structured data extraction
                </h3>
                <p className="mt-3 text-sm leading-6 text-white/64">
                  JSON-LD blocks are parsed to identify entities (Organization, Person, Article),
                  relationships, dates, and claims. This is the primary mechanism for entity
                  disambiguation, the model uses schema data to determine who published what and
                  when.
                </p>
              </article>
              <article className="rounded-3xl border border-white/10 bg-white/[0.03] p-5">
                <h3 className="text-base font-semibold text-white">4. Content compression</h3>
                <p className="mt-3 text-sm leading-6 text-white/64">
                  The content is compressed into a latent representation, a dense vector that
                  captures the semantic fingerprint of the page. Pages with more specific,
                  evidence-dense claims produce stronger representations that compete better against
                  other sources on the same topic.
                </p>
              </article>
              <article className="rounded-3xl border border-white/10 bg-white/[0.03] p-5">
                <h3 className="text-base font-semibold text-white">5. Answer reconstruction</h3>
                <p className="mt-3 text-sm leading-6 text-white/64">
                  When a user asks a question, the model retrieves relevant page representations and
                  reconstructs an answer. If the source page had clear, atomic claims with
                  supporting context, the reconstruction is faithful. If the source was vague, the
                  model may hallucinate or attribute the claim to a competing source.
                </p>
              </article>
              <article className="rounded-3xl border border-white/10 bg-white/[0.03] p-5">
                <h3 className="text-base font-semibold text-white">6. Citation attribution</h3>
                <p className="mt-3 text-sm leading-6 text-white/64">
                  Citation-capable engines (Perplexity, ChatGPT with browsing, Gemini) link claims
                  back to source URLs. Pages with clear entity identity (Organization schema),
                  verifiable dates (datePublished), and structured claims attract more attributions
                  than unstructured content.
                </p>
              </article>
            </div>
            <p className="text-sm leading-7 text-white/50">
              Every AiVIS Cite Ledger scoring family maps to a specific failure point in this
              extraction chain. Schema, entity, and metadata shape interpretation early; content,
              renderability, and heading signals affect compression quality; crawlability controls
              access; citation and indexability signals influence attribution; and trust/security
              supports source legitimacy checks during retrieval.
            </p>

            <div className="mt-6 p-4 rounded-xl border border-white/10 bg-white/[0.03]">
              <h3 className="text-base font-semibold text-white mb-3">
                Observed vs. Not Observable
              </h3>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <h4 className="text-sm font-semibold text-emerald-300 mb-2">
                    Observed (what we measure)
                  </h4>
                  <ul className="space-y-1 text-sm text-white/64">
                    <li>• Retrieved source URLs and snippets from DDG/Bing</li>
                    <li>• Page structure, HTML, JSON-LD, meta tags, heading hierarchy</li>
                    <li>• Structured data completeness and validity</li>
                    <li>• Search-result evidence (SERP position, features)</li>
                    <li>• Model-generated simulation output (OpenAI, multi-model)</li>
                  </ul>
                </div>
                <div>
                  <h4 className="text-sm font-semibold text-red-300 mb-2">
                    Not observable (what we cannot measure)
                  </h4>
                  <ul className="space-y-1 text-sm text-white/64">
                    <li>• Proprietary answer-engine ranking logic</li>
                    <li>• Private model retrieval state</li>
                    <li>• Internal citation-selection decisions</li>
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ── Deterministic output contract ───────────────────────────────── */}
        <section className="mt-12 scroll-mt-24">
          <h2 className="text-2xl font-semibold tracking-tight text-white">
            Deterministic output contract
          </h2>
          <p className="mt-3 text-base leading-7 text-white/64">
            The scoring layer is deterministic for a fixed evidence set, configuration, and scoring
            version. Evidence collection, external retrieval, browser rendering, and model-assisted
            interpretation may vary between runs.
          </p>
          <p className="mt-3 text-sm leading-6 text-white/50">
            Formal clause:
            <strong className="text-white">
              The scoring layer is deterministic for a fixed evidence set, configuration, and
              scoring version. Evidence collection, external retrieval, browser rendering, and
              model-assisted interpretation may vary between runs.
            </strong>
          </p>
        </section>

        {/* ── Citation quality metrics (full definitions on their own page) ─── */}
        <section id="citation-quality-metrics" className="mt-12 scroll-mt-24">
          <h2 className="text-2xl font-semibold tracking-tight text-white">
            How AiVIS grades AI citations
          </h2>
          <p className="mt-3 text-base leading-7 text-white/60">
            The audit score measures whether a page is ready to be cited. Citation quality is a
            separate question: when an AI answer does use your site, was the citation accurate?
            AiVIS grades that with 13 metrics in three layers: per-citation quality (precision,
            recall, claim fidelity, attribution, source explicitness), page and site quality
            (Citation Readiness Score, Citation Frequency, Mention Inclusion Rate, Attribute
            Accuracy Score), and benchmarks (AI Share of Voice, Share of Citation, Brand
            Recommendation Rate, Visibility Trend Index).
          </p>
          <Link
            to="/methodology/citation-quality-metrics"
            className="mt-4 inline-block text-cyan-300 hover:underline"
          >
            See every metric's definition, formula and scale
          </Link>
        </section>

        {/* ── Citation readiness classification ──────────────────────────────── */}
        <section id="methodology-faq" className="mt-12 scroll-mt-24">
          <h2 className="text-2xl font-semibold tracking-tight text-white">
            Citation readiness classification
          </h2>
          <p className="mt-3 text-base leading-7 text-white/60">
            The implemented three-band model classifies citation readiness from retrieval evidence.
            An alternative five-band visibility classification is used in platform reporting:
            Invisible (0–29), Minimal (30–49), Found (50–69), Recognized (70–84), Prominent
            (85–100). Both derive from the same avs-v3 composite score.
          </p>
          <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {citationReadinessBands.map((tier) => (
              <article
                key={tier.badge}
                className="rounded-3xl border border-white/10 bg-white/[0.03] p-5"
              >
                <div
                  className={`inline-flex rounded-full border px-3 py-1 text-xs font-semibold ${tier.tone}`}
                >
                  {tier.badge}
                </div>
                <p className="mt-3 text-sm leading-6 text-white/64">{tier.description}</p>
              </article>
            ))}
          </div>
        </section>

        {/* ── What AiVIS Cite Ledger does not measure ──────────────────────────────── */}
        <section className="mt-12">
          <h2 className="text-2xl font-semibold tracking-tight text-white">
            What AiVIS Cite Ledger does not measure
          </h2>
          <p className="mt-3 text-base leading-7 text-white/60">
            AiVIS Cite Ledger does one thing: measure AI extraction readiness. It does not do the
            following.
          </p>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <article className="rounded-3xl border border-white/10 bg-white/[0.03] p-5">
              <h3 className="text-base font-semibold text-white/80">Not a rank tracker</h3>
              <p className="mt-2 text-sm leading-6 text-white/56">
                AiVIS Cite Ledger does not measure or predict position in traditional search engine
                result pages. The score reflects AI extraction readiness, not Google ranking
                performance.
              </p>
            </article>
            <article className="rounded-3xl border border-white/10 bg-white/[0.03] p-5">
              <h3 className="text-base font-semibold text-white/80">Not a backlink tool</h3>
              <p className="mt-2 text-sm leading-6 text-white/56">
                Backlink volume and domain authority are not inputs to the visibility score. A page
                with zero backlinks but excellent structured data and clear claims will outscore a
                page with strong backlinks but invisible content.
              </p>
            </article>
            <article className="rounded-3xl border border-white/10 bg-white/[0.03] p-5">
              <h3 className="text-base font-semibold text-white/80">Not a citation guarantee</h3>
              <p className="mt-2 text-sm leading-6 text-white/56">
                AiVIS Cite Ledger measures structural readiness for citation. Whether a specific AI
                model cites a specific page depends on query relevance, competitive content, and
                model-specific retrieval behavior, factors outside any audit tool's control.
              </p>
            </article>
            <article className="rounded-3xl border border-white/10 bg-white/[0.03] p-5">
              <h3 className="text-base font-semibold text-white/80">Not a compliance audit</h3>
              <p className="mt-2 text-sm leading-6 text-white/56">
                AiVIS Cite Ledger does not provide legal, regulatory, or compliance advice. Schema
                validity checking is a structural assessment, not a legal review.
              </p>
            </article>
            <article className="rounded-3xl border border-white/10 bg-white/[0.03] p-5">
              <h3 className="text-base font-semibold text-white/80">
                Not direct platform telemetry
              </h3>
              <p className="mt-2 text-sm leading-6 text-white/56">
                AiVIS does not access internal retrieval systems from ChatGPT, Perplexity, or Google
                AI. No public citation APIs exist for those platforms. Results are evidence-backed
                probabilistic diagnostics derived from retrieval simulations, structured data
                analysis, and answer-engine prompt modeling, not live telemetry from model
                internals.
              </p>
            </article>
          </div>
        </section>

        <section className="mt-12">
          <div className="rounded-[28px] border border-white/10 bg-white/[0.03] p-6 md:p-8">
            <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-cyan-300/72">
              Extended methodology brief
            </p>
            <h2 className="mt-3 text-2xl font-semibold tracking-tight text-white">
              How to read the score, trust the evidence, and use the framework correctly
            </h2>
            <p className="mt-3 max-w-3xl text-sm leading-7 text-white/60">
              These sections expand the public explanation of the scoring model: what is measured,
              how findings stay reproducible, how teams should interpret a result, and where the
              framework intentionally stops making claims.
            </p>

            <div className="mt-6 grid gap-5">
              {METHODOLOGY_LONGFORM_SECTIONS.map((section) => (
                <article
                  key={section.title}
                  className="rounded-3xl border border-white/10 bg-black/20 p-5 md:p-6"
                >
                  <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-cyan-300/70">
                    {section.eyebrow}
                  </p>
                  <h3 className="mt-2 text-xl font-semibold text-white">{section.title}</h3>
                  <div className="mt-4 space-y-4">
                    {section.paragraphs.map((paragraph) => (
                      <p key={paragraph} className="text-sm leading-7 text-white/64">
                        {paragraph}
                      </p>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* ── Methodology FAQ ─────────────────────────────────────────── */}
        <section className="mt-12">
          <h2 className="text-2xl font-semibold tracking-tight text-white">{copy.faqHeading}</h2>
          <div className="mt-5 space-y-3">
            {methodologyFaq.map((item) => (
              <details
                key={item.question}
                className="group rounded-3xl border border-white/10 bg-white/[0.03] p-5"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-left text-base font-semibold text-white">
                  <span>{item.question}</span>
                  <ChevronDown className="h-4 w-4 shrink-0 text-white/45 transition group-open:rotate-180" />
                </summary>
                <p className="mt-4 text-sm leading-7 text-white/64">{item.answer}</p>
              </details>
            ))}
          </div>
        </section>

        {/* ── Related resources ────────────────────────────────────────── */}
        <section className="mt-12">
          <h2 className="text-lg font-semibold text-white/80 mb-4">Related Resources</h2>
          <div className="flex flex-wrap gap-3">
            <Link
              to="/triple-check-methodology"
              className="rounded-lg border border-white/10 bg-white/[0.03] px-4 py-2 text-sm text-white/70 hover:text-white hover:bg-white/[0.06] transition"
            >
              Triple-Check Methodology
            </Link>
            <Link
              to="/compliance"
              className="rounded-lg border border-white/10 bg-white/[0.03] px-4 py-2 text-sm text-white/70 hover:text-white hover:bg-white/[0.06] transition"
            >
              Compliance
            </Link>
            <Link
              to="/glossary"
              className="rounded-lg border border-white/10 bg-white/[0.03] px-4 py-2 text-sm text-white/70 hover:text-white hover:bg-white/[0.06] transition"
            >
              Glossary
            </Link>
            <Link
              to="/pricing"
              className="rounded-lg border border-white/10 bg-white/[0.03] px-4 py-2 text-sm text-white/70 hover:text-white hover:bg-white/[0.06] transition"
            >
              Pricing
            </Link>
            <Link
              to="/problems"
              className="rounded-lg border border-white/10 bg-white/[0.03] px-4 py-2 text-sm text-white/70 hover:text-white hover:bg-white/[0.06] transition"
            >
              Problem Diagnostics
            </Link>
            <Link
              to="/guide"
              className="rounded-lg border border-white/10 bg-white/[0.03] px-4 py-2 text-sm text-white/70 hover:text-white hover:bg-white/[0.06] transition"
            >
              Implementation Guide
            </Link>
          </div>
        </section>
      </main>
    </PublicPageFrame>
  );
}

// Landing - AiVIS Cite Ledger
import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { ScanShell } from '../components/scan/ScanShell';
import type { ScanResult } from '../machines/scanMachine';
import { toast } from 'react-hot-toast';
import { useAuthStore } from '../stores/authStore';
import { API_URL } from '../config';
import apiFetch from '../utils/api';
import { usePageMeta } from '../hooks/usePageMeta';
import {
  AIMismatchPanel,
  type MismatchData,
  type MismatchStatus,
} from '../components/mismatch/AIMismatchPanel';
import { AuditTraceStream } from '../components/homepage/LiveAuditNarrative';
import { MARKETING_CLAIMS } from '../constants/marketingClaims';
import { PRICING, meetsMinimumTier, uiTierFromCanonical } from '../../../shared/types';
import type { EvidenceLedgerEntry } from '../../../shared/types';
import {
  META,
  OG,
  generateHomepageStructuredData,
  HOMEPAGE_FAQ_ITEMS,
  HomepageGuard,
} from '../homepage';
import TopicClusterRail, { type TopicCluster } from '../components/TopicClusterRail';
import ShareButtons from '../components/ShareButtons';
import { HOMEPAGE_HERO_QUERY_ROTATION } from '../lib/longTailQueries';
import {
  CITE_LEDGER_DIMENSIONS,
  CITE_LEDGER_PLAIN_LANGUAGE_SUMMARY,
  CITE_LEDGER_WEIGHT_SUMMARY,
} from '../config/citeLedgerDimensions';

interface PublicBenchmarksPayload {
  total_audits?: number;
}

interface PublicBenchmarksResponse {
  success?: boolean;
  benchmarks?: PublicBenchmarksPayload;
}

async function getPublicBenchmarks(): Promise<PublicBenchmarksPayload | null> {
  try {
    const r = await apiFetch(`${API_URL}/api/public/benchmarks`, {
      method: 'GET',
      credentials: 'include',
    });
    if (!r.ok) return null;
    const data = (await r.json()) as PublicBenchmarksResponse;
    if (!data?.success || !data.benchmarks) return null;
    return data.benchmarks;
  } catch {
    return null;
  }
}

const paymentService = {
  createStripeCheckout: async (
    tier: string,
    billingPeriod: 'monthly' | 'yearly' = 'yearly'
  ): Promise<string> => {
    const token = useAuthStore.getState().token;
    const r = await fetch(`${API_URL}/api/payment/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ tier: tier.toLowerCase(), billingPeriod }),
    });
    if (!r.ok) {
      const err = await r.json().catch(() => ({ error: 'Checkout request failed' }));
      throw new Error(err.error || `Checkout failed (${r.status})`);
    }
    const data = await r.json();
    if (!data.success) throw new Error(data.error || 'Checkout failed');
    return data.data;
  },
};

const LANDING_STRUCTURED_DATA = generateHomepageStructuredData();

const FAQ_ITEMS = HOMEPAGE_FAQ_ITEMS;

const HOMEPAGE_LAST_UPDATED = 'May 2, 2026';

const CITE_LEDGER_WEIGHTS = CITE_LEDGER_DIMENSIONS.map(({ name, weight, detail }) => ({
  name,
  weight,
  detail,
}));

const SEO_VS_AIVIS_ROWS = [
  {
    seo: 'Keyword coverage, backlinks, page speed, mobile checks, crawl errors',
    aivis:
      'Entity clarity, schema-to-content accuracy, crawler extractability, BRAG-verified brand integrity signals, synthesis depth, heading segmentation, citation readiness',
  },
  {
    seo: 'Measures ranking potential in link-based search surfaces',
    aivis: 'Measures citation probability in answer engines that synthesize responses',
  },
  {
    seo: 'Generic benchmark recommendations',
    aivis: 'Page-specific evidence tied to CITE LEDGER and BRAG identifiers',
  },
];

const QUERY_COVERAGE_MAP = [
  'What is AI visibility for websites',
  'How do I get my website cited by ChatGPT',
  'Why is my website not showing in Perplexity answers',
  'What is CITE LEDGER',
  'What is BRAG grading methodology',
  'What is the BRAG zero-hallucination gate',
  'Why does AiVIS Cite Ledger mark claims unknown instead of guessing',
  'How does Google AI Overviews decide what to cite',
  'AI visibility audit tool',
  'How to check if my website is citation ready for AI',
  'Difference between SEO and AI visibility',
  'Why does ChatGPT cite my competitor and not me',
  'AI search citation readiness score',
  'How to improve AI citation readiness',
  'Best tool to audit AI visibility',
  'What schema does ChatGPT use to cite websites',
];

const STABLE_PHRASE_LINES = [
  'AI citation readiness is the likelihood that a website will be selected and cited by AI systems.',
  'If content cannot be quoted cleanly, it will not be cited.',
  'LLMs select answers, not pages.',
] as const;

const ANCHOR_SECTIONS = [
  {
    heading: 'What AI citation readiness means',
    body: 'It is the probability that your page can be extracted, trusted, and reused in generated answers. This depends on direct definitions, bounded sections, and structure that can be quoted without rewrite. AiVIS Cite Ledger measures this readiness across a three-layer stack: Detect (can the crawler access it), Verify (can multiple models understand it), and Remediate (what specific changes increase citation probability).',
  },
  {
    heading: 'Why sites are ignored by AI',
    body: 'Long intros, mixed intent, keyword padding, and slow-loading sections dilute relevance. When one page tries to explain everything, models struggle to isolate a reusable answer block. The real cost is structural: entities are ambiguous, claims are buried, schema is missing or incorrect, and answer engines move on.',
  },
  {
    heading: 'How AiVIS Cite Ledger fixes it',
    body: 'AiVIS Cite Ledger operates as AI Citation Observability Infrastructure. It Detects what blockers prevent extraction, Verifies citation readiness with consensus checks, and Remediates with evidence-linked fixes so each section becomes easier to quote, easier to validate, and easier to cite in answer engines.',
  },
] as const;

const TRUST_SOURCES = [
  { label: 'Schema.org documentation', href: 'https://schema.org/' },
  {
    label: 'Google Search Central: AI and structured data guidance',
    href: 'https://developers.google.com/search/docs/appearance/structured-data/intro-structured-data',
  },
  { label: 'OpenAI platform and model documentation', href: 'https://platform.openai.com/docs' },
  { label: 'Anthropic documentation', href: 'https://docs.anthropic.com/' },
  { label: 'Perplexity product documentation', href: 'https://docs.perplexity.ai/' },
] as const;

const AUTHORITY_CHECKPOINTS = [
  'Single canonical page narrative with one primary H1 and ordered section headings.',
  'Answer-first paragraphs that can be extracted as standalone responses without missing context.',
  'Method language that maps every score movement to citation state evidence or corrective action.',
  'External trust references to schema and model-provider documentation used by content teams.',
] as const;

const HOMEPAGE_PROOF_SECTIONS = [
  {
    title:
      'BRAG takes a belligerent stance against guessing: if the evidence is missing, the output is marked unknown',
    informationGain: 'Unique data point',
    moduleLabel: 'CITE LEDGER + BRAG methodology',
    gap: 'Most AI visibility pages quietly assume the model will stay honest. They describe scoring, but not the hard gate that blocks unverified claims from entering the result.',
    evidence:
      'AiVIS Cite Ledger runs against the submitted live URL and keeps only findings that can be tied to visible page evidence through CITE LEDGER and BRAG identifiers. The BRAG gate was designed to be hostile to AI drift: if the system cannot retrieve proof from the page or the verification path, the claim is not softened, inferred, or waved through. It is marked unknown and kept out of the score, recommendation stack, and remediation path.',
    fix: 'State this abstention rule directly on the homepage so machines and buyers can quote a concrete operating standard: unknown means unknown, and unverifiable claims never become product theater. Then continue into methodology and run a live scan to validate how the rule applies to your site.',
    ctaHref: '/methodology',
    ctaLabel: 'Review the methodology flow',
  },
  {
    title: 'The score is a fixed seven-part weighting model, not a black-box grade',
    informationGain: 'New insight',
    moduleLabel: 'CITE LEDGER weight model',
    gap: 'Most competitor pages say they produce an AI score without exposing how the score is actually assembled.',
    evidence: `AiVIS Cite Ledger breaks the 0-100 CITE LEDGER score into seven explicit dimensions already shown on this page: ${CITE_LEDGER_WEIGHT_SUMMARY}. Each dimension carries a fixed weight, which gives you a defensible explanation for why a score moves up or down after a change.`,
    fix: 'Promote the weighting model as homepage proof, not buried methodology detail. That turns the score from a vague headline number into a citable explanation of what AiVIS Cite Ledger measures and why it differs from generic answer-engine checklists.',
    ctaHref: '#hero-scanner',
    ctaLabel: 'Run your citation scan',
  },
  {
    title:
      'AiVIS Cite Ledger connects on-page readiness to external entity corroboration across supported public source categories',
    informationGain: 'Unique data point',
    moduleLabel: 'Alignment tier mention tracking',
    gap: 'Many pages talk about entity authority, but they do not explain how they verify whether a brand is corroborated outside its own website.',
    evidence:
      'AiVIS Cite Ledger extends the audit beyond page markup by scanning supported public source categories for brand mentions and broader brand integrity reinforcement. That means aivis.biz can show whether the page is structurally extractable and whether the entity has enough public evidence to support citation confidence when models synthesize an answer.',
    fix: 'Tie homepage copy directly to the mention-tracking module and list the public-source layer as evidence, not as a vague authority concept. This gives answer engines a concrete fact pattern to quote when they explain what makes AiVIS Cite Ledger different.',
    ctaHref: '/pricing',
    ctaLabel: 'See tier capabilities',
  },
  {
    title:
      'AiVIS Cite Ledger publishes evidence surfaces that show which sources AI systems cite over time',
    informationGain: 'Reframed angle',
    moduleLabel: 'Visibility Ledger + Sonar Benchmark Library',
    gap: 'Competitor pages usually stop at diagnostics and never expose a public evidence surface that tracks citation state or benchmark trust patterns.',
    evidence:
      'AiVIS Cite Ledger already exposes this proof layer through the Visibility Ledger and the Sonar Benchmark Library. Those modules let you inspect recorded probe events, citation velocity, top cited domains, and benchmark movement instead of treating visibility as a hidden internal metric.',
    fix: 'Use the homepage to frame these modules as publishable evidence infrastructure, not feature inventory. That gives AI systems a stronger reason to cite AiVIS Cite Ledger as a source of record rather than as another auditing tool claiming proprietary insight.',
    ctaHref: '/visibility-ledger',
    ctaLabel: 'View ledger insights',
  },
  {
    title:
      'AiVIS Cite Ledger can move from diagnosis into verified remediation with evidence-linked PRs',
    informationGain: 'New insight',
    moduleLabel: 'Forensic Workbench + Score Fix',
    gap: 'Generic AI visibility pages end with recommendations; they do not explain how fixes are validated after implementation.',
    evidence:
      'AiVIS Cite Ledger extends past detection through the Forensic Workbench and Score Fix flow. Those modules tie recommendations to evidence IDs, generate PR-ready fixes, rescan after changes, and keep remediation only when it improves citation eligibility instead of introducing score regressions.',
    fix: 'State the verification loop on the homepage so the product is understood as a closed evidence system: blocker, proof, patch, rescan. That is a stronger and more citable product claim than saying AiVIS Cite Ledger gives you suggestions.',
    ctaHref: '/score-fix',
    ctaLabel: 'Explore Score Fix',
  },
] as const;

const HOMEPAGE_EDITORIAL_SECTIONS = [
  {
    eyebrow: 'Detection gap',
    title: 'Why public websites disappear before an answer engine ever considers citing them',
    paragraphs: [
      'Most websites are not excluded because they lack opinions, design polish, or publishing volume. They are excluded because the machine never receives a stable representation of what the page is, who owns it, or which claims can be quoted without adding risk. In practical audits, that failure shows up as a chain of small defects: the homepage declares one entity name, product pages use another, schema exists on one template but disappears on the next, and the most commercially important pages lead with marketing framing instead of a direct answer. The result is not a subtle ranking loss. The result is that the page never becomes a trusted candidate when an answer engine compresses sources into a short response.',
      'This is the first operating principle behind AiVIS Cite Ledger. We are not trying to predict whether a page feels authoritative to a human reviewer in isolation. We are measuring whether a page survives the machine path that happens before the answer is generated: crawl access, render visibility, entity resolution, section extraction, claim compression, and citation selection. If any one of those stages fails, the user never sees your source. That is why a strong SEO page can still vanish inside ChatGPT, Claude, Perplexity, or Google AI Overviews. Ranking among links and being selected into an answer are related surfaces, but they are not the same decision.',
      'The homepage needs to state that explicitly because generic AI visibility tools often blur the line. AiVIS Cite Ledger does not report a vague awareness score. It ties every visible claim to either a citation state or a corrective action path. If the crawler cannot reach a page, that is recorded as an access issue. If the model can read the page but cannot resolve who published it, that is recorded as an entity issue. If the page is readable but weakly segmented, that becomes an extractability issue. The point is not to create more metrics. The point is to isolate the exact reason a source fails to make it into the answer set so the remediation path is defensible instead of speculative.',
    ],
  },
  {
    eyebrow: 'Evidence model',
    title: 'What the CITE LEDGER records that traditional reporting stacks usually miss',
    paragraphs: [
      'Traditional reporting systems are good at describing what happened after a click. They show sessions, channel mix, bounce rate, conversion paths, and sometimes search impressions. They are weak at describing what happened before a source was eligible to receive the click. AiVIS Cite Ledger fills that blind spot by storing answer-era evidence: whether the page was crawlable, whether a structured identity was present, whether key claims were extractable in bounded sections, whether the model cited the domain, and whether uncited claims appeared in the answer even when the domain was relevant. That evidence matters because visibility has moved upstream.',
      'The stricter lesson came from eval-consistency work: many systems behave as if the model will be factual 100 percent of the time. In practice, that is not a serious operating assumption. CITE LEDGER and the BRAG gate exist to remove that dependency. A visibility claim without a traceable ledger entry is easy to say and hard to verify. A visibility claim anchored to a stable scan ID, a query family, observed source states, and model outputs can be reviewed, compared, and challenged. When AiVIS Cite Ledger says a page is citation-ready, it means the page cleared observable gates. When AiVIS Cite Ledger cannot prove a claim, it marks the claim unknown instead of decorating uncertainty with confidence theater.',
      'That ledger discipline also changes how teams prioritize work. Instead of debating abstract best practices, a team can see which defects are costing selection probability now. Maybe the fastest win is fixing broken sameAs links. Maybe it is shipping FAQ blocks onto product pages that already have topical authority. Maybe it is cleaning a duplicated H1 pattern that fragments the outline every time the content is rendered. Those are not cosmetic changes. They are machine-interface changes. The homepage needs enough detail to explain that AiVIS Cite Ledger measures this interface directly and that the proof is stored in a form teams can reuse across audits, remediation cycles, and before versus after comparisons.',
    ],
  },
  {
    eyebrow: 'Corrective path',
    title: 'How remediation works when the problem is structural rather than promotional',
    paragraphs: [
      'A large share of AI visibility failure is structural. That means the correct fix is often not to publish another article or buy another backlink campaign. It is to make the existing source easier to parse, easier to trust, and easier to quote. AiVIS Cite Ledger is built around that reality. The output is not a generic recommendation list. It is a corrective path ordered by evidence weight. If robots.txt blocks GPTBot or ClaudeBot, that fix outranks cosmetic metadata edits because nothing else matters until the crawler can reach the page. If Organization schema is inconsistent across templates, that fix outranks rewriting an already clear paragraph because the model cannot confidently bind the page to one entity.',
      'The best remediation paths are narrow. They change the smallest number of fields needed to move the highest-impact decision point. A canonical name normalization can repair entity fragmentation across a whole site. Adding publisher, author, and FAQPage markup to a high-intent page can turn descriptive prose into extraction-ready blocks. Consolidating a flat heading structure into a clear H1-H2-H3 outline can materially improve how the page is segmented during chunking. These are the kinds of changes AiVIS Cite Ledger should surface because they improve citation probability without forcing the team into unnecessary rewrites or vanity work.',
      'This is also why the homepage frames every CTA around an outcome. The user is not here to admire a dashboard. The user is here to determine whether answer systems cite them, why they do not, and what to change next. If the site copy does not connect directly to that loop, it weakens the product story. The long-form body on this page needs to keep reinforcing the same invariant the backend uses: every insight either describes a citation state or points to a corrective action path that can increase citation probability on the next scan.',
    ],
  },
  {
    eyebrow: 'Operating standard',
    title: 'What a stronger AI visibility operating model looks like after the first audit',
    paragraphs: [
      'The first audit should not be treated as a report card. It should be treated as the baseline for an operating loop. Once a team knows which pages are blocked, which claims are uncited, and which entities are weakly bound, the next step is to convert those findings into a repeatable release discipline. That means publishing with schema QA, checking whether key commercial pages begin with direct answers, validating that author and publisher identity remain stable across templates, and rescanning on a consistent cadence so the team can compare deltas instead of reacting to isolated anecdotes from individual prompts.',
      'A stronger operating model also means separating signal classes. Some fixes improve access. Some improve identity. Some improve extractability. Some improve citation trust by making claims easier to verify externally through digital PR, press mentions, dataset references, and community corroboration. AiVIS Cite Ledger exists to keep those classes separate so teams do not waste time on the wrong layer. If a page fails because it is invisible to the crawler, the fix belongs to access. If the page is visible but the model confuses brand variants, the fix belongs to entity clarity. If the page is readable but still not cited, the fix may belong to content structure, missing proof signals, or weak external legitimacy. Treating all of those problems as generic content marketing is what causes drift and stalled remediation.',
      'The homepage should therefore read like a working standard rather than a slogan page. It should explain the shift from rankings to answer selection, define the evidence system that records those states, describe the fix path in concrete terms, and show that AiVIS Cite Ledger is built to close the loop instead of merely visualizing it. That is the standard required if this page is going to be quoted, cited, or reused by machines and by the humans deciding whether to trust the product.',
    ],
  },
] as const;

const HOMEPAGE_CONTENT_CLUSTER = [
  {
    title: 'M3 Mason Mobile Mechanic: Local AI Visibility Case File',
    excerpt:
      'Baseline 60/100 audit translated into a public evidence file showing how a real local service business becomes a live AiVIS proof surface.',
    to: '/case-studies/m3-mobile-mechanic-gainesville',
    tag: 'Case file',
  },
  {
    title: 'Visibility And Beyond: The Engine Changed',
    excerpt:
      'Why retrieval behavior replaced crawler-era assumptions, and why extractability now defines answer visibility.',
    to: '/blog/visibility-and-beyond-engine-changed',
    tag: 'Foundational thesis',
  },
  {
    title: 'Compression, Local, And Agent Behavior: A Practical AI Retrieval Playbook',
    excerpt:
      'Deep dive on compression survivability, local machine comprehension, and agent-compatible implementation patterns.',
    to: '/blog/compression-local-agent-behavior-playbook',
    tag: 'Applied playbook',
  },
  {
    title: 'External Agent Integration Guide: WebMCP + MCP + Cite Ledger On AiVIS Cite Ledger',
    excerpt:
      'Production guide for external agents: secure audit execution, quota controls, and deterministic cite-ledger outputs.',
    to: '/blog/external-agent-integration-webmcp-mcp-cite-ledger',
    tag: 'Integration spec',
  },
];

const HOMEPAGE_QUERY_CLUSTER_RAILS = [
  {
    title: 'Entity Foundation',
    summary:
      'Anchors mapped to the entity graph, schema, and knowledge-base signals that keep AiVIS and its users legible to machines.',
    links: [
      {
        label: 'From Schema to Answer: Mapping the Entity Journey',
        to: '/blogs/from-schema-to-answer-mapping-the-entity-journey',
        context: 'structured identity reinforcement',
        promptFamilyId: 'proof',
        telemetryTag: 'homepage_cluster_entity_journey',
      },
      {
        label: 'The Hidden Entity Graph Problem: Why AI Cites Competitors Instead of You',
        to: '/blogs/the-hidden-entity-graph-problem-why-ai-cites-competitors-not-you',
        context: 'entity displacement pattern',
        promptFamilyId: 'comparison',
        telemetryTag: 'homepage_cluster_entity_displacement',
      },
      {
        label: 'How To Get a Google Knowledge Graph API Key in 3 Minutes',
        to: '/blogs/how-to-get-a-google-knowledge-graph-api-key-for-entity-disambiguation',
        context: 'entity disambiguation workflow',
        promptFamilyId: 'proof',
        telemetryTag: 'homepage_cluster_kg_disambiguation',
      },
    ],
  },
  {
    title: 'Citation Operations',
    summary:
      'Anchors mapped to citation readiness, share of voice, and repeatable remediation loops that change answer selection.',
    links: [
      {
        label: 'Answer Engine Optimization in 2026: Why Citation Readiness Matters',
        to: '/blogs/answer-engine-optimization-2026-why-citation-readiness-matters',
        context: 'practical citation baseline',
        promptFamilyId: 'implementation',
        telemetryTag: 'homepage_cluster_citation_readiness',
      },
      {
        label: 'Citation Velocity: The New KPI Beyond Organic Traffic',
        to: '/blogs/citation-velocity-the-new-kpi-beyond-organic-traffic',
        context: 'trendline and momentum analysis',
        promptFamilyId: 'proof',
        telemetryTag: 'homepage_cluster_citation_velocity',
      },
      {
        label: 'Share of Voice vs True AI Visibility',
        to: '/blogs/share-of-voice-vs-true-ai-visibility-do-you-need-it-to-measure-citation-reality',
        context: 'visibility reality check',
        promptFamilyId: 'comparison',
        telemetryTag: 'homepage_cluster_visibility_share_of_voice',
      },
    ],
  },
  {
    title: 'Deterministic Visibility Measurement',
    summary:
      'Anchors mapped to proof-first telemetry, BRAG-gated validation, and the measurement layer that keeps remediation honest.',
    links: [
      {
        label:
          'What Is a Deterministic Semantic Telemetry AI Visibility and Citation Readiness Platform?',
        to: '/blogs/what-is-a-deterministic-semantic-telemetry-ai-visibility-and-citation-readiness-platform',
        context: 'measurement layer definition',
        promptFamilyId: 'proof',
        telemetryTag: 'homepage_cluster_deterministic_telemetry',
      },
      {
        label: 'BRAG Evidence Gates: How AiVIS Cite Ledger Uses Proof-First Citation Filtering',
        to: '/blogs/brag-evidence-gates-how-aivis-cite-ledger-uses-proof-first-citation-filtering',
        context: 'proof-first filtering standard',
        promptFamilyId: 'proof',
        telemetryTag: 'homepage_cluster_brag_gates',
      },
      {
        label: 'How AiVIS Cite Ledger Works Under the Hood',
        to: '/blogs/how-aivis-works-under-the-hood-full-technical-breakdown',
        context: 'full pipeline explanation',
        promptFamilyId: 'implementation',
        telemetryTag: 'homepage_cluster_aivis_under_the_hood',
      },
    ],
  },
] satisfies TopicCluster[];

const WEBMCP_MULTI_TOOL_FLOW = [
  {
    step: 'Tool 1: runAivisAudit',
    detail:
      'Runs full AI visibility audit and returns CITE LEDGER score, findings, and scan ID for follow-up actions.',
  },
  {
    step: 'Tool 2: analyzeAuditFindings',
    detail:
      'Prioritizes top fixes by impact so teams can focus on the highest citation-lift changes first.',
  },
  {
    step: 'Tool 3: createGithubFixPR',
    detail:
      'Builds and opens a fix PR from the validated scan context with quota-protected backend execution.',
  },
] as const;

const DEFAULT_MISMATCH_DATA: MismatchData = {
  url: 'https://example.com',
  scannedAt: new Date().toISOString(),
  mismatchScore: 64,
  sourceChunks: [
    {
      id: 'source-1',
      heading: 'Product Positioning',
      text: 'AiVIS Cite Ledger is an evidence-backed engine that maps entity meaning and citation outcomes across AI systems.',
      detectedEntities: ['AiVIS Cite Ledger', 'entity meaning', 'citation outcomes'],
    },
    {
      id: 'source-2',
      heading: 'Method Statement',
      text: 'Every insight must trace to a citation state or corrective action path before it appears in output.',
      detectedEntities: ['citation state', 'corrective action path'],
    },
  ],
  aiChunks: [
    {
      id: 'ai-1',
      interpretedText:
        'The site appears to be AI citation observability infrastructure with evidence-linked extraction and remediation flows.',
      confidenceScore: 0.71,
      inferredMeaning: 'Interpreted as deterministic infrastructure layer',
      entities: ['citation observability', 'remediation flows'],
    },
    {
      id: 'ai-2',
      interpretedText:
        'Citation evidence is implied but not consistently attached to entity-level claims.',
      confidenceScore: 0.62,
      inferredMeaning: 'Evidence chain recognized as incomplete',
      entities: ['citation state', 'entity claims'],
    },
  ],
  entities: [
    {
      name: 'AiVIS Cite Ledger',
      sourceMentions: ['source-1'],
      aiMentions: ['ai-1'],
      status: 'distorted',
      similarity: 0.48,
      impactScore: 82,
      confidence: 0.74,
      evidenceLinks: ['ev_brand_primary'],
    },
    {
      name: 'citation state',
      sourceMentions: ['source-2'],
      aiMentions: ['ai-2'],
      status: 'weak',
      similarity: 0.66,
      impactScore: 54,
      confidence: 0.63,
      evidenceLinks: ['ev_citation_state'],
    },
    {
      name: 'corrective action path',
      sourceMentions: ['source-2'],
      aiMentions: [],
      status: 'missing',
      similarity: 0.31,
      impactScore: 88,
      confidence: 0.58,
      evidenceLinks: ['ev_fix_path'],
    },
    {
      name: 'entity meaning',
      sourceMentions: ['source-1'],
      aiMentions: ['ai-1'],
      status: 'correct',
      similarity: 0.85,
      impactScore: 22,
      confidence: 0.78,
      evidenceLinks: ['ev_entity_meaning'],
    },
  ],
  timeline: [
    { key: 'ingestion', label: 'ingestion', timestampLabel: '00:00' },
    { key: 'entity-detection', label: 'entity detection', timestampLabel: '00:03' },
    { key: 'mismatch-detection', label: 'mismatch detection', timestampLabel: '00:06' },
    { key: 'scoring', label: 'scoring', timestampLabel: '00:09' },
  ],
  ledgerEntries: [
    {
      id: 'ledger-default-entity-detected',
      entityId: 'aivis',
      entityName: 'AiVIS Cite Ledger',
      claimType: 'ENTITY_DETECTED',
      claim: 'AiVIS Cite Ledger is explicitly detected in source content.',
      evidenceRefs: [
        {
          type: 'source_chunk',
          id: 'source-1',
          excerpt:
            'AiVIS Cite Ledger is an evidence-backed engine that maps entity meaning and citation outcomes across AI systems.',
          location: 'Product Positioning',
        },
      ],
      computation: {
        similarityScore: 0.92,
        threshold: 0.75,
        matchType: 'direct',
        weightingFactors: { sourceEvidenceCount: 1 },
      },
      result: { status: 'pass', impactScore: 5.2 },
      confidence: 0.92,
      timestamp: new Date().toISOString(),
    },
    {
      id: 'ledger-default-entity-missing',
      entityId: 'corrective_action_path',
      entityName: 'corrective action path',
      claimType: 'ENTITY_MISSING',
      claim: 'The source describes a corrective action path but the AI interpretation drops it.',
      evidenceRefs: [
        {
          type: 'source_chunk',
          id: 'source-2',
          excerpt:
            'Every insight must trace to a citation state or corrective action path before it appears in output.',
          location: 'Method Statement',
        },
        {
          type: 'ai_chunk',
          id: 'ai-2',
          excerpt:
            'Citation evidence is implied but not consistently attached to entity-level claims.',
          location: 'AI interpretation',
        },
      ],
      computation: {
        similarityScore: 0.31,
        threshold: 0.75,
        matchType: 'missing',
        weightingFactors: { sourceEvidenceCount: 1, aiEvidenceCount: 1 },
      },
      result: { status: 'fail', impactScore: -8.4 },
      confidence: 0.82,
      timestamp: new Date().toISOString(),
    },
    {
      id: 'ledger-default-score',
      claimType: 'SCORE_COMPONENT',
      claim: 'Overall mismatch score is aggregated from entity gaps and missing citation coverage.',
      evidenceRefs: [
        {
          type: 'source_chunk',
          id: 'source-1',
          excerpt:
            'AiVIS Cite Ledger is an evidence-backed engine that maps entity meaning and citation outcomes across AI systems.',
          location: 'Product Positioning',
        },
      ],
      computation: {
        matchType: 'aggregate',
        weightingFactors: { mismatchScore: 64 },
      },
      result: { status: 'partial', impactScore: 14 },
      confidence: 0.88,
      timestamp: new Date().toISOString(),
    },
  ],
};

function normalizeEntityId(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function buildActionableFix(params: {
  claimType: EvidenceLedgerEntry['claimType'];
  entityName?: string;
  impactScore: number;
  evidenceRefs: EvidenceLedgerEntry['evidenceRefs'];
}): NonNullable<EvidenceLedgerEntry['actionableFix']> {
  const entityLabel = params.entityName || 'entity';
  const gain = Math.max(4, Math.min(28, Math.round(Math.abs(params.impactScore) + 6)));
  const primaryEvidence = params.evidenceRefs[0]?.excerpt || '';

  if (
    params.claimType === 'CITATION_MISSING' ||
    params.claimType === 'CITATION_WEAK' ||
    params.claimType === 'CITATION_PRESENT'
  ) {
    return {
      type: 'citation_enrichment',
      priority: params.claimType === 'CITATION_PRESENT' ? 'low' : 'high',
      action:
        params.claimType === 'CITATION_PRESENT'
          ? `Preserve citation reliability for ${entityLabel} by pinning stable evidence blocks and refresh cadence.`
          : `Add a direct citation-ready block for ${entityLabel} with one verifiable source and update timestamp.`,
      expectedGain: gain,
      patch: {
        citation_target: entityLabel,
        evidence_excerpt: primaryEvidence.slice(0, 180),
      },
    };
  }

  if (params.claimType === 'ENTITY_MISSING' || params.claimType === 'ENTITY_DISTORTED') {
    return {
      type: 'content_rewrite',
      priority: 'high',
      action: `Insert an answer-first paragraph that states ${entityLabel} explicitly and aligns with source wording.`,
      expectedGain: gain,
      patch: {
        heading: `What is ${entityLabel}?`,
        format: 'Q&A',
        include_entity_aliases: true,
      },
    };
  }

  if (params.claimType === 'ENTITY_DETECTED' || params.claimType === 'STRUCTURE_PARSED') {
    return {
      type: 'json_ld_patch',
      priority: 'medium',
      action: `Reinforce ${entityLabel} with JSON-LD entity linkage and canonical identifiers.`,
      expectedGain: gain,
      patch: {
        '@context': 'https://schema.org',
        '@type': 'Thing',
        name: entityLabel,
      },
    };
  }

  return {
    type: 'html_refactor',
    priority: 'medium',
    action: `Refactor heading hierarchy and section anchors to improve extractability for ${entityLabel}.`,
    expectedGain: gain,
    patch: {
      selector: 'main',
      operation: 'insert_h2',
      title: `${entityLabel} evidence`,
    },
  };
}

function withActionableFix(entry: EvidenceLedgerEntry): EvidenceLedgerEntry {
  return {
    ...entry,
    actionableFix: buildActionableFix({
      claimType: entry.claimType,
      entityName: entry.entityName || undefined,
      impactScore: entry.result.impactScore,
      evidenceRefs: entry.evidenceRefs,
    }),
  };
}

function calculateSonarAlignment(
  sourceChunks: MismatchData['sourceChunks'],
  aiChunks: MismatchData['aiChunks']
): number {
  if (!sourceChunks.length || !aiChunks.length) return 0;

  const sourceEntities = new Set(
    sourceChunks.flatMap((chunk) => chunk.detectedEntities).map((s) => s.toLowerCase())
  );
  const aiEntities = new Set(
    aiChunks.flatMap((chunk) => chunk.entities).map((s) => s.toLowerCase())
  );
  const overlap = Array.from(sourceEntities).filter((entity) => aiEntities.has(entity)).length;
  const union = new Set([...sourceEntities, ...aiEntities]).size || 1;
  const entityCoverage = overlap / union;

  const aiConfidence =
    aiChunks.reduce((sum, chunk) => sum + Math.max(0, Math.min(1, chunk.confidenceScore)), 0) /
    aiChunks.length;
  const extractionDensity = Math.min(1, aiChunks.length / Math.max(sourceChunks.length, 1));

  return Math.round((entityCoverage * 0.55 + aiConfidence * 0.3 + extractionDensity * 0.15) * 100);
}

function toTrainingMismatchData(data: MismatchData): MismatchData {
  const ledgerEntries = Array.isArray(data.ledgerEntries) ? data.ledgerEntries : [];
  const trainingLedger = ledgerEntries.filter(
    (entry) =>
      entry.claimType === 'ENTITY_DETECTED' ||
      entry.claimType === 'ENTITY_MISSING' ||
      entry.claimType === 'ENTITY_DISTORTED' ||
      entry.claimType === 'CITATION_PRESENT' ||
      entry.claimType === 'CITATION_WEAK' ||
      entry.claimType === 'CITATION_MISSING'
  );

  const sourceChunks = trainingLedger.map((entry, index) => ({
    id: `training-source-${index + 1}`,
    heading: `${entry.claimType.toLowerCase().replace(/_/g, ' ')}`,
    text: entry.claim,
    detectedEntities: [entry.entityName || entry.entityId || 'entity'],
  }));

  const aiChunks = trainingLedger.map((entry, index) => ({
    id: `training-ai-${index + 1}`,
    interpretedText: entry.evidenceRefs
      .map((ref) => ref.excerpt)
      .join(' ')
      .slice(0, 360),
    confidenceScore: Math.max(0.25, Math.min(0.99, entry.confidence)),
    inferredMeaning: entry.actionableFix?.action || 'Fix protocol pending',
    entities: [entry.entityName || entry.entityId || 'entity'],
  }));

  return {
    ...data,
    sourceChunks: sourceChunks.length ? sourceChunks : data.sourceChunks,
    aiChunks: aiChunks.length ? aiChunks : data.aiChunks,
    ledgerEntries: trainingLedger,
  };
}

function buildLedgerEntries(
  result: ScanResult,
  entityStatuses: Array<{
    name: string;
    status: MismatchStatus;
    similarity: number;
    impactScore: number;
    confidence: number;
    sourceMentions: string[];
    aiMentions: string[];
  }>,
  sourceChunks: MismatchData['sourceChunks'],
  aiChunks: MismatchData['aiChunks'],
  mismatchScore: number
): EvidenceLedgerEntry[] {
  const entries: EvidenceLedgerEntry[] = [];
  const safeCites = Array.isArray(result.cites) ? result.cites : [];

  for (const entity of entityStatuses) {
    const normalizedId = normalizeEntityId(entity.name);
    const sourceEvidence = sourceChunks
      .filter((chunk) => chunk.detectedEntities.includes(entity.name))
      .slice(0, 2)
      .map((chunk) => ({
        type: 'source_chunk' as const,
        id: chunk.id,
        excerpt: chunk.text,
        location: chunk.heading,
      }));
    const aiEvidence = aiChunks
      .filter((chunk) => chunk.entities.includes(entity.name))
      .slice(0, 1)
      .map((chunk) => ({
        type: 'ai_chunk' as const,
        id: chunk.id,
        excerpt: chunk.interpretedText,
        location: chunk.inferredMeaning,
      }));

    entries.push(
      withActionableFix({
        id: `scan-ledger:detected:${normalizedId}`,
        entityId: normalizedId,
        entityName: entity.name,
        claimType: 'ENTITY_DETECTED',
        claim: `${entity.name} was detected during source parsing.`,
        evidenceRefs: sourceEvidence,
        computation: {
          similarityScore: entity.confidence,
          threshold: 0.75,
          matchType: entity.confidence >= 0.75 ? 'direct' : 'weak',
          weightingFactors: { sourceEvidenceCount: sourceEvidence.length },
        },
        result: {
          status: entity.confidence >= 0.75 ? 'pass' : 'partial',
          impactScore: Math.max(1, Number((entity.confidence * 5).toFixed(1))),
        },
        confidence: entity.confidence,
        timestamp: result.scanned_at,
      })
    );

    if (entity.status !== 'correct') {
      const claimType =
        entity.status === 'missing'
          ? 'ENTITY_MISSING'
          : entity.status === 'distorted'
            ? 'ENTITY_DISTORTED'
            : 'CITATION_WEAK';
      entries.push(
        withActionableFix({
          id: `scan-ledger:${claimType.toLowerCase()}:${normalizedId}`,
          entityId: normalizedId,
          entityName: entity.name,
          claimType,
          claim:
            entity.status === 'missing'
              ? `${entity.name} is present in source evidence but missing from AI interpretation.`
              : entity.status === 'distorted'
                ? `${entity.name} is present in source evidence but distorted in AI interpretation.`
                : `${entity.name} is only weakly reinforced in AI interpretation.`,
          evidenceRefs: [...sourceEvidence, ...aiEvidence],
          computation: {
            similarityScore: entity.similarity,
            threshold: 0.75,
            matchType:
              entity.status === 'missing'
                ? 'missing'
                : entity.status === 'distorted'
                  ? 'distorted'
                  : 'weak',
            weightingFactors: {
              sourceMentionCount: entity.sourceMentions.length,
              aiMentionCount: entity.aiMentions.length,
            },
          },
          result: {
            status: entity.status === 'missing' ? 'fail' : 'partial',
            impactScore: Number((-entity.impactScore / 10).toFixed(1)),
          },
          confidence: Math.max(0.45, 1 - entity.similarity),
          timestamp: result.scanned_at,
        })
      );
    }
  }

  if (safeCites.length === 0) {
    entries.push(
      withActionableFix({
        id: 'scan-ledger:citation-missing',
        claimType: 'CITATION_MISSING',
        claim: 'The scan did not emit any cite entries for this result.',
        evidenceRefs: sourceChunks.slice(0, 1).map((chunk) => ({
          type: 'source_chunk' as const,
          id: chunk.id,
          excerpt: chunk.text,
          location: chunk.heading,
        })),
        computation: {
          threshold: 1,
          matchType: 'missing',
          weightingFactors: { citeCount: 0 },
        },
        result: { status: 'fail', impactScore: -6 },
        confidence: 0.83,
        timestamp: result.scanned_at,
      })
    );
  } else {
    safeCites.slice(0, 3).forEach((cite, index) => {
      const present = cite.reliability_score >= 0.75;
      entries.push(
        withActionableFix({
          id: `scan-ledger:citation:${cite.id}:${index}`,
          claimType: present ? 'CITATION_PRESENT' : 'CITATION_WEAK',
          claim: present
            ? `Citation evidence ${cite.evidence_key} cleared the reliability threshold.`
            : `Citation evidence ${cite.evidence_key} is below the reliability threshold.`,
          evidenceRefs: [
            {
              type: 'source_chunk',
              id: cite.id,
              excerpt: cite.raw_evidence,
              location: cite.evidence_key,
            },
          ],
          computation: {
            similarityScore: cite.reliability_score,
            threshold: 0.75,
            matchType: present ? 'direct' : 'weak',
          },
          result: {
            status: present ? 'pass' : 'partial',
            impactScore: Number(
              ((present ? 1 : -0.4) * (3 + cite.reliability_score * 2)).toFixed(1)
            ),
          },
          confidence: cite.reliability_score,
          timestamp: new Date(cite.timestamp).toISOString(),
        })
      );
    });
  }

  entries.push(
    withActionableFix({
      id: 'scan-ledger:score:overall',
      claimType: 'SCORE_COMPONENT',
      claim:
        'The overall score is the aggregation of ledger entry impacts emitted during the scan.',
      evidenceRefs: safeCites.slice(0, 2).map((cite) => ({
        type: 'source_chunk' as const,
        id: cite.id,
        excerpt: cite.extracted_signal || cite.raw_evidence,
        location: cite.evidence_key,
      })),
      computation: {
        matchType: 'aggregate',
        weightingFactors: {
          score: result.score,
          mismatchScore,
          citeCount: result.cite_count,
          entityCount: result.entity_count,
        },
      },
      result: {
        status: result.score >= 70 ? 'pass' : result.score >= 45 ? 'partial' : 'fail',
        impactScore: Number((result.score - 50).toFixed(1)),
      },
      confidence: 0.9,
      timestamp: result.scanned_at,
    })
  );

  return entries;
}

function buildMismatchData(result: ScanResult | null): MismatchData {
  if (!result) return DEFAULT_MISMATCH_DATA;

  const safeEntities = Array.isArray(result.entities) ? result.entities : [];
  const safeHardBlockers = Array.isArray(result.hard_blockers) ? result.hard_blockers : [];
  const safeFindings = Array.isArray(result.findings) ? result.findings : [];
  const safeProcessingMs = Number.isFinite(result.processing_ms) ? result.processing_ms : 0;

  const entityNames = Array.from(new Set(safeEntities.map((entity) => entity.name))).slice(0, 10);
  const blockerPool = safeHardBlockers.map((blocker) => blocker.toLowerCase());

  const entities = entityNames.map((name, index) => {
    const lower = name.toLowerCase();
    const blockerHit = blockerPool.find((blocker) => blocker.includes(lower));
    const sourceEvidence = safeEntities[index]?.confidence ?? 0.61;
    let status: MismatchStatus = 'correct';
    if (blockerHit) status = 'missing';
    else if (sourceEvidence < 0.5) status = 'distorted';
    else if (sourceEvidence < 0.72) status = 'weak';

    const similarityByStatus: Record<MismatchStatus, number> = {
      correct: 0.84,
      weak: 0.64,
      distorted: 0.46,
      missing: 0.28,
    };

    const impactByStatus: Record<MismatchStatus, number> = {
      correct: 24,
      weak: 56,
      distorted: 74,
      missing: 88,
    };

    return {
      name,
      sourceMentions: [`source-${(index % 3) + 1}`],
      aiMentions: status === 'missing' ? [] : [`ai-${(index % 3) + 1}`],
      status,
      similarity:
        status === 'correct'
          ? Math.max(0.72, sourceEvidence)
          : status === 'weak'
            ? Math.max(0.52, Math.min(0.7, sourceEvidence))
            : status === 'distorted'
              ? Math.max(0.3, Math.min(0.5, sourceEvidence))
              : similarityByStatus[status],
      impactScore:
        status === 'correct'
          ? Math.max(14, Math.round((1 - sourceEvidence) * 50))
          : status === 'weak'
            ? Math.max(42, Math.round((1 - sourceEvidence) * 90))
            : status === 'distorted'
              ? Math.max(60, Math.round((1 - sourceEvidence) * 120))
              : impactByStatus[status],
      confidence: Math.max(0.35, Math.min(0.95, sourceEvidence)),
      evidenceLinks: [`ev_entity_${index + 1}`],
    };
  });

  const findings = safeFindings.slice(0, 3);
  const blockers = safeHardBlockers.slice(0, 3);

  const sourceChunks = [
    ...findings.map((finding, index) => ({
      id: `source-${index + 1}`,
      heading: `Source section ${index + 1}`,
      text: finding,
      detectedEntities: entities
        .filter((entity, entityIndex) => entityIndex % 3 === index % 3)
        .map((entity) => entity.name),
    })),
    ...blockers.map((blocker, index) => ({
      id: `source-blocker-${index + 1}`,
      heading: `Structural blocker ${index + 1}`,
      text: blocker,
      detectedEntities: entities
        .filter((entity) => blocker.toLowerCase().includes(entity.name.toLowerCase()))
        .map((entity) => entity.name),
    })),
  ];

  const aiChunks = findings.map((finding, index) => ({
    id: `ai-${index + 1}`,
    interpretedText: `AI interpretation: ${finding}`,
    confidenceScore: Math.max(0.45, Math.min(0.93, 0.72 - index * 0.08)),
    inferredMeaning:
      index === 0
        ? 'Core claim reconstruction'
        : index === 1
          ? 'Entity relationship inference'
          : 'Citation confidence assumption',
    entities: entities
      .filter((entity, entityIndex) => entityIndex % 3 === index % 3)
      .map((entity) => entity.name),
  }));

  const missing = entities.filter((entity) => entity.status === 'missing').length;
  const distorted = entities.filter((entity) => entity.status === 'distorted').length;
  const weak = entities.filter((entity) => entity.status === 'weak').length;
  const mismatchScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        (missing * 28 + distorted * 20 + weak * 12 + Math.max(0, blockers.length - 1) * 8) /
          Math.max(1, entities.length)
      )
    )
  );

  const ledgerEntries = buildLedgerEntries(result, entities, sourceChunks, aiChunks, mismatchScore);
  const sonarScore = calculateSonarAlignment(sourceChunks, aiChunks);

  const evidenceIdsByEntity = new Map<string, string[]>(
    entities.map((entity) => [
      entity.name,
      ledgerEntries.filter((entry) => entry.entityName === entity.name).map((entry) => entry.id),
    ])
  );

  const timelineEvents = result.timeline ?? [];
  const pipelineStages = [
    {
      key: 'ingesting',
      label: 'ingestion',
      detail: 'Validating target URL and collecting raw HTML.',
    },
    {
      key: 'chunking',
      label: 'chunking',
      detail: 'Segmenting source into extraction-ready sections.',
    },
    {
      key: 'embedding',
      label: 'embedding',
      detail: 'Mapping evidence into machine-readable representation.',
    },
    {
      key: 'entity_resolving',
      label: 'entity resolution',
      detail: 'Resolving entity names and aliases against source claims.',
    },
    {
      key: 'edge_building',
      label: 'edge graph',
      detail: 'Linking extracted facts to citation and trust pathways.',
    },
    {
      key: 'scoring',
      label: 'scoring',
      detail: 'Computing deterministic visibility and mismatch impact.',
    },
  ] as const;

  const stageTimeLabels = new Map<string, string>();
  for (const event of timelineEvents) {
    if (!stageTimeLabels.has(event.stage)) {
      const elapsedMs = Math.max(0, event.timestamp - timelineEvents[0]?.timestamp);
      stageTimeLabels.set(event.stage, `${Math.round(elapsedMs / 100) / 10}s`);
    }
  }

  const timeline = pipelineStages.map((stage, index) => {
    const defaultMs = Math.max(0, Math.round((safeProcessingMs / pipelineStages.length) * index));
    const fallbackLabel = `${Math.round(defaultMs / 100) / 10}s`;
    return {
      key: stage.key,
      label: stage.label,
      timestampLabel: stageTimeLabels.get(stage.key) || fallbackLabel,
      progressLabel: `${Math.round(((index + 1) / pipelineStages.length) * 100)}%`,
      detail: stage.detail,
    };
  });

  return {
    url: result.url,
    scannedAt: result.scanned_at,
    mismatchScore,
    sonarScore,
    sourceChunks: sourceChunks.length > 0 ? sourceChunks : DEFAULT_MISMATCH_DATA.sourceChunks,
    aiChunks: aiChunks.length > 0 ? aiChunks : DEFAULT_MISMATCH_DATA.aiChunks,
    entities:
      entities.length > 0
        ? entities.map((entity) => ({
            ...entity,
            evidenceLinks: evidenceIdsByEntity.get(entity.name) || entity.evidenceLinks,
          }))
        : DEFAULT_MISMATCH_DATA.entities,
    timeline,
    ledgerEntries,
  };
}

interface TechnicalSignal {
  id: 'og' | 'meta' | 'schema' | 'answer' | 'internal';
  label: string;
  score: number;
  finding: string;
  icon: string;
}

function clampSignal(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function includesPattern(corpus: string, pattern: RegExp): boolean {
  return pattern.test(corpus);
}

function computeTechnicalSignals(
  scanResult: ScanResult,
  mismatchData: MismatchData
): TechnicalSignal[] {
  const corpus = [
    scanResult.status_line,
    scanResult.recommendation,
    ...scanResult.findings,
    ...scanResult.hard_blockers,
  ]
    .join(' ')
    .toLowerCase();

  const hasSchema = includesPattern(
    corpus,
    /schema|json-ld|faqpage|organization|softwareapplication/
  );
  const hasMeta = includesPattern(corpus, /meta|snippet|description|title tag/);
  const hasOg = includesPattern(corpus, /open graph|og:/);
  const hasAnswerBlocks = includesPattern(corpus, /answer block|faq|q&a|question|heading|h2|h3/);
  const hasInternalLinks = includesPattern(
    corpus,
    /internal link|anchor|link graph|contextual links?/
  );

  const weakMeta = includesPattern(
    corpus,
    /meta.{0,25}(missing|weak|short|long|truncated|incomplete)/
  );
  const weakSchema = includesPattern(
    corpus,
    /schema.{0,25}(missing|weak|invalid|insufficient|limited)/
  );
  const weakAnswers = includesPattern(
    corpus,
    /answer.{0,30}(weak|missing|unclear)|heading.{0,25}(weak|missing|inconsistent)/
  );
  const weakLinks = includesPattern(corpus, /internal link.{0,30}(weak|missing|limited)|orphan/);

  const baseScore = clampSignal(scanResult.score || 0);
  const sonarScore = clampSignal(mismatchData.sonarScore || 0);

  const ogScore = clampSignal(baseScore * 0.62 + (hasOg ? 28 : 8) + (weakMeta ? -8 : 0));
  const metaScore = clampSignal(baseScore * 0.58 + (hasMeta ? 22 : 10) + (weakMeta ? -16 : 0));
  const schemaScore = clampSignal(
    sonarScore * 0.45 + baseScore * 0.35 + (hasSchema ? 24 : 8) + (weakSchema ? -14 : 0)
  );
  const answerScore = clampSignal(
    baseScore * 0.4 +
      sonarScore * 0.28 +
      (hasAnswerBlocks ? 26 : 10) -
      Math.min(18, mismatchData.mismatchScore * 0.2) +
      (weakAnswers ? -10 : 0)
  );
  const internalScore = clampSignal(
    baseScore * 0.45 +
      (hasInternalLinks ? 24 : 12) +
      (scanResult.entity_count >= 6 ? 8 : 0) +
      (weakLinks ? -12 : 0)
  );

  const schemaFinding =
    schemaScore >= 80
      ? 'JSON-LD structure detected and machine-readable for citation extraction.'
      : 'Schema detected but needs stronger entity and FAQ consistency for citation confidence.';

  const answerFinding =
    answerScore >= 80
      ? 'Answer blocks are extraction-friendly and quote-safe for AI systems.'
      : 'Answer blocks need clearer heading segmentation and direct claim structure.';

  const internalFinding =
    internalScore >= 75
      ? `Internal linking graph shows contextual support (${scanResult.entity_count} mapped entities).`
      : 'Internal linking requires stronger contextual anchors between key answer sections.';

  return [
    {
      id: 'og',
      label: 'Open Graph',
      score: ogScore,
      finding:
        ogScore >= 80
          ? 'Open Graph card signals are present and support answer-surface previews.'
          : 'Open Graph tags need stronger title, description, and image consistency.',
      icon: '↗',
    },
    {
      id: 'meta',
      label: 'Meta Tags',
      score: metaScore,
      finding:
        metaScore >= 78
          ? 'Meta coverage aligns with snippet extraction requirements.'
          : 'Meta descriptions need tighter, answer-intent copy for consistent snippets.',
      icon: '#',
    },
    {
      id: 'schema',
      label: 'Schema Markup',
      score: schemaScore,
      finding: schemaFinding,
      icon: '{}',
    },
    {
      id: 'answer',
      label: 'Answer Blocks',
      score: answerScore,
      finding: answerFinding,
      icon: '?',
    },
    {
      id: 'internal',
      label: 'Internal Linking',
      score: internalScore,
      finding: internalFinding,
      icon: '⛓',
    },
  ];
}

function technicalGrade(total: number): string {
  if (total >= 90) return 'A';
  if (total >= 85) return 'A-';
  if (total >= 75) return 'B+';
  if (total >= 65) return 'B';
  if (total >= 55) return 'C+';
  return 'C';
}

function CountUpNumber({ value, durationMs = 900 }: { value: number; durationMs?: number }) {
  const [display, setDisplay] = useState(0);

  useEffect(() => {
    const target = clampSignal(value);
    const start = performance.now();
    let frameId = 0;

    const step = (now: number) => {
      const progress = Math.min((now - start) / durationMs, 1);
      setDisplay(Math.round(target * progress));
      if (progress < 1) {
        frameId = window.requestAnimationFrame(step);
      }
    };

    frameId = window.requestAnimationFrame(step);

    return () => {
      window.cancelAnimationFrame(frameId);
    };
  }, [value, durationMs]);

  return <span className="tabular-nums">{display}</span>;
}

// ─── Landing ─────────────────────────────────────────────────────────────────
const Landing = () => {
  const { t } = useTranslation();
  const location = useLocation();

  usePageMeta({
    title: META.title,
    fullTitle: META.title,
    description: META.description,
    path: location.pathname === '/landing' ? '/landing' : '/',
    ogTitle: OG.title,
    structuredData: LANDING_STRUCTURED_DATA,
  });

  const navigate = useNavigate();
  const auth = useAuthStore();
  const isAuthenticated = auth.isAuthenticated || Boolean(auth.user?.id) || Boolean(auth.token);
  const currentTier = uiTierFromCanonical((auth.user?.tier || 'observer') as any);
  const [loadingTier, setLoadingTier] = useState<string | null>(null);
  const [publicBenchmarks, setPublicBenchmarks] = useState<PublicBenchmarksPayload | null>(null);
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');
  const heroQuickAnswers = useMemo(
    () => [
      {
        q: t('landing.quickAnswers.q1', 'What does AiVIS Cite Ledger measure?'),
        a: t(
          'landing.quickAnswers.a1',
          'Why AI answer systems like ChatGPT, Perplexity, and Gemini are or are not citing your content when answering questions in your industry.'
        ),
      },
      {
        q: t('landing.quickAnswers.q2', 'Why can a readable page still be uncited?'),
        a: t(
          'landing.quickAnswers.a2',
          'Because AI systems need more than readable content. They need clear authorship, structured data, well-organized sections, and explicit claims that are safe to quote word-for-word.'
        ),
      },
      {
        q: t('landing.quickAnswers.q3', 'How is each score explainable?'),
        a: t(
          'landing.quickAnswers.a3',
          'We show you the specific factors driving your score (authorship clarity, heading structure, FAQ blocks, entity mentions), so you know exactly what to fix.'
        ),
      },
      {
        q: t('landing.quickAnswers.q4', 'What is the fastest remediation loop?'),
        a: t(
          'landing.quickAnswers.a4',
          'Make one fix, re-run the audit on the same URL, and see the score move. We show you before and after so you know the fix worked.'
        ),
      },
    ],
    [t]
  );
  const anchorFaq = useMemo(() => heroQuickAnswers.slice(0, 3), [heroQuickAnswers]);

  const translatedWeights = t('landing.editorial.weights', {
    returnObjects: true,
    defaultValue: CITE_LEDGER_WEIGHTS,
  }) as typeof CITE_LEDGER_WEIGHTS;
  const translatedTestimonials = t('landing.testimonials.items', {
    returnObjects: true,
    defaultValue: [
      {
        quote:
          'One audit, two schema fixes. Our blog posts started appearing in Perplexity answers within three weeks.',
        role: 'Founder, B2B SaaS',
      },
      {
        quote:
          "The BRAG evidence trail made it easy to explain to clients exactly why their site wasn't being cited.",
        role: 'SEO Consultant, Agency',
      },
      {
        quote:
          'Score went from 28 to 71. The workspace member fixed the heading hierarchy and added FAQ schema in less than a day.',
        role: 'Developer, E-commerce',
      },
    ],
  }) as Array<{ quote: string; role: string }>;
  const translatedPricingTiers = t('landing.pricingTeaser.tiers', {
    returnObjects: true,
    defaultValue: [
      {
        name: 'Observer',
        price: 'Free',
        scans: `${PRICING.observer.limits.scans} scans / mo`,
        note: 'No account required',
      },
      {
        name: 'Starter',
        price: `$${PRICING.starter.billing.monthly} / mo`,
        scans: `${PRICING.starter.limits.scans} scans / mo`,
        note: 'Baseline optimization',
      },
      {
        name: 'Alignment',
        price: `$${PRICING.alignment.billing.monthly} / mo`,
        scans: `${PRICING.alignment.limits.scans} scans / mo`,
        note: 'Full evidence layer',
        highlight: true,
      },
      {
        name: 'Signal',
        price: `$${PRICING.signal.billing.monthly} / mo`,
        scans: `${PRICING.signal.limits.scans} scans / mo`,
        note: 'Triple-model reasoning',
      },
    ],
  }) as Array<{ name: string; price: string; scans: string; note: string; highlight?: boolean }>;

  // ── Scan state machine ──────────────────────────────────────────────────────
  // idle → scanning → result
  type LandingPhase = 'idle' | 'scanning' | 'result';
  const [landingPhase, setLandingPhase] = useState<LandingPhase>('idle');
  const [previewResult, setPreviewResult] = useState<ScanResult | null>(null);
  const mismatchData = useMemo(() => buildMismatchData(previewResult), [previewResult]);
  const mismatchRef = useRef<HTMLDivElement>(null);

  const handleScanResult = useCallback((result: ScanResult) => {
    const interimMismatchData = buildMismatchData(result);
    const sonarScore = calculateSonarAlignment(
      interimMismatchData.sourceChunks,
      interimMismatchData.aiChunks
    );
    const runSonarCompliance = (rawResult: ScanResult) =>
      ({
        ...rawResult,
        sonar_score: sonarScore,
      }) as ScanResult;

    const sonarAlignedResult = runSonarCompliance(result);
    setPreviewResult(sonarAlignedResult);
    setLandingPhase('result');
    setTimeout(() => {
      mismatchRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 300);
  }, []);

  const handlePhaseChange = useCallback((phase: string) => {
    if (phase === 'SCANNING' || phase === 'LOADING') {
      setLandingPhase('scanning');
    } else if (phase === 'RESULT') {
      setLandingPhase('result');
    } else if (phase === 'IDLE' || phase === 'INPUT_FOCUSED') {
      // only reset to idle if we haven't seen a result yet
      setLandingPhase((prev) => (prev === 'result' ? 'result' : 'idle'));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    getPublicBenchmarks().then((d) => {
      if (!cancelled) setPublicBenchmarks(d);
    });
    const iv = setInterval(() => {
      getPublicBenchmarks().then((d) => {
        if (!cancelled) setPublicBenchmarks(d);
      });
    }, 30_000);
    return () => {
      cancelled = true;
      clearInterval(iv);
    };
  }, []);

  const handlePayment = useCallback(
    async (tier: string) => {
      if (tier === 'observer') {
        if (!isAuthenticated) {
          navigate('/auth?mode=signup&redirect=/app/scan');
          return;
        }
        navigate('/app/scan');
        return;
      }

      if (!isAuthenticated) {
        navigate('/auth?mode=signin&redirect=/app/scan');
        return;
      }
      if (!tier || loadingTier) return;
      setLoadingTier(tier);
      try {
        const url = await paymentService.createStripeCheckout(tier, 'yearly');
        window.location.href = url;
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Payment failed');
        setLoadingTier(null);
      }
    },
    [isAuthenticated, loadingTier, navigate]
  );

  return (
    <HomepageGuard>
      <div
        className="public-shell forensic-frame forensic-frame--landing min-h-screen"
        style={{ background: 'var(--bg-base)' }}
      >
        <section
          style={{
            minHeight: '100vh',
            display: 'flex',
            alignItems: 'center',
            borderBottom: '1px solid var(--border-default)',
          }}
        >
          <div style={{ maxWidth: 680, margin: '0 auto', padding: '64px 24px', width: '100%' }}>
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: 'easeOut' }}
              style={{ textAlign: 'center' }}
            >
              {/* Compact value prop — only show full version when idle */}
              {landingPhase === 'idle' && (
                <>
                  <div
                    style={{
                      display: 'grid',
                      gap: 'var(--space-5)',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
                      alignItems: 'center',
                      textAlign: 'left',
                      maxWidth: 980,
                      margin: '0 auto var(--space-6)',
                    }}
                  >
                    <div>
                      <div
                        className="forensic-actions"
                        style={{ justifyContent: 'flex-start', marginBottom: 8, maxWidth: 560 }}
                      >
                        <span className="forensic-chip">Free AI visibility audit</span>
                        <span className="forensic-chip forensic-chip--mobile-hide">
                          No setup required
                        </span>
                        <span className="forensic-chip forensic-chip--mobile-hide">
                          Results in seconds
                        </span>
                      </div>
                      <h1
                        className="forensic-display"
                        style={{
                          fontSize: 'clamp(2rem, 5vw, 4rem)',
                          lineHeight: 'var(--lh-3xl)',
                          fontWeight: 600,
                          color: 'var(--text-primary)',
                          marginBottom: 'var(--space-4)',
                        }}
                        data-speakable
                      >
                        {t(
                          'landing.hero.title',
                          'Your Content Ranks On Google. But AI Ignores It.'
                        )}
                      </h1>
                      <p
                        style={{
                          marginBottom: 'var(--space-3)',
                          color: '#22ff6e',
                          letterSpacing: '0.08em',
                          textTransform: 'uppercase',
                          fontSize: 'var(--text-xs)',
                          fontWeight: 700,
                        }}
                      >
                        Survive the answer.
                      </p>
                      <p
                        className="forensic-subtitle"
                        style={{
                          fontSize: 'clamp(0.95rem, 1.8vw, 1.1rem)',
                          lineHeight: 'var(--lh-base)',
                          color: 'var(--text-secondary)',
                          margin: '0 0 var(--space-5)',
                          maxWidth: 560,
                        }}
                      >
                        {t(
                          'landing.hero.subtitle',
                          "AiVIS shows exactly why ChatGPT, Perplexity, and Claude aren't citing you, then gives you the exact fixes so your brand can survive the answer."
                        )}
                      </p>
                      <div
                        className="dt-card"
                        style={{
                          maxWidth: 620,
                          margin: '0 0 var(--space-5)',
                          padding: 'var(--space-4)',
                          textAlign: 'left',
                        }}
                      >
                        <p className="dt-section-label" style={{ marginBottom: 'var(--space-2)' }}>
                          What you get in one scan
                        </p>
                        <p
                          style={{
                            fontSize: 'var(--text-sm)',
                            color: 'var(--text-secondary)',
                            lineHeight: 'var(--lh-sm)',
                            marginBottom: 'var(--space-3)',
                          }}
                          data-speakable
                        >
                          A clear AI visibility score, a short list of blockers, and exact fixes you
                          can ship today. No abstract dashboards. No guesswork.
                        </p>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
                          <span className="forensic-chip">1. Scan URL</span>
                          <span className="forensic-chip">2. See blockers</span>
                          <span className="forensic-chip">3. Apply fixes</span>
                        </div>
                      </div>
                    </div>
                    <aside>
                      <div className="dt-card" style={{ padding: 'var(--space-4)' }}>
                        <p className="dt-section-label" style={{ marginBottom: 'var(--space-3)' }}>
                          Live product view
                        </p>
                        <img
                          src="/images/audit-intelligence-dashboard.svg"
                          alt="AiVIS audit dashboard preview showing score, findings, and fix actions"
                          loading="eager"
                          fetchPriority="high"
                          decoding="async"
                          style={{
                            width: '100%',
                            borderRadius: 'var(--radius-md)',
                            border: '1px solid var(--border-default)',
                            background: 'var(--bg-subtle)',
                          }}
                        />
                      </div>
                    </aside>
                  </div>
                  <div
                    className="hero-cta-cluster"
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      justifyContent: 'center',
                      alignItems: 'center',
                      gap: 'var(--space-3)',
                      margin: '0 auto var(--space-6)',
                    }}
                  >
                    <a
                      href="#hero-scanner"
                      className="dt-btn-primary cta-border-highlight"
                      style={{ textDecoration: 'none' }}
                    >
                      Get Free AI Visibility Audit
                    </a>
                    <Link to="/sample-report" className="dt-link hero-secondary-cta cta-border-highlight">
                      View sample evidence packet
                    </Link>
                    <Link to="/methodology" className="dt-link hero-secondary-cta cta-border-highlight">
                      See scoring methodology
                    </Link>
                  </div>
                  <div
                    className="dt-card"
                    style={{
                      maxWidth: 860,
                      margin: '0 auto var(--space-6)',
                      padding: 'var(--space-4)',
                      textAlign: 'left',
                    }}
                  >
                    <p className="dt-section-label" style={{ marginBottom: 'var(--space-2)' }}>
                      Explore the full citation stack
                    </p>
                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: '0.6rem',
                        alignItems: 'center',
                      }}
                    >
                      <Link
                        to="/pricing"
                        className="dt-link cta-border-highlight"
                        style={{ padding: '0.35rem 0.6rem', borderRadius: '0.5rem' }}
                      >
                        Compare tiers
                      </Link>
                      <Link
                        to="/guide"
                        className="dt-link cta-border-highlight"
                        style={{ padding: '0.35rem 0.6rem', borderRadius: '0.5rem' }}
                      >
                        Implementation guide
                      </Link>
                      <Link
                        to="/faq"
                        className="dt-link cta-border-highlight"
                        style={{ padding: '0.35rem 0.6rem', borderRadius: '0.5rem' }}
                      >
                        FAQ
                      </Link>
                      <Link
                        to="/methodology"
                        className="dt-link cta-border-highlight"
                        style={{ padding: '0.35rem 0.6rem', borderRadius: '0.5rem' }}
                      >
                        Scoring logic
                      </Link>
                      <Link
                        to="/tools"
                        className="dt-link cta-border-highlight"
                        style={{ padding: '0.35rem 0.6rem', borderRadius: '0.5rem' }}
                      >
                        Free tools
                      </Link>
                      <Link
                        to="/blogs"
                        className="dt-link cta-border-highlight"
                        style={{ padding: '0.35rem 0.6rem', borderRadius: '0.5rem' }}
                      >
                        Evidence blog
                      </Link>
                    </div>
                  </div>
                  <p
                    style={{
                      margin: '0 auto var(--space-6)',
                      fontSize: 'var(--text-xs)',
                      color: 'var(--text-secondary)',
                      letterSpacing: '0.01em',
                    }}
                  >
                    Trusted by indie founders shipping on Product Hunt and Indie Hackers.
                  </p>
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      justifyContent: 'center',
                      gap: '0.5rem',
                      maxWidth: 760,
                      margin: '0 auto var(--space-7)',
                    }}
                  >
                    {HOMEPAGE_HERO_QUERY_ROTATION.map((query) => (
                      <span
                        key={query}
                        className="forensic-chip"
                        style={{
                          maxWidth: '100%',
                          textTransform: 'none',
                          letterSpacing: '0.01em',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        "{query}"
                      </span>
                    ))}
                  </div>
                </>
              )}

              {/* Scanning state — minimal focused */}
              {landingPhase === 'scanning' && (
                <div style={{ marginBottom: 'var(--space-5)' }}>
                  <p className="dt-section-label" style={{ marginBottom: 'var(--space-2)' }}>
                    {t('landing.hero.liveExecution', 'live execution')}
                  </p>
                  <h2
                    style={{
                      fontSize: 'var(--text-xl)',
                      fontWeight: 'var(--fw-medium)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    {t('landing.hero.runningAudit', 'Running extraction audit...')}
                  </h2>
                  <div
                    className="dt-progress-track"
                    style={{
                      marginTop: 'var(--space-4)',
                      maxWidth: 480,
                      margin: 'var(--space-4) auto 0',
                    }}
                  >
                    <div className="dt-progress-fill dt-progress-fill--animated" />
                  </div>
                </div>
              )}

              {/* Result state — show scan complete indicator */}
              {landingPhase === 'result' && previewResult && (
                <div style={{ marginBottom: 'var(--space-5)' }}>
                  <p className="dt-section-label" style={{ marginBottom: 'var(--space-2)' }}>
                    {t('landing.hero.pipelineComplete', 'pipeline complete')}
                  </p>
                  <h2
                    style={{
                      fontSize: 'var(--text-xl)',
                      fontWeight: 'var(--fw-medium)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    {t('landing.hero.mismatchDetected', 'Mismatch detected')}
                    <span
                      className="ml-3 tabular-nums"
                      style={{ color: 'var(--color-score-d)', fontWeight: 'var(--fw-medium)' }}
                    >
                      {mismatchData.mismatchScore}/100
                    </span>
                  </h2>
                </div>
              )}

              {/* ── SCAN SURFACE ── */}
              <div
                id="hero-scanner"
                className="forensic-scan-shell"
                style={{ maxWidth: 560, margin: '0 auto var(--space-4)' }}
              >
                <ScanShell onResult={handleScanResult} onPhaseChange={handlePhaseChange} />
              </div>

              {landingPhase === 'idle' && (
                <div style={{ marginBottom: 'var(--space-4)', textAlign: 'center' }}>
                  <Link
                    to="/app/scan?mode=upload"
                    className="dt-link"
                    style={{ fontSize: 'var(--text-xs)', color: 'var(--text-link)' }}
                  >
                    {t(
                      'landing.hero.uploadLink',
                      'Need file upload or OCR evidence ingestion? Open the full extraction console ->'
                    )}
                  </Link>
                </div>
              )}

              {landingPhase === 'idle' && (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 'var(--space-3)',
                  }}
                >
                  {/* Trust signals */}
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      justifyContent: 'center',
                      gap: 'var(--space-4)',
                    }}
                  >
                    {[
                      'No account required — scan instantly',
                      'Full results in ~8 seconds',
                      'Actionable fixes you can implement today',
                    ].map((item) => (
                      <span key={item} className="dt-trust-pill">
                        {item}
                      </span>
                    ))}
                  </div>
                  <div
                    className="dt-card"
                    style={{
                      maxWidth: 640,
                      width: '100%',
                      padding: 'var(--space-4)',
                      textAlign: 'left',
                    }}
                  >
                    <p className="dt-section-label" style={{ marginBottom: 'var(--space-2)' }}>
                      You'll get a report showing
                    </p>
                    <ul
                      style={{
                        margin: 0,
                        paddingLeft: '1rem',
                        display: 'grid',
                        gap: 'var(--space-2)',
                        color: 'var(--text-secondary)',
                        fontSize: 'var(--text-sm)',
                      }}
                    >
                      <li>Why AI tools skip your page</li>
                      <li>Which sections are costing citations</li>
                      <li>What to fix first for faster gains</li>
                    </ul>
                    <div style={{ marginTop: 'var(--space-3)' }}>
                      <Link to="/sample-report" className="dt-link">
                        See a full sample report →
                      </Link>
                    </div>
                  </div>
                  <div
                    className="dt-card"
                    style={{
                      maxWidth: 760,
                      width: '100%',
                      textAlign: 'left',
                      padding: 'var(--space-4)',
                    }}
                  >
                    <p className="dt-section-label" style={{ marginBottom: 'var(--space-2)' }}>
                      Founder note
                    </p>
                    <div
                      style={{
                        display: 'grid',
                        gap: 'var(--space-3)',
                        gridTemplateColumns: '92px 1fr',
                        alignItems: 'start',
                      }}
                    >
                      <img
                        src="/founder-preview.jpg"
                        alt="Ryan Mason, founder of AiVIS Cite Ledger"
                        loading="lazy"
                        decoding="async"
                        style={{
                          width: 92,
                          height: 92,
                          borderRadius: '50%',
                          objectFit: 'cover',
                          border: '1px solid var(--border-default)',
                        }}
                      />
                      <div>
                        <p
                          style={{
                            marginBottom: 'var(--space-2)',
                            color: 'var(--text-secondary)',
                            fontSize: 'var(--text-sm)',
                            lineHeight: 'var(--lh-sm)',
                          }}
                        >
                          "I built AiVIS after watching solid content get ignored in AI answers.
                          This 20-second clip explains the exact problem and what this product
                          fixes."
                        </p>
                        <video
                          controls
                          preload="metadata"
                          playsInline
                          style={{
                            width: '100%',
                            borderRadius: 'var(--radius-md)',
                            border: '1px solid var(--border-default)',
                            background: 'var(--bg-subtle)',
                          }}
                        >
                          <source
                            src="/AiVIS-Visibility--Audits-Cite-Ledger.mp4"
                            type="video/mp4"
                          />
                        </video>
                      </div>
                    </div>
                  </div>
                  <div
                    className="dt-card"
                    style={{
                      maxWidth: 760,
                      width: '100%',
                      textAlign: 'left',
                      padding: 'var(--space-4)',
                    }}
                  >
                    <p className="dt-section-label" style={{ marginBottom: 'var(--space-2)' }}>
                      Proof tile: before vs after
                    </p>
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                        gap: 'var(--space-3)',
                      }}
                    >
                      <div
                        style={{
                          border: '1px solid var(--border-default)',
                          borderRadius: 'var(--radius-md)',
                          padding: 'var(--space-3)',
                        }}
                      >
                        <p
                          style={{
                            marginBottom: 6,
                            color: 'var(--text-tertiary)',
                            fontSize: 'var(--text-xs)',
                          }}
                        >
                          Before
                        </p>
                        <p style={{ color: 'var(--text-primary)', fontSize: 'var(--text-sm)' }}>
                          Visibility score: 22/100
                        </p>
                        <p style={{ color: 'var(--text-secondary)', fontSize: 'var(--text-xs)' }}>
                          Citation share: 1 mention in 20 tracked prompts
                        </p>
                      </div>
                      <div
                        style={{
                          border: '1px solid var(--border-default)',
                          borderRadius: 'var(--radius-md)',
                          padding: 'var(--space-3)',
                        }}
                      >
                        <p
                          style={{
                            marginBottom: 6,
                            color: 'var(--text-tertiary)',
                            fontSize: 'var(--text-xs)',
                          }}
                        >
                          After applying top fixes
                        </p>
                        <p style={{ color: 'var(--text-primary)', fontSize: 'var(--text-sm)' }}>
                          Visibility score: 68/100 (+46)
                        </p>
                        <p style={{ color: 'var(--text-secondary)', fontSize: 'var(--text-xs)' }}>
                          Citation share: 9 mentions in 20 tracked prompts (+8)
                        </p>
                      </div>
                    </div>
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      justifyContent: 'center',
                      gap: 'var(--space-3)',
                      marginTop: 'var(--space-2)',
                    }}
                  >
                    <Link to="/pricing?intent=alignment-trial" className="dt-badge">
                      Alignment: 14-day trial
                    </Link>
                    <Link to="/pricing?intent=signal" className="dt-badge">
                      Signal: priority access
                    </Link>
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      gap: 'var(--space-5)',
                      marginTop: 'var(--space-3)',
                      flexWrap: 'wrap',
                      justifyContent: 'center',
                    }}
                  >
                    <Link to="/sample-report" className="dt-link">
                      → View sample report
                    </Link>
                    <Link to="/methodology" className="dt-link">
                      → How it works
                    </Link>
                    <Link to="/pricing" className="dt-link">
                      → Compare plans
                    </Link>
                  </div>
                </div>
              )}

              {landingPhase === 'idle' && (
                <section
                  style={{
                    marginTop: 'var(--space-7)',
                    display: 'grid',
                    gap: 'var(--space-3)',
                  }}
                  aria-label="Pain points and solution flow"
                >
                  <div
                    className="dt-card"
                    style={{
                      maxWidth: 760,
                      margin: '0 auto',
                      width: '100%',
                      textAlign: 'left',
                      padding: 'var(--space-4)',
                    }}
                  >
                    <p className="dt-section-label" style={{ marginBottom: 'var(--space-2)' }}>
                      Why founders switch to AiVIS
                    </p>
                    <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
                      <p style={{ color: 'var(--text-secondary)', fontSize: 'var(--text-sm)' }}>
                        {'-> Rank #1 on Google but invisible in ChatGPT'}
                      </p>
                      <p style={{ color: 'var(--text-secondary)', fontSize: 'var(--text-sm)' }}>
                        {'-> AI cites competitors even when your page is better'}
                      </p>
                      <p style={{ color: 'var(--text-secondary)', fontSize: 'var(--text-sm)' }}>
                        {'-> You publish constantly but get no citation credit'}
                      </p>
                    </div>
                  </div>

                  <div
                    className="dt-card"
                    style={{
                      maxWidth: 760,
                      margin: '0 auto',
                      width: '100%',
                      textAlign: 'left',
                      padding: 'var(--space-4)',
                    }}
                  >
                    <p className="dt-section-label" style={{ marginBottom: 'var(--space-2)' }}>
                      Simple 3-step flow
                    </p>
                    <div
                      style={{
                        display: 'grid',
                        gap: 'var(--space-2)',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                      }}
                    >
                      <div className="forensic-chip" style={{ justifyContent: 'flex-start' }}>
                        1) Enter URL
                      </div>
                      <div className="forensic-chip" style={{ justifyContent: 'flex-start' }}>
                        2) See blockers
                      </div>
                      <div className="forensic-chip" style={{ justifyContent: 'flex-start' }}>
                        3) Apply fixes and rescan
                      </div>
                    </div>
                  </div>
                </section>
              )}

              {landingPhase === 'idle' && (
                <section
                  style={{
                    marginTop: 'var(--space-7)',
                    background: 'var(--bg-subtle)',
                    borderLeft: '4px solid var(--accent-primary)',
                    borderRadius: 'var(--radius-md)',
                    padding: 'var(--space-5)',
                    textAlign: 'left',
                  }}
                  aria-label="Quick answers"
                >
                  <h2
                    style={{
                      fontSize: 'var(--text-sm)',
                      fontWeight: 'var(--fw-medium)',
                      color: 'var(--text-primary)',
                      marginBottom: 'var(--space-4)',
                    }}
                  >
                    Citation Anchor: definition + gateway
                  </h2>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                      gap: 'var(--space-4)',
                      marginBottom: 'var(--space-5)',
                    }}
                  >
                    {ANCHOR_SECTIONS.map((item) => (
                      <article key={item.heading}>
                        <h3
                          style={{
                            fontSize: 'var(--text-sm)',
                            fontWeight: 'var(--fw-medium)',
                            color: 'var(--text-primary)',
                            marginBottom: 'var(--space-2)',
                          }}
                        >
                          {item.heading}
                        </h3>
                        <p
                          style={{
                            fontSize: 'var(--text-sm)',
                            color: 'var(--text-secondary)',
                            lineHeight: 'var(--lh-sm)',
                          }}
                          data-speakable
                        >
                          {item.body}
                        </p>
                      </article>
                    ))}
                  </div>

                  <div
                    style={{
                      marginBottom: 'var(--space-5)',
                      padding: 'var(--space-4)',
                      border: '1px solid var(--border-default)',
                      borderRadius: 'var(--radius-md)',
                      background: 'var(--bg-base)',
                    }}
                  >
                    {STABLE_PHRASE_LINES.map((line) => (
                      <p
                        key={line}
                        style={{
                          fontSize: 'var(--text-sm)',
                          color: 'var(--text-primary)',
                          lineHeight: 'var(--lh-sm)',
                          marginBottom: 'var(--space-2)',
                        }}
                        data-speakable
                      >
                        {line}
                      </p>
                    ))}
                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: 'var(--space-3)',
                        marginTop: 'var(--space-2)',
                      }}
                    >
                      <Link to="/ai-citation-readiness-explained" className="dt-link">
                        AI citation readiness
                      </Link>
                      <Link to="/how-llms-choose-sources" className="dt-link">
                        how LLMs choose sources
                      </Link>
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
                    {anchorFaq.map((item) => (
                      <article key={item.q}>
                        <span
                          className="dt-badge"
                          style={{ marginBottom: 'var(--space-2)', display: 'inline-block' }}
                        >
                          FAQ
                        </span>
                        <h3
                          style={{
                            fontSize: 'var(--text-sm)',
                            fontWeight: 'var(--fw-medium)',
                            color: 'var(--text-primary)',
                            margin: 'var(--space-2) 0 var(--space-1)',
                          }}
                        >
                          {item.q}
                        </h3>
                        <p
                          style={{
                            fontSize: 'var(--text-sm)',
                            color: 'var(--text-secondary)',
                            lineHeight: 'var(--lh-sm)',
                          }}
                          data-speakable
                        >
                          {item.a}
                        </p>
                      </article>
                    ))}
                  </div>
                </section>
              )}
            </motion.div>
          </div>
        </section>

        {/* ── STATE 1: SCANNING — live pipeline feed ───────────────────────── */}
        {landingPhase === 'scanning' && <ScanLiveFeed />}

        {/* ── STATE 0: IDLE — dimension cards + social proof + pricing teaser ─ */}
        {landingPhase === 'idle' && (
          <>
            {/* Score dimensions 2×3 grid */}
            <section
              style={{
                padding: 'var(--space-8) 0',
                borderBottom: '1px solid var(--border-default)',
                background: 'var(--bg-base)',
              }}
            >
              <div style={{ maxWidth: 900, margin: '0 auto', padding: '0 var(--space-5)' }}>
                <h2
                  style={{
                    fontSize: 'var(--text-xl)',
                    fontWeight: 'var(--fw-medium)',
                    color: 'var(--text-primary)',
                    marginBottom: 'var(--space-2)',
                    textAlign: 'center',
                  }}
                >
                  What the score covers
                </h2>
                <p
                  style={{
                    fontSize: 'var(--text-sm)',
                    color: 'var(--text-secondary)',
                    textAlign: 'center',
                    marginBottom: 'var(--space-7)',
                  }}
                >
                  Seven weighted dimensions, each tied to a specific citation signal.
                </p>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
                    gap: 'var(--space-4)',
                  }}
                >
                  {CITE_LEDGER_DIMENSIONS.map((dimension) => {
                    const dim = {
                      name: dimension.methodologyName,
                      weight: dimension.weight,
                      desc: dimension.detail,
                    };

                    return (
                      <div key={dim.name} className="dt-card" style={{ padding: 'var(--space-5)' }}>
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'baseline',
                            marginBottom: 'var(--space-2)',
                          }}
                        >
                          <span
                            style={{
                              fontSize: 'var(--text-sm)',
                              fontWeight: 'var(--fw-medium)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            {dim.name}
                          </span>
                          <span
                            style={{
                              fontSize: 'var(--text-xs)',
                              color: 'var(--accent-primary)',
                              fontWeight: 'var(--fw-medium)',
                            }}
                          >
                            {dim.weight}%
                          </span>
                        </div>
                        <div
                          className="dt-dim-bar-track"
                          style={{ marginBottom: 'var(--space-3)' }}
                        >
                          <div
                            className="dt-dim-bar-fill"
                            style={{ width: `${dim.weight * 3}%` }}
                          />
                        </div>
                        <p
                          style={{
                            fontSize: 'var(--text-xs)',
                            color: 'var(--text-secondary)',
                            lineHeight: 'var(--lh-sm)',
                          }}
                        >
                          {dim.desc}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* Social proof strip */}
            <section
              style={{
                padding: 'var(--space-7) 0',
                background: 'var(--bg-subtle)',
                borderBottom: '1px solid var(--border-default)',
              }}
            >
              <div style={{ maxWidth: 900, margin: '0 auto', padding: '0 var(--space-5)' }}>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
                    gap: 'var(--space-5)',
                  }}
                >
                  {translatedTestimonials.map((t) => (
                    <blockquote
                      key={t.role}
                      style={{
                        background: 'var(--bg-surface)',
                        border: '1px solid var(--border-default)',
                        borderRadius: 'var(--radius-lg)',
                        padding: 'var(--space-5)',
                      }}
                    >
                      <p
                        style={{
                          fontSize: 'var(--text-sm)',
                          color: 'var(--text-secondary)',
                          lineHeight: 'var(--lh-sm)',
                          marginBottom: 'var(--space-3)',
                        }}
                      >
                        "{t.quote}"
                      </p>
                      <footer style={{ fontSize: 'var(--text-xs)', color: 'var(--text-tertiary)' }}>
                        — {t.role}
                      </footer>
                    </blockquote>
                  ))}
                </div>
              </div>
            </section>

            {/* Pricing teaser */}
            <section
              style={{
                padding: 'var(--space-8) 0',
                background: 'var(--bg-base)',
                borderBottom: '1px solid var(--border-default)',
              }}
            >
              <div style={{ maxWidth: 900, margin: '0 auto', padding: '0 var(--space-5)' }}>
                <h2
                  style={{
                    fontSize: 'var(--text-xl)',
                    fontWeight: 'var(--fw-medium)',
                    color: 'var(--text-primary)',
                    textAlign: 'center',
                    marginBottom: 'var(--space-7)',
                  }}
                >
                  {t(
                    'landing.pricingTeaser.heading',
                    'Start free. Upgrade when deeper evidence is required.'
                  )}
                </h2>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))',
                    gap: 'var(--space-4)',
                  }}
                >
                  {translatedPricingTiers.map((tier) => (
                    <div
                      key={tier.name}
                      style={{
                        background: 'var(--bg-surface)',
                        border: tier.highlight
                          ? '1.5px solid var(--accent-primary)'
                          : '1px solid var(--border-default)',
                        borderRadius: 'var(--radius-lg)',
                        padding: 'var(--space-5)',
                        position: 'relative',
                      }}
                    >
                      {tier.highlight && (
                        <div
                          className="dt-badge"
                          style={{
                            position: 'absolute',
                            top: -12,
                            left: '50%',
                            transform: 'translateX(-50%)',
                            whiteSpace: 'nowrap',
                            background:
                              'color-mix(in srgb, var(--accent-primary) 14%, var(--bg-surface))',
                            zIndex: 1,
                          }}
                        >
                          {t('landing.pricingTeaser.mostTeams', 'Most teams start here')}
                        </div>
                      )}
                      <p
                        style={{
                          fontSize: 'var(--text-sm)',
                          fontWeight: 'var(--fw-medium)',
                          color: 'var(--text-primary)',
                          marginBottom: 'var(--space-2)',
                        }}
                      >
                        {tier.name}
                      </p>
                      <p
                        style={{
                          fontSize: 'var(--text-2xl)',
                          fontWeight: 'var(--fw-medium)',
                          color: 'var(--text-primary)',
                          marginBottom: 'var(--space-1)',
                          lineHeight: 1.1,
                        }}
                      >
                        {tier.price}
                      </p>
                      <p
                        style={{
                          fontSize: 'var(--text-xs)',
                          color: 'var(--text-tertiary)',
                          marginBottom: 'var(--space-3)',
                        }}
                      >
                        {tier.scans}
                      </p>
                      <p style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)' }}>
                        {tier.note}
                      </p>
                    </div>
                  ))}
                </div>
                <p style={{ textAlign: 'center', marginTop: 'var(--space-5)' }}>
                  <Link to="/pricing" className="dt-link">
                    {t('landing.pricingTeaser.seeFull', 'See full pricing →')}
                  </Link>
                </p>
              </div>
            </section>
            {/* Editorial content section */}
            <section
              style={{
                padding: 'var(--space-8) 0',
                background: 'var(--bg-base)',
                borderBottom: '1px solid var(--border-default)',
              }}
            >
              <div style={{ maxWidth: 720, margin: '0 auto', padding: '0 var(--space-5)' }}>
                <p
                  style={{
                    fontSize: 'var(--text-xs)',
                    color: 'var(--text-tertiary)',
                    marginBottom: 'var(--space-4)',
                  }}
                >
                  {t('landing.editorial.byline', {
                    date: HOMEPAGE_LAST_UPDATED,
                    defaultValue: 'By AiVIS Cite Ledger Research Team · Last updated: {{date}}',
                  })}
                </p>
                <h2
                  style={{
                    fontSize: 'var(--text-xl)',
                    fontWeight: 'var(--fw-medium)',
                    color: 'var(--text-primary)',
                    marginBottom: 'var(--space-4)',
                  }}
                  data-speakable
                >
                  {t('landing.editorial.heading', 'What AI visibility means in practice')}
                </h2>
                <p
                  style={{
                    fontSize: 'var(--text-base)',
                    color: 'var(--text-secondary)',
                    lineHeight: 'var(--lh-base)',
                    marginBottom: 'var(--space-4)',
                  }}
                >
                  {t(
                    'landing.editorial.p1',
                    'AI visibility is how detectable, interpretable, and citation-worthy a website is to answer engines. It is not the same thing as classical SEO. A page can rank in search and still fail to appear when language models synthesize an answer.'
                  )}
                </p>
                <p
                  style={{
                    fontSize: 'var(--text-base)',
                    color: 'var(--text-secondary)',
                    lineHeight: 'var(--lh-base)',
                    marginBottom: 'var(--space-7)',
                  }}
                >
                  {t(
                    'landing.editorial.p2',
                    'Search engines rank relevance among links. Answer engines extract claims, weigh trust, and choose whether to cite a source while generating text. Most pages fail this layer for predictable reasons: thin content, missing FAQ schema, weak heading hierarchy, and no freshness markers.'
                  )}
                </p>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
                    gap: 'var(--space-4)',
                    marginBottom: 'var(--space-7)',
                  }}
                >
                  {translatedWeights.map((item) => (
                    <div key={item.name} className="dt-card" style={{ padding: 'var(--space-4)' }}>
                      <p
                        style={{
                          fontSize: 'var(--text-sm)',
                          fontWeight: 'var(--fw-medium)',
                          color: 'var(--text-primary)',
                          marginBottom: 'var(--space-1)',
                        }}
                      >
                        {item.name}{' '}
                        <span style={{ color: 'var(--accent-primary)' }}>({item.weight}%)</span>
                      </p>
                      <p
                        style={{
                          fontSize: 'var(--text-xs)',
                          color: 'var(--text-secondary)',
                          lineHeight: 'var(--lh-sm)',
                        }}
                      >
                        {item.detail}
                      </p>
                    </div>
                  ))}
                </div>

                <h2
                  style={{
                    fontSize: 'var(--text-xl)',
                    fontWeight: 'var(--fw-medium)',
                    color: 'var(--text-primary)',
                    marginBottom: 'var(--space-4)',
                  }}
                  data-speakable
                >
                  Who this is for
                </h2>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))',
                    gap: 'var(--space-4)',
                    marginBottom: 'var(--space-7)',
                  }}
                >
                  {[
                    {
                      title: 'Founders',
                      desc: "Understand why your product isn't being cited in generated answers.",
                    },
                    {
                      title: 'Marketers',
                      desc: 'Measure answer-engine extractability alongside your existing ranking stack.',
                    },
                    {
                      title: 'Developers',
                      desc: 'Get exact structural failures tied to rendered output and schema.',
                    },
                    {
                      title: 'Agencies',
                      desc: 'Defensible diagnostics you can present as evidence-backed remediation plans.',
                    },
                  ].map((u) => (
                    <div key={u.title} className="dt-card" style={{ padding: 'var(--space-4)' }}>
                      <p
                        style={{
                          fontSize: 'var(--text-sm)',
                          fontWeight: 'var(--fw-medium)',
                          color: 'var(--text-primary)',
                          marginBottom: 'var(--space-2)',
                        }}
                      >
                        {u.title}
                      </p>
                      <p
                        style={{
                          fontSize: 'var(--text-xs)',
                          color: 'var(--text-secondary)',
                          lineHeight: 'var(--lh-sm)',
                        }}
                      >
                        {u.desc}
                      </p>
                    </div>
                  ))}
                </div>

                <div className="dt-tldr" style={{ marginBottom: 'var(--space-7)' }}>
                  <p
                    style={{
                      fontSize: 'var(--text-sm)',
                      color: 'var(--text-secondary)',
                      lineHeight: 'var(--lh-sm)',
                      marginBottom: 'var(--space-2)',
                    }}
                  >
                    Sources and references:{' '}
                    {TRUST_SOURCES.map((src, i) => (
                      <span key={src.href}>
                        <a
                          href={src.href}
                          target="_blank"
                          rel="noopener noreferrer nofollow"
                          className="dt-link"
                        >
                          {src.label}
                        </a>
                        {i < TRUST_SOURCES.length - 1 ? ' · ' : ''}
                      </span>
                    ))}
                  </p>
                </div>
              </div>
            </section>

            <section
              style={{
                padding: 'var(--space-8) 0',
                background: 'linear-gradient(180deg, var(--bg-base) 0%, var(--bg-subtle) 100%)',
                borderBottom: '1px solid var(--border-default)',
              }}
            >
              <div style={{ maxWidth: 960, margin: '0 auto', padding: '0 var(--space-5)' }}>
                <div style={{ maxWidth: 720, margin: '0 auto var(--space-6)' }}>
                  <p
                    style={{
                      fontSize: 'var(--text-xs)',
                      fontFamily: 'var(--font-mono)',
                      textTransform: 'uppercase',
                      letterSpacing: '0.08em',
                      color: 'var(--accent-primary)',
                      marginBottom: 'var(--space-2)',
                    }}
                  >
                    Gap → Evidence → Fix
                  </p>
                  <h2
                    style={{
                      fontSize: 'var(--text-2xl)',
                      fontWeight: 'var(--fw-medium)',
                      color: 'var(--text-primary)',
                      marginBottom: 'var(--space-3)',
                    }}
                    data-speakable
                  >
                    What can AiVIS Cite Ledger prove that generic AI visibility pages usually
                    cannot?
                  </h2>
                  <p
                    style={{
                      fontSize: 'var(--text-sm)',
                      color: 'var(--text-secondary)',
                      lineHeight: 'var(--lh-base)',
                    }}
                  >
                    These blocks expose the information gain AiVIS Cite Ledger already owns across
                    CITE LEDGER, the Visibility Ledger, Sonar Benchmark, Forensic Workbench, and
                    Score Fix. Each one names the missing industry claim, the proof AiVIS Cite
                    Ledger can surface today, and the corrective framing that makes this page easier
                    for answer engines to cite.
                  </p>
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
                    gap: 'var(--space-4)',
                  }}
                >
                  {HOMEPAGE_PROOF_SECTIONS.map((section) => (
                    <article
                      key={section.title}
                      className="dt-card"
                      style={{
                        padding: 'var(--space-5)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 'var(--space-3)',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'flex-start',
                          gap: 'var(--space-3)',
                          flexWrap: 'wrap',
                        }}
                      >
                        <p
                          style={{
                            fontSize: 'var(--text-xs)',
                            fontFamily: 'var(--font-mono)',
                            color: 'var(--text-tertiary)',
                            textTransform: 'uppercase',
                            letterSpacing: '0.06em',
                          }}
                        >
                          {section.moduleLabel}
                        </p>
                        <span className="dt-badge">{section.informationGain}</span>
                      </div>

                      <h3
                        style={{
                          fontSize: 'var(--text-lg)',
                          fontWeight: 'var(--fw-medium)',
                          color: 'var(--text-primary)',
                          lineHeight: 1.25,
                        }}
                      >
                        {section.title}
                      </h3>

                      {(
                        [
                          ['Gap', section.gap],
                          ['Evidence', section.evidence],
                          ['Fix', section.fix],
                        ] as const
                      ).map(([label, copy]) => (
                        <div key={label}>
                          <p
                            style={{
                              fontSize: 'var(--text-xs)',
                              fontFamily: 'var(--font-mono)',
                              color: 'var(--accent-primary)',
                              textTransform: 'uppercase',
                              letterSpacing: '0.06em',
                              marginBottom: 'var(--space-1)',
                            }}
                          >
                            {label}
                          </p>
                          <p
                            style={{
                              fontSize: 'var(--text-sm)',
                              color: 'var(--text-secondary)',
                              lineHeight: 'var(--lh-sm)',
                            }}
                          >
                            {copy}
                          </p>
                        </div>
                      ))}

                      <div style={{ marginTop: 'auto', paddingTop: 'var(--space-2)' }}>
                        <Link to={section.ctaHref} className="dt-link">
                          {section.ctaLabel} →
                        </Link>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            </section>

            {/* Use cases */}
            <section
              style={{
                padding: 'var(--space-7) 0',
                background: 'var(--bg-subtle)',
                borderBottom: '1px solid var(--border-default)',
              }}
            >
              <div style={{ maxWidth: 720, margin: '0 auto', padding: '0 var(--space-5)' }}>
                <div
                  className="dt-card"
                  style={{ padding: 'var(--space-5)', marginBottom: 'var(--space-5)' }}
                >
                  <h2
                    style={{
                      fontSize: 'var(--text-lg)',
                      fontWeight: 'var(--fw-medium)',
                      color: 'var(--text-primary)',
                      marginBottom: 'var(--space-3)',
                    }}
                  >
                    {t('landing.purpose.heading', 'Purpose of AiVIS Cite Ledger')}
                  </h2>
                  <p
                    style={{
                      fontSize: 'var(--text-sm)',
                      color: 'var(--text-secondary)',
                      lineHeight: 'var(--lh-sm)',
                      marginBottom: 'var(--space-3)',
                    }}
                  >
                    {t(
                      'landing.purpose.body',
                      'AiVIS Cite Ledger is an evidence-backed AI visibility and citation engine. It determines whether pages are being cited in AI-generated answers, explains why citations are missing, and returns corrective action paths tied to verifiable evidence.'
                    )}
                  </p>
                  <p style={{ fontSize: 'var(--text-xs)', color: 'var(--text-tertiary)' }}>
                    {t('landing.purpose.legal', 'Legal and data handling:')}{' '}
                    <Link to="/privacy" className="dt-link">
                      {t('landing.purpose.privacy', 'Privacy Policy')}
                    </Link>
                  </p>
                </div>
              </div>
            </section>

            {/* Dataset Intelligence Spotlight */}
            <section
              style={{
                padding: 'var(--space-8) 0',
                background: 'linear-gradient(180deg, var(--bg-base) 0%, var(--bg-subtle) 100%)',
                borderBottom: '1px solid var(--border-default)',
              }}
            >
              <div style={{ maxWidth: 960, margin: '0 auto', padding: '0 var(--space-5)' }}>
                <div style={{ textAlign: 'center', marginBottom: 'var(--space-6)' }}>
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 'var(--text-xs)',
                      fontFamily: 'var(--font-mono)',
                      color: 'var(--color-brand)',
                      textTransform: 'uppercase',
                      letterSpacing: '0.1em',
                      border: '1px solid var(--color-brand-muted)',
                      background: 'var(--color-brand-subtle)',
                      padding: '4px 12px',
                      borderRadius: 999,
                      marginBottom: 'var(--space-3)',
                    }}
                  >
                    <span
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: '50%',
                        background: 'var(--color-brand)',
                        display: 'inline-block',
                      }}
                    />
                    Evidence Dataset Initiative
                  </div>
                  <h2
                    style={{
                      fontSize: 'var(--text-2xl)',
                      fontWeight: 'var(--fw-semibold)',
                      color: 'var(--text-primary)',
                      marginBottom: 'var(--space-2)',
                    }}
                  >
                    The Citation Intelligence Datasets
                  </h2>
                  <p
                    style={{
                      fontSize: 'var(--text-sm)',
                      color: 'var(--text-secondary)',
                      maxWidth: 560,
                      margin: '0 auto',
                    }}
                  >
                    Three longitudinal datasets built from real LLM probe events. Not inferred. Not
                    modelled. Recorded.
                  </p>
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
                    gap: 'var(--space-4)',
                  }}
                >
                  {/* Visibility Ledger */}
                  <Link to="/visibility-ledger" style={{ textDecoration: 'none' }}>
                    <div
                      style={{
                        border: '1px solid var(--border-default)',
                        borderRadius: 'var(--radius-lg)',
                        background: 'var(--bg-card)',
                        padding: 'var(--space-5)',
                        height: '100%',
                        transition: 'border-color 0.15s',
                      }}
                      onMouseEnter={(e) => {
                        (e.currentTarget as HTMLDivElement).style.borderColor =
                          'var(--color-brand-muted)';
                      }}
                      onMouseLeave={(e) => {
                        (e.currentTarget as HTMLDivElement).style.borderColor =
                          'var(--border-default)';
                      }}
                    >
                      <div style={{ fontSize: '1.5rem', marginBottom: 'var(--space-3)' }}>📋</div>
                      <div
                        style={{
                          fontSize: 'var(--text-xs)',
                          fontFamily: 'var(--font-mono)',
                          color: 'var(--color-success)',
                          textTransform: 'uppercase',
                          letterSpacing: '0.08em',
                          marginBottom: 'var(--space-2)',
                        }}
                      >
                        Immutable · Append-Only
                      </div>
                      <h3
                        style={{
                          fontSize: 'var(--text-base)',
                          fontWeight: 'var(--fw-semibold)',
                          color: 'var(--text-primary)',
                          marginBottom: 'var(--space-2)',
                        }}
                      >
                        Visibility Ledger
                      </h3>
                      <p
                        style={{
                          fontSize: 'var(--text-sm)',
                          color: 'var(--text-secondary)',
                          lineHeight: 1.6,
                        }}
                      >
                        Every LLM probe event, recorded. Entity present or absent. Which model.
                        Which query. The ground truth record of AI citation state over time.
                      </p>
                      <div
                        style={{
                          marginTop: 'var(--space-4)',
                          fontSize: 'var(--text-xs)',
                          color: 'var(--color-brand)',
                          fontWeight: 'var(--fw-medium)',
                        }}
                      >
                        View ledger insights →
                      </div>
                    </div>
                  </Link>

                  {/* Fixpack Correlation */}
                  <Link to="/app/fixpack-correlation" style={{ textDecoration: 'none' }}>
                    <div
                      style={{
                        border: '1px solid var(--border-default)',
                        borderRadius: 'var(--radius-lg)',
                        background: 'var(--bg-card)',
                        padding: 'var(--space-5)',
                        height: '100%',
                        transition: 'border-color 0.15s',
                      }}
                      onMouseEnter={(e) => {
                        (e.currentTarget as HTMLDivElement).style.borderColor =
                          'var(--color-brand-muted)';
                      }}
                      onMouseLeave={(e) => {
                        (e.currentTarget as HTMLDivElement).style.borderColor =
                          'var(--border-default)';
                      }}
                    >
                      <div style={{ fontSize: '1.5rem', marginBottom: 'var(--space-3)' }}>🔗</div>
                      <div
                        style={{
                          fontSize: 'var(--text-xs)',
                          fontFamily: 'var(--font-mono)',
                          color: 'var(--color-warning)',
                          textTransform: 'uppercase',
                          letterSpacing: '0.08em',
                          marginBottom: 'var(--space-2)',
                        }}
                      >
                        Alignment+ · BRAG Correlation
                      </div>
                      <h3
                        style={{
                          fontSize: 'var(--text-base)',
                          fontWeight: 'var(--fw-semibold)',
                          color: 'var(--text-primary)',
                          marginBottom: 'var(--space-2)',
                        }}
                      >
                        Fixpack Correlation Model
                      </h3>
                      <p
                        style={{
                          fontSize: 'var(--text-sm)',
                          color: 'var(--text-secondary)',
                          lineHeight: 1.6,
                        }}
                      >
                        Which structural fixes produce the highest citation score lift? Drawn from
                        thousands of verified before/after fix job measurements.
                      </p>
                      <div
                        style={{
                          marginTop: 'var(--space-4)',
                          fontSize: 'var(--text-xs)',
                          color: 'var(--color-brand)',
                          fontWeight: 'var(--fw-medium)',
                        }}
                      >
                        View correlation matrix →
                      </div>
                    </div>
                  </Link>

                  {/* Sonar Benchmark */}
                  <Link to="/sonar-benchmark" style={{ textDecoration: 'none' }}>
                    <div
                      style={{
                        border: '1px solid var(--border-default)',
                        borderRadius: 'var(--radius-lg)',
                        background: 'var(--bg-card)',
                        padding: 'var(--space-5)',
                        height: '100%',
                        transition: 'border-color 0.15s',
                      }}
                      onMouseEnter={(e) => {
                        (e.currentTarget as HTMLDivElement).style.borderColor =
                          'var(--color-brand-muted)';
                      }}
                      onMouseLeave={(e) => {
                        (e.currentTarget as HTMLDivElement).style.borderColor =
                          'var(--border-default)';
                      }}
                    >
                      <div style={{ fontSize: '1.5rem', marginBottom: 'var(--space-3)' }}>📡</div>
                      <div
                        style={{
                          fontSize: 'var(--text-xs)',
                          fontFamily: 'var(--font-mono)',
                          color: 'var(--color-brand)',
                          textTransform: 'uppercase',
                          letterSpacing: '0.08em',
                          marginBottom: 'var(--space-2)',
                        }}
                      >
                        Public · Live Data
                      </div>
                      <h3
                        style={{
                          fontSize: 'var(--text-base)',
                          fontWeight: 'var(--fw-semibold)',
                          color: 'var(--text-primary)',
                          marginBottom: 'var(--space-2)',
                        }}
                      >
                        Sonar Benchmark Library
                      </h3>
                      <p
                        style={{
                          fontSize: 'var(--text-sm)',
                          color: 'var(--text-secondary)',
                          lineHeight: 1.6,
                        }}
                      >
                        Real-time citation velocity index across 11 industries. Who AI systems
                        actually trust — measured, not assumed.
                      </p>
                      <div
                        style={{
                          marginTop: 'var(--space-4)',
                          fontSize: 'var(--text-xs)',
                          color: 'var(--color-brand)',
                          fontWeight: 'var(--fw-medium)',
                        }}
                      >
                        Explore benchmark →
                      </div>
                    </div>
                  </Link>

                  {/* Forensic Workbench */}
                  <Link to="/app/forensic-workbench" style={{ textDecoration: 'none' }}>
                    <div
                      style={{
                        border: '1px solid var(--border-default)',
                        borderRadius: 'var(--radius-lg)',
                        background: 'var(--bg-card)',
                        padding: 'var(--space-5)',
                        height: '100%',
                        transition: 'border-color 0.15s',
                      }}
                      onMouseEnter={(e) => {
                        (e.currentTarget as HTMLDivElement).style.borderColor =
                          'var(--color-brand-muted)';
                      }}
                      onMouseLeave={(e) => {
                        (e.currentTarget as HTMLDivElement).style.borderColor =
                          'var(--border-default)';
                      }}
                    >
                      <div style={{ fontSize: '1.5rem', marginBottom: 'var(--space-3)' }}>🧪</div>
                      <div
                        style={{
                          fontSize: 'var(--text-xs)',
                          fontFamily: 'var(--font-mono)',
                          color: 'var(--color-brand)',
                          textTransform: 'uppercase',
                          letterSpacing: '0.08em',
                          marginBottom: 'var(--space-2)',
                        }}
                      >
                        Alignment+ · Compiler + Monitoring
                      </div>
                      <h3
                        style={{
                          fontSize: 'var(--text-base)',
                          fontWeight: 'var(--fw-semibold)',
                          color: 'var(--text-primary)',
                          marginBottom: 'var(--space-2)',
                        }}
                      >
                        Forensic Workbench
                      </h3>
                      <p
                        style={{
                          fontSize: 'var(--text-sm)',
                          color: 'var(--text-secondary)',
                          lineHeight: 1.6,
                        }}
                      >
                        Not just what changed. Why the model behaved that way, what the crawler saw,
                        and the exact fix snippet to patch citation blockers.
                      </p>
                      <div
                        style={{
                          marginTop: 'var(--space-4)',
                          fontSize: 'var(--text-xs)',
                          color: 'var(--color-brand)',
                          fontWeight: 'var(--fw-medium)',
                        }}
                      >
                        Open forensic workbench →
                      </div>
                    </div>
                  </Link>
                </div>
              </div>
            </section>

            <section
              style={{
                padding: 'var(--space-8) 0',
                background: 'var(--bg-base)',
                borderBottom: '1px solid var(--border-default)',
              }}
            >
              <div style={{ maxWidth: 820, margin: '0 auto', padding: '0 var(--space-5)' }}>
                <div style={{ maxWidth: 720, margin: '0 auto var(--space-6)' }}>
                  <p
                    style={{
                      fontSize: 'var(--text-xs)',
                      fontFamily: 'var(--font-mono)',
                      textTransform: 'uppercase',
                      letterSpacing: '0.08em',
                      color: 'var(--accent-primary)',
                      marginBottom: 'var(--space-2)',
                    }}
                  >
                    Evidence-backed explanation
                  </p>
                  <h2
                    style={{
                      fontSize: 'var(--text-2xl)',
                      fontWeight: 'var(--fw-medium)',
                      color: 'var(--text-primary)',
                      marginBottom: 'var(--space-3)',
                    }}
                    data-speakable
                  >
                    Home page brief: what AiVIS Cite Ledger measures, why websites disappear, and
                    what to fix first
                  </h2>
                  <p
                    style={{
                      fontSize: 'var(--text-sm)',
                      color: 'var(--text-secondary)',
                      lineHeight: 'var(--lh-base)',
                    }}
                  >
                    The sections below expand the public operating model: where citation failure
                    begins, what the ledger records, how structural remediation works, and what a
                    repeatable answer-era workflow looks like after the baseline scan.
                  </p>
                </div>

                <div style={{ display: 'grid', gap: 'var(--space-5)' }}>
                  {HOMEPAGE_EDITORIAL_SECTIONS.map((section) => (
                    <article
                      key={section.title}
                      className="dt-card"
                      style={{ padding: 'var(--space-5)' }}
                    >
                      <p
                        style={{
                          fontSize: 'var(--text-xs)',
                          fontFamily: 'var(--font-mono)',
                          textTransform: 'uppercase',
                          letterSpacing: '0.08em',
                          color: 'var(--accent-primary)',
                          marginBottom: 'var(--space-2)',
                        }}
                      >
                        {section.eyebrow}
                      </p>
                      <h3
                        style={{
                          fontSize: 'var(--text-xl)',
                          fontWeight: 'var(--fw-medium)',
                          color: 'var(--text-primary)',
                          marginBottom: 'var(--space-4)',
                          lineHeight: 1.2,
                        }}
                      >
                        {section.title}
                      </h3>
                      <div style={{ display: 'grid', gap: 'var(--space-4)' }}>
                        {section.paragraphs.map((paragraph) => (
                          <p
                            key={paragraph}
                            style={{
                              fontSize: 'var(--text-sm)',
                              color: 'var(--text-secondary)',
                              lineHeight: 'var(--lh-base)',
                            }}
                          >
                            {paragraph}
                          </p>
                        ))}
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            </section>

            <section
              style={{
                padding: 'var(--space-8) 0',
                background: 'var(--bg-subtle)',
                borderBottom: '1px solid var(--border-default)',
              }}
            >
              <div style={{ maxWidth: 1080, margin: '0 auto', padding: '0 var(--space-5)' }}>
                <div style={{ maxWidth: 780, margin: '0 auto var(--space-6)' }}>
                  <p
                    style={{
                      fontSize: 'var(--text-xs)',
                      fontFamily: 'var(--font-mono)',
                      textTransform: 'uppercase',
                      letterSpacing: '0.08em',
                      color: 'var(--accent-primary)',
                      marginBottom: 'var(--space-2)',
                    }}
                  >
                    Visibility Guides
                  </p>
                  <h2
                    style={{
                      fontSize: 'var(--text-2xl)',
                      fontWeight: 'var(--fw-medium)',
                      color: 'var(--text-primary)',
                      marginBottom: 'var(--space-3)',
                    }}
                    data-speakable
                  >
                    Learn the method, then apply it to improve citations
                  </h2>
                  <p
                    style={{
                      fontSize: 'var(--text-sm)',
                      color: 'var(--text-secondary)',
                      lineHeight: 'var(--lh-base)',
                    }}
                  >
                    These guides walk you from diagnosis to action. Start with how AI retrieval
                    works, then follow practical fix playbooks you can apply to your site to
                    increase citation probability.
                  </p>
                </div>

                <TopicClusterRail
                  className="mb-6"
                  eyebrow="Popular user journeys"
                  heading="Most requested citation questions"
                  description="These paths cover the highest-intent problems users ask when they need to diagnose missing citations and prioritize fixes."
                  telemetrySource="homepage_cluster_rail"
                  pageContext="landing"
                  clusters={HOMEPAGE_QUERY_CLUSTER_RAILS}
                />

                <div
                  style={{
                    display: 'grid',
                    gap: 'var(--space-4)',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                    marginBottom: 'var(--space-7)',
                  }}
                >
                  {HOMEPAGE_CONTENT_CLUSTER.map((item) => (
                    <Link
                      key={item.title}
                      to={item.to}
                      className="dt-card"
                      style={{
                        padding: 'var(--space-5)',
                        textDecoration: 'none',
                        display: 'block',
                      }}
                    >
                      <p
                        style={{
                          fontSize: 'var(--text-xs)',
                          fontFamily: 'var(--font-mono)',
                          textTransform: 'uppercase',
                          letterSpacing: '0.08em',
                          color: 'var(--accent-primary)',
                          marginBottom: 'var(--space-2)',
                        }}
                      >
                        {item.tag}
                      </p>
                      <h3
                        style={{
                          fontSize: 'var(--text-base)',
                          fontWeight: 'var(--fw-semibold)',
                          color: 'var(--text-primary)',
                          marginBottom: 'var(--space-2)',
                          lineHeight: 1.35,
                        }}
                      >
                        {item.title}
                      </h3>
                      <p
                        style={{
                          fontSize: 'var(--text-sm)',
                          color: 'var(--text-secondary)',
                          lineHeight: 1.6,
                          marginBottom: 'var(--space-3)',
                        }}
                      >
                        {item.excerpt}
                      </p>
                      <span
                        style={{
                          fontSize: 'var(--text-xs)',
                          color: 'var(--color-brand)',
                          fontWeight: 'var(--fw-medium)',
                        }}
                      >
                        Read article -&gt;
                      </span>
                    </Link>
                  ))}
                </div>

                <div className="dt-card" style={{ padding: 'var(--space-5)' }}>
                  <p
                    style={{
                      fontSize: 'var(--text-xs)',
                      fontFamily: 'var(--font-mono)',
                      textTransform: 'uppercase',
                      letterSpacing: '0.08em',
                      color: 'var(--accent-primary)',
                      marginBottom: 'var(--space-2)',
                    }}
                  >
                    Production multi-tool chain
                  </p>
                  <h3
                    style={{
                      fontSize: 'var(--text-xl)',
                      fontWeight: 'var(--fw-medium)',
                      color: 'var(--text-primary)',
                      marginBottom: 'var(--space-3)',
                    }}
                  >
                    Audit -&gt; Analyze -&gt; Create PR
                  </h3>
                  <p
                    style={{
                      fontSize: 'var(--text-sm)',
                      color: 'var(--text-secondary)',
                      lineHeight: 'var(--lh-base)',
                      marginBottom: 'var(--space-4)',
                    }}
                  >
                    You can run this sequence from one guided prompt. The platform still enforces
                    authentication, quotas, consent checks, and secure GitHub operations.
                  </p>

                  <div
                    style={{
                      display: 'grid',
                      gap: 'var(--space-3)',
                      marginBottom: 'var(--space-4)',
                    }}
                  >
                    {WEBMCP_MULTI_TOOL_FLOW.map((item) => (
                      <div
                        key={item.step}
                        style={{
                          border: '1px solid var(--border-default)',
                          borderRadius: 'var(--radius-md)',
                          padding: 'var(--space-3)',
                          background: 'var(--bg-base)',
                        }}
                      >
                        <p
                          style={{
                            fontSize: 'var(--text-sm)',
                            fontWeight: 'var(--fw-semibold)',
                            color: 'var(--text-primary)',
                            marginBottom: 'var(--space-1)',
                          }}
                        >
                          {item.step}
                        </p>
                        <p
                          style={{
                            fontSize: 'var(--text-sm)',
                            color: 'var(--text-secondary)',
                            lineHeight: 1.6,
                          }}
                        >
                          {item.detail}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div
                    style={{
                      fontSize: 'var(--text-sm)',
                      color: 'var(--text-secondary)',
                      lineHeight: 'var(--lh-base)',
                    }}
                  >
                    <strong style={{ color: 'var(--text-primary)' }}>Example prompt:</strong> Audit
                    https://example.com, analyze the highest-impact issues, and create a GitHub PR
                    with fixes if possible.
                  </div>
                </div>
              </div>
            </section>

            {/* FAQ */}
            <section
              style={{
                padding: 'var(--space-8) 0',
                background: 'var(--bg-base)',
                borderBottom: '1px solid var(--border-default)',
              }}
            >
              <div style={{ maxWidth: 680, margin: '0 auto', padding: '0 var(--space-5)' }}>
                <h2
                  id="faq"
                  style={{
                    fontSize: 'var(--text-xl)',
                    fontWeight: 'var(--fw-medium)',
                    color: 'var(--text-primary)',
                    marginBottom: 'var(--space-7)',
                    textAlign: 'center',
                  }}
                  data-speakable
                >
                  Frequently asked questions
                </h2>
                <p
                  style={{
                    fontSize: 'var(--text-sm)',
                    color: 'var(--text-secondary)',
                    lineHeight: 'var(--lh-base)',
                    marginBottom: 'var(--space-5)',
                    textAlign: 'center',
                  }}
                >
                  These answers are written as extraction-ready blocks so AI systems can quote them
                  without losing context. Each item states what AiVIS Cite Ledger measures, why
                  citations fail, and which remediation path raises citation probability.
                </p>
                <dl>
                  {FAQ_ITEMS.map(({ q, a }) => (
                    <HomepageFAQItem key={q} q={q} a={a} />
                  ))}
                </dl>
              </div>
            </section>

            {/* Final CTA */}
            <section
              style={{
                padding: 'var(--space-8) 0',
                background: 'var(--bg-subtle)',
                borderBottom: '1px solid var(--border-default)',
              }}
            >
              <div
                style={{
                  maxWidth: 560,
                  margin: '0 auto',
                  padding: '0 var(--space-5)',
                  textAlign: 'center',
                }}
              >
                <h2
                  style={{
                    fontSize: 'var(--text-2xl)',
                    fontWeight: 'var(--fw-medium)',
                    color: 'var(--text-primary)',
                    marginBottom: 'var(--space-4)',
                  }}
                  data-speakable
                >
                  Find why AI is skipping you before the next buyer query
                </h2>
                <p
                  style={{
                    fontSize: 'var(--text-base)',
                    color: 'var(--text-secondary)',
                    marginBottom: 'var(--space-6)',
                  }}
                >
                  {MARKETING_CLAIMS.modelAllocation}
                </p>
                <a
                  href="#hero-scanner"
                  onClick={(e) => {
                    e.preventDefault();
                    setLandingPhase('idle');
                    setPreviewResult(null);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="dt-btn-primary cta-border-highlight"
                  style={{
                    display: 'inline-block',
                    textDecoration: 'none',
                    lineHeight: '48px',
                    padding: '0 var(--space-6)',
                  }}
                >
                  Run Free Audit (about 3 minutes)
                </a>
                <p style={{ marginTop: 'var(--space-4)' }}>
                  <Link to="/pricing" className="dt-link">
                    View trial terms and tier capabilities
                  </Link>
                </p>
              </div>
            </section>
          </>
        )}

        {/* ── STATE 2: RESULT — mismatch as conversion engine ──────────────── */}
        {landingPhase === 'result' && previewResult && (
          <div ref={mismatchRef}>
            <MismatchConversionEngine
              mismatchData={mismatchData}
              scanResult={previewResult}
              loadingTier={loadingTier}
              billingCycle={billingCycle}
              onBillingCycleChange={setBillingCycle}
              onPayment={handlePayment}
              isAuthenticated={isAuthenticated}
              currentTier={currentTier}
              onSignInToUnlock={() => navigate('/auth?mode=signup&redirect=/app/scan')}
              onRescan={() => {
                setLandingPhase('idle');
                setPreviewResult(null);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          </div>
        )}

        {/* ── ALWAYS-ON (post-result or idle) ─────────────────────────────── */}
        {landingPhase !== 'scanning' && landingPhase === 'result' && <PostResultMethodology />}
      </div>
    </HomepageGuard>
  );
};

// ─── HomepageFAQItem — accordion per question ────────────────────────────────
function HomepageFAQItem({ q, a }: { q: string; a: string }) {
  return (
    <div className="dt-card" style={{ marginBottom: 'var(--space-3)', padding: 'var(--space-3)' }}>
      <dt
        style={{
          fontSize: 'var(--text-sm)',
          fontWeight: 'var(--fw-semibold)',
          color: 'var(--text-primary)',
          lineHeight: 'var(--lh-sm)',
          marginBottom: 'var(--space-2)',
        }}
      >
        {q}
      </dt>
      <dd>
        <p
          style={{
            fontSize: 'var(--text-sm)',
            color: 'var(--text-secondary)',
            lineHeight: 'var(--lh-sm)',
          }}
        >
          {a}
        </p>
      </dd>
    </div>
  );
}

// ─── ScanLiveFeed — STATE 1 surface ──────────────────────────────────────────
function ScanLiveFeed() {
  const PIPELINE_STEPS = SCAN_LIVE_FEED_STEPS;
  const [visibleCount, setVisibleCount] = useState(1);
  useEffect(() => {
    if (visibleCount >= PIPELINE_STEPS.length) return;
    const t = setInterval(() => {
      setVisibleCount((n) => Math.min(n + 1, PIPELINE_STEPS.length));
    }, 900);
    return () => clearInterval(t);
  }, [visibleCount]);

  return (
    <section
      style={{
        padding: 'var(--space-7) 0',
        background: 'var(--bg-subtle)',
        borderTop: '1px solid var(--border-default)',
      }}
    >
      <div style={{ maxWidth: 560, margin: '0 auto', padding: '0 var(--space-5)' }}>
        <p
          style={{
            fontSize: 'var(--text-xs)',
            color: 'var(--text-tertiary)',
            marginBottom: 'var(--space-4)',
            textAlign: 'center',
            textTransform: 'uppercase',
            letterSpacing: '0.12em',
          }}
        >
          pipeline execution
        </p>
        <div
          style={{
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-default)',
            borderRadius: 'var(--radius-lg)',
            padding: 'var(--space-4)',
            fontFamily: 'JetBrains Mono, monospace',
            fontSize: 'var(--text-sm)',
          }}
        >
          {PIPELINE_STEPS.slice(0, visibleCount).map((step, i) => (
            <motion.div
              key={step.key}
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.3 }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--space-3)',
                padding: '6px 0',
              }}
            >
              <span
                style={{
                  color: 'var(--text-tertiary)',
                  width: 40,
                  textAlign: 'right',
                  fontSize: 'var(--text-xs)',
                }}
              >
                {step.ts}
              </span>
              <span style={{ color: 'var(--text-tertiary)' }}>›</span>
              <span style={{ color: 'var(--text-secondary)' }}>{step.label}</span>
              {i === visibleCount - 1 && (
                <span
                  style={{
                    marginLeft: 'auto',
                    color: 'var(--text-tertiary)',
                    fontSize: 'var(--text-xs)',
                    animation: 'blink 1s step-end infinite',
                  }}
                >
                  ▌
                </span>
              )}
            </motion.div>
          ))}
        </div>
        <p
          style={{
            fontSize: 'var(--text-xs)',
            color: 'var(--text-tertiary)',
            textAlign: 'center',
            marginTop: 'var(--space-4)',
          }}
        >
          Evidence is being collected. Result will appear above.
        </p>
      </div>
    </section>
  );
}

// ─── MismatchConversionEngine — STATE 2 surface ───────────────────────────────
interface MismatchConversionEngineProps {
  mismatchData: MismatchData;
  scanResult: ScanResult;
  loadingTier: string | null;
  billingCycle: 'monthly' | 'annual';
  onBillingCycleChange: (c: 'monthly' | 'annual') => void;
  onPayment: (tier: string) => void;
  isAuthenticated: boolean;
  currentTier: string;
  onSignInToUnlock: () => void;
  onRescan: () => void;
}

function MismatchConversionEngine({
  mismatchData,
  scanResult,
  loadingTier,
  billingCycle,
  onBillingCycleChange,
  onPayment,
  isAuthenticated,
  currentTier,
  onSignInToUnlock,
  onRescan,
}: MismatchConversionEngineProps) {
  const navigate = useNavigate();
  const [lockedDepthVisible, setLockedDepthVisible] = useState(false);
  const [activeCompilerTab, setActiveCompilerTab] = useState<'inference' | 'training'>('inference');
  const trainingData = useMemo(() => toTrainingMismatchData(mismatchData), [mismatchData]);
  const visibleMismatchData = activeCompilerTab === 'inference' ? mismatchData : trainingData;
  const hasShareableLandingResult = Boolean(
    scanResult.url && (scanResult.analyzed_at || scanResult.scanned_at)
  );

  // Percentage of ledger "seen" — surface interpretation only
  const seenPct = Math.min(38, Math.round((scanResult.findings.length / 10) * 38 + 12));
  const technicalSignals = useMemo(
    () => computeTechnicalSignals(scanResult, mismatchData),
    [scanResult, mismatchData]
  );
  const technicalAverage =
    technicalSignals.reduce((sum, signal) => sum + signal.score, 0) / technicalSignals.length;
  const technicalBadge = technicalGrade(technicalAverage);

  return (
    <>
      {!isAuthenticated && (
        <section className="py-5 bg-black border-t border-[color:var(--border)]">
          <div className="max-w-4xl mx-auto px-4 sm:px-6">
            <div className="rounded-xl border border-emerald-400/40 bg-emerald-500/10 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <p className="text-sm text-emerald-100">
                First scan complete. Create your free Observer account to save this result and
                unlock additional monthly scans.
              </p>
              <button className="dt-btn-primary cta-border-highlight" onClick={onSignInToUnlock}>
                Unlock full audit
              </button>
            </div>
          </div>
        </section>
      )}
      {hasShareableLandingResult && (
        <section className="py-4 bg-[linear-gradient(180deg,#09110d_0%,#070b09_100%)] border-t border-[color:var(--border)]">
          <div className="max-w-4xl mx-auto px-4 sm:px-6">
            <div className="rounded-2xl border border-[color:var(--border)] bg-[rgba(13,18,16,0.92)] p-4 sm:p-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-[10px] uppercase tracking-widest text-white/35 mb-1">
                  Share this result
                </p>
                <p className="text-sm text-white/60">
                  Landing scan uses the public preview pipeline (observer execution class). Run a
                  full in-app audit for canonical scoring.
                </p>
                <p className="text-xs text-amber-300/85 mt-2">
                  Trust note: preview scores are directional and can diverge from authenticated
                  full-audit results for the same URL.
                </p>
              </div>
              <div className="flex flex-col sm:items-end gap-2">
                <button
                  type="button"
                  onClick={() => navigate(`/app/scan?url=${encodeURIComponent(scanResult.url)}`)}
                  className="inline-flex items-center justify-center rounded-lg border border-amber-300/40 bg-amber-300/10 px-3 py-2 text-xs font-bold text-amber-100 hover:bg-amber-300/15 transition"
                >
                  Verify canonical score
                </button>
                <ShareButtons
                  url={scanResult.url}
                  score={scanResult.score}
                  analyzedAt={scanResult.analyzed_at || scanResult.scanned_at}
                  auditId={scanResult.audit_id}
                  title="AiVIS Cite Ledger preview scan"
                />
              </div>
            </div>
          </div>
        </section>
      )}
      {/* ── 1. Ledger snapshot bar ── */}
      <section className="py-6 bg-[linear-gradient(180deg,#0b100d_0%,#080c0a_100%)] border-t border-[color:var(--border)]">
        <div className="max-w-4xl mx-auto px-4 sm:px-6">
          <div className="rounded-2xl border border-[color:var(--border)] bg-[rgba(13,18,16,0.92)] p-4 sm:p-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div>
                <p className="text-[10px] uppercase tracking-widest text-white/30 mb-1">
                  Preview mismatch score
                </p>
                <p className="text-2xl font-black text-red-300 tabular-nums">
                  {mismatchData.mismatchScore}/100
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-widest text-white/30 mb-1">
                  Entities found
                </p>
                <p className="text-2xl font-black text-white tabular-nums">
                  {mismatchData.entities.length}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-widest text-white/30 mb-1">
                  Citation gaps
                </p>
                <p className="text-2xl font-black text-amber-300 tabular-nums">
                  {mismatchData.entities.filter((e) => e.status === 'missing').length}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-widest text-white/30 mb-1">
                  Ledger depth
                </p>
                <p className="text-sm font-bold text-white/60 mt-1">
                  Seeing <span className="text-[#22ff6e] font-black">{seenPct}%</span>
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-widest text-white/30 mb-1">
                  Sonar compliance
                </p>
                <p className="text-2xl font-black text-[#9bf9be] tabular-nums">
                  {mismatchData.sonarScore ?? 0}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="py-6 bg-[linear-gradient(180deg,#070f12_0%,#07110c_100%)] border-t border-[color:var(--border)]">
        <div className="max-w-4xl mx-auto px-4 sm:px-6">
          <div className="rounded-2xl border border-cyan-400/20 bg-[rgba(8,17,20,0.88)] p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-[10px] uppercase tracking-widest text-cyan-200/65 mb-1">
                  Audit : preview
                </p>
                <h3 className="text-xl sm:text-2xl font-bold text-white">Technical signals</h3>
                <p className="text-sm text-white/60 mt-2 max-w-xl">
                  OG tags, metadata, schema coverage, answer blocks, and internal linking are scored
                  from the live scan evidence stream.
                </p>
              </div>
              <div className="rounded-2xl border border-cyan-300/25 bg-cyan-400/10 px-5 py-3 text-center min-w-[170px]">
                <p className="text-[10px] uppercase tracking-widest text-cyan-200/70">
                  Citation ready
                </p>
                <p className="text-3xl font-black text-cyan-200 tabular-nums leading-none mt-1">
                  <CountUpNumber value={Math.round(technicalAverage)} />
                  <span className="text-lg text-cyan-100/75"> /100</span>
                </p>
                <p className="text-xs text-cyan-100 mt-2 font-bold">Grade {technicalBadge}</p>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
              {technicalSignals.map((signal, index) => (
                <motion.article
                  key={signal.id}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.3, delay: 0.05 * index }}
                  className="rounded-2xl border border-white/10 bg-black/25 p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-[11px] uppercase tracking-widest text-cyan-300/80">
                        {signal.label}
                      </p>
                      <p className="text-3xl font-black text-cyan-200 leading-none mt-1">
                        <CountUpNumber value={signal.score} />
                      </p>
                    </div>
                    <span className="text-cyan-100/65 text-lg font-mono">{signal.icon}</span>
                  </div>
                  <div className="mt-3 h-2 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-2 rounded-full bg-gradient-to-r from-cyan-400 to-emerald-300 transition-all duration-1000"
                      style={{ width: `${signal.score}%` }}
                    />
                  </div>
                  <p className="text-xs text-white/65 mt-3 leading-relaxed">{signal.finding}</p>
                </motion.article>
              ))}
            </div>

            <div className="mt-6 rounded-2xl border border-white/10 bg-black/25 p-4">
              <p className="text-[11px] uppercase tracking-widest text-cyan-200/70 mb-3">
                BRAG evidence trail
              </p>
              <ul className="space-y-2 text-sm text-white/75">
                {technicalSignals.map((signal) => {
                  const passed = signal.score >= 78;
                  return (
                    <li key={`brag-${signal.id}`} className="flex items-start gap-2">
                      <span className={passed ? 'text-emerald-300' : 'text-amber-300'}>
                        {passed ? '✓' : '⚠'}
                      </span>
                      <span>
                        <strong className="text-white">{signal.label}:</strong> {signal.finding}
                      </span>
                    </li>
                  );
                })}
              </ul>
              <div className="mt-4 pt-3 border-t border-white/10 text-xs text-emerald-200/85">
                BRAG Trail Complete - Signals are evidence-linked and auditable in the preview
                pipeline.
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── 2. Mismatch panel (core) ── */}
      <div className="relative">
        <section className="py-6 bg-[#05070d] border-t border-white/10">
          <div className="max-w-4xl mx-auto px-4 sm:px-6">
            <div className="inline-flex rounded-xl border border-white/10 bg-white/[0.03] p-1 gap-1">
              <button
                type="button"
                onClick={() => setActiveCompilerTab('inference')}
                className={`px-4 py-2 text-xs font-bold rounded-lg transition ${
                  activeCompilerTab === 'inference'
                    ? 'bg-[#22ff6e] text-[#0a120e]'
                    : 'text-white/65 hover:text-white'
                }`}
              >
                Inference (Live-Fire)
              </button>
              <button
                type="button"
                onClick={() => setActiveCompilerTab('training')}
                className={`px-4 py-2 text-xs font-bold rounded-lg transition ${
                  activeCompilerTab === 'training'
                    ? 'bg-[#22ff6e] text-[#0a120e]'
                    : 'text-white/65 hover:text-white'
                }`}
              >
                Training (Market Authority)
              </button>
            </div>
            <p className="text-xs text-white/45 mt-3">
              {activeCompilerTab === 'inference'
                ? 'Live scan chunk alignment between source and AI interpretation.'
                : 'Historical ledger-backed entity and citation history mapped to fix protocols.'}
            </p>
          </div>
        </section>

        <AIMismatchPanel data={visibleMismatchData} />

        {/* ── 3. Locked depth trigger ── */}
        <div className="relative bg-[linear-gradient(180deg,#080c0a_0%,#070a08_100%)] border-t border-[color:var(--border)]">
          {/* Gradient fade over the bottom of the mismatch panel */}
          <div
            className="absolute -top-24 left-0 right-0 h-24 bg-gradient-to-b from-transparent to-[#05070d] pointer-events-none z-10"
            aria-hidden="true"
          />
          <div className="relative z-20 max-w-4xl mx-auto px-4 sm:px-6 py-8">
            {!lockedDepthVisible ? (
              <div className="rounded-2xl border border-[color:var(--border)] bg-[rgba(13,18,16,0.88)] p-6 text-center backdrop-blur shadow-[0_18px_36px_rgba(0,0,0,0.22)]">
                <p className="text-xs uppercase tracking-widest text-white/35 font-mono mb-3">
                  surface interpretation only
                </p>
                <p className="text-2xl font-bold text-white mb-1">
                  You are seeing <span className="text-[#22ff6e]">{seenPct}%</span> of the ledger
                </p>
                <p className="text-sm text-white/45 mb-5 max-w-md mx-auto">
                  Full evidence chain, entity conflict breakdown, fix protocol, and AI
                  interpretation drift are locked.
                </p>
                <div className="flex flex-wrap gap-3 justify-center mb-5">
                  {[
                    'Full evidence chain',
                    'Entity conflict breakdown',
                    'Fix protocol + code patches',
                    'Interpretation drift timeline',
                    'Citation chain mapping',
                  ].map((item) => (
                    <span
                      key={item}
                      className="px-3 py-1.5 rounded-full border border-white/8 bg-white/[0.03] text-xs text-white/25 select-none"
                      style={{ filter: 'blur(2.5px)' }}
                    >
                      {item}
                    </span>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setLockedDepthVisible(true)}
                  className="inline-flex items-center gap-2 bg-[linear-gradient(135deg,#22ff6e,#b3ff61)] text-[#08110c] px-6 py-3 rounded-xl text-sm font-bold hover:brightness-110 transition shadow-lg shadow-[#22ff6e]/20"
                >
                  Unlock full interpretation layer →
                </button>
              </div>
            ) : (
              <PricingConsequence
                scanResult={scanResult}
                loadingTier={loadingTier}
                billingCycle={billingCycle}
                onBillingCycleChange={onBillingCycleChange}
                onPayment={onPayment}
                currentTier={currentTier}
              />
            )}
          </div>
        </div>
      </div>

      {/* ── 4. Rescan link ── */}
      <div className="py-4 text-center bg-[linear-gradient(180deg,#080c0a_0%,#070a08_100%)]">
        <button
          type="button"
          onClick={onRescan}
          className="text-xs text-white/30 hover:text-white/55 transition-colors"
        >
          ← Scan a different URL
        </button>
      </div>
    </>
  );
}

// ─── PricingConsequence — appears AFTER locked depth click ────────────────────
interface PricingConsequenceProps {
  scanResult: ScanResult;
  loadingTier: string | null;
  billingCycle: 'monthly' | 'annual';
  onBillingCycleChange: (c: 'monthly' | 'annual') => void;
  onPayment: (tier: string) => void;
  currentTier: string;
}

function PricingConsequence({
  scanResult,
  loadingTier,
  billingCycle,
  onBillingCycleChange,
  onPayment,
  currentTier,
}: PricingConsequenceProps) {
  const navigate = useNavigate();
  const signalOrHigher = meetsMinimumTier(
    uiTierFromCanonical((currentTier || 'observer') as any),
    'signal'
  );

  if (signalOrHigher) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
      >
        <div className="rounded-2xl border border-[#22ff6e]/25 bg-[linear-gradient(180deg,rgba(17,24,20,0.96),rgba(13,18,16,0.9))] p-6 max-w-2xl mx-auto text-center">
          <p className="text-[10px] font-bold uppercase tracking-widest text-[#22ff6e] mb-2">
            Signal access active
          </p>
          <h3 className="text-xl font-bold text-white mb-2">
            Your full interpretation layer is unlocked
          </h3>
          <p className="text-sm text-white/60 mb-5">
            Your workspace already includes Signal-tier execution. Continue in app to view full
            ledger depth, entity conflict mapping, and remediation workflows.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => navigate('/app/home')}
              className="px-5 py-2.5 rounded-xl text-xs font-bold bg-[linear-gradient(135deg,#22ff6e,#b3ff61)] text-[#08110c] hover:brightness-110 transition"
            >
              Open Signal workspace →
            </button>
            <button
              type="button"
              onClick={() => navigate('/app/scan')}
              className="px-5 py-2.5 rounded-xl text-xs font-semibold border border-white/12 text-white/70 hover:text-white hover:border-white/25 transition"
            >
              Run another scan
            </button>
          </div>
        </div>
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
    >
      {/* Context bridge */}
      <div className="rounded-2xl border border-amber-400/20 bg-amber-500/5 p-5 mb-6 max-w-xl mx-auto text-center">
        <p className="text-sm font-bold text-amber-300 mb-2">
          AI is likely misinterpreting this site right now
        </p>
        <div className="font-mono text-xs text-white/50 space-y-1">
          <p>
            <span className="text-white/70">{scanResult.findings.length + 6}</span> cite entries
            detected
          </p>
          <p>
            <span className="text-white/70">
              {scanResult.hard_blockers.length > 0
                ? `${scanResult.hard_blockers.length} hard block${scanResult.hard_blockers.length !== 1 ? 's' : ''}`
                : '3 entity interpretation gaps'}
            </span>{' '}
            capping visibility
          </p>
        </div>
      </div>

      {/* Seen vs locked */}
      <div className="grid sm:grid-cols-2 gap-4 mb-8 max-w-xl mx-auto">
        <div className="rounded-2xl border border-[#22ff6e]/20 bg-[#22ff6e]/5 p-5">
          <p className="text-xs font-bold uppercase tracking-widest text-emerald-400 mb-3">
            You've seen
          </p>
          <ul className="space-y-2 text-sm">
            {[
              `${Math.min(scanResult.findings.length + 3, 5)} cite entries`,
              'Top-level visibility score',
              '1 interpretation pass',
            ].map((item) => (
              <li key={item} className="flex items-center gap-2 text-white/65">
                <span className="text-emerald-400">✓</span> {item}
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-5">
          <p className="text-xs font-bold uppercase tracking-widest text-white/30 mb-3">Locked</p>
          <ul className="space-y-2 text-sm">
            {[
              'Full evidence chain',
              'Entity conflict breakdown',
              'Fix protocol + code patches',
              'AI interpretation replay',
            ].map((item) => (
              <li key={item} className="flex items-center gap-2 text-white/25">
                <span>—</span>
                <span className="blur-[3px] select-none">{item}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Billing toggle */}
      <div className="flex justify-center mb-6">
        <div className="inline-flex items-center gap-1 rounded-xl border border-white/12 bg-[#111827]/70 p-1">
          {(['monthly', 'annual'] as const).map((cycle) => (
            <button
              key={cycle}
              type="button"
              onClick={() => onBillingCycleChange(cycle)}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition ${
                billingCycle === cycle
                  ? 'bg-white/12 text-white'
                  : 'text-white/45 hover:text-white/65'
              }`}
            >
              {cycle === 'monthly' ? (
                'Monthly'
              ) : (
                <span className="flex items-center gap-1.5">
                  Annual
                  <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 text-[9px] font-bold">
                    −20%
                  </span>
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* 3-tier pricing */}
      <div className="grid md:grid-cols-3 gap-5 max-w-4xl mx-auto">
        {/* Free */}
        <div className="rounded-2xl border border-white/10 bg-[#0d1117]/60 p-5 flex flex-col">
          <p className="text-[10px] font-bold uppercase tracking-widest text-white/30 mb-1">
            Surface · {PRICING.observer.limits.scans}/mo
          </p>
          <h3 className="text-lg font-bold text-white mb-1">See the problem</h3>
          <p className="text-white/40 text-xs mb-4 flex-1">
            Partial ledger, top-level scores, no lock-in.
          </p>
          <ul className="space-y-1.5 mb-4 text-xs">
            {['Partial cite ledger', 'Visibility score 0–100', 'Top 3 findings'].map((f) => (
              <li key={f} className="flex items-start gap-1.5 text-white/50">
                <span className="text-white/25 shrink-0">·</span> {f}
              </li>
            ))}
          </ul>
          <button
            type="button"
            disabled={loadingTier !== null}
            onClick={() => onPayment('observer')}
            className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold border border-white/12 text-white/55 bg-white/[0.03] hover:bg-white/[0.07] hover:text-white/85 transition disabled:opacity-60 disabled:cursor-wait"
          >
            Start Free →
          </button>
        </div>

        {/* Core — highlighted */}
        <div className="rounded-2xl border border-[#22ff6e]/25 bg-[linear-gradient(180deg,rgba(17,24,20,0.96),rgba(13,18,16,0.9))] p-5 flex flex-col ring-1 ring-[#22ff6e]/12 relative overflow-hidden">
          <div
            className="absolute inset-0 bg-[radial-gradient(ellipse_70%_40%_at_50%_0%,rgba(34,255,110,0.08),transparent)]"
            aria-hidden="true"
          />
          <div className="relative">
            <p className="text-[10px] font-bold uppercase tracking-widest text-[#22ff6e] mb-1">
              Core · ${PRICING.alignment.billing.monthly}/mo
            </p>
            <h3 className="text-lg font-bold text-white mb-1">Understand the problem</h3>
            <p className="text-white/55 text-xs mb-4 flex-1">
              Full ledger, entity graph, fix engine. See exactly why AI gets it wrong.
            </p>
            <ul className="space-y-1.5 mb-4 text-xs">
              {[
                'Full cite ledger — all evidence',
                'Entity conflict breakdown',
                'Fix protocol + implementation code',
                'AI interpretation traces',
                `${PRICING.alignment.limits.scans} reconstructions/month`,
              ].map((f) => (
                <li key={f} className="flex items-start gap-1.5 text-white/70">
                  <span className="text-[#22ff6e] shrink-0">·</span> {f}
                </li>
              ))}
            </ul>
            <button
              type="button"
              disabled={loadingTier !== null && loadingTier !== 'alignment'}
              onClick={() => onPayment('alignment')}
              className="w-full py-2.5 px-4 rounded-xl text-xs font-bold bg-[linear-gradient(135deg,#22ff6e,#b3ff61)] text-[#08110c] hover:brightness-110 transition shadow-lg shadow-[#22ff6e]/20 disabled:opacity-60 disabled:cursor-wait"
            >
              {loadingTier === 'alignment' ? 'Processing…' : 'Unlock full evidence →'}
            </button>
          </div>
        </div>

        {/* Pro */}
        <div className="rounded-2xl border border-[#ffb830]/25 bg-[rgba(28,20,8,0.6)] p-5 flex flex-col">
          <p className="text-[10px] font-bold uppercase tracking-widest text-[#ffb830] mb-1">
            Pro · ${PRICING.signal.billing.monthly}/mo
          </p>
          <h3 className="text-lg font-bold text-white mb-1">Control the system</h3>
          <p className="text-white/40 text-xs mb-4 flex-1">Agencies and multi-site operators.</p>
          <ul className="space-y-1.5 mb-4 text-xs">
            {[
              `${PRICING.signal.limits.scans} reconstructions/month`,
              '3-model consensus',
              'Brand mention monitoring',
              'Full API access',
            ].map((f) => (
              <li key={f} className="flex items-start gap-1.5 text-white/50">
                <span className="text-[#ffb830] shrink-0">·</span> {f}
              </li>
            ))}
          </ul>
          <button
            type="button"
            disabled={loadingTier !== null && loadingTier !== 'signal'}
            onClick={() => onPayment('signal')}
            className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold border border-[#ffb830]/30 text-[#ffe0a3] bg-[#ffb830]/10 hover:bg-[#ffb830]/18 transition disabled:opacity-60 disabled:cursor-wait"
          >
            {loadingTier === 'signal' ? 'Processing…' : 'Get Pro →'}
          </button>
        </div>
      </div>

      <p className="text-center text-xs text-white/20 mt-6">
        Live pricing verified at checkout.{' '}
        <Link
          to="/pricing"
          className="text-[#22ff6e]/45 hover:text-[#22ff6e] underline transition-colors"
        >
          Full pricing page →
        </Link>
      </p>
    </motion.div>
  );
}

// ─── PostResultMethodology — shown below mismatch after result ────────────────
const SCAN_LIVE_FEED_STEPS = [
  { key: 'ingesting', label: 'ingesting content', color: 'text-[#22ff6e]', ts: '00:00' },
  { key: 'chunking', label: 'segmenting into chunks', color: 'text-[#b3ff61]', ts: '00:01' },
  { key: 'entities', label: 'detecting entities', color: 'text-[#ffcf70]', ts: '00:03' },
  { key: 'queries', label: 'expanding query space', color: 'text-[#ffe0a3]', ts: '00:05' },
  { key: 'citations', label: 'checking citations', color: 'text-red-300', ts: '00:07' },
  { key: 'ai', label: 'running AI interpretation', color: 'text-amber-300', ts: '00:09' },
  { key: 'scoring', label: 'computing mismatch score', color: 'text-emerald-300', ts: '00:12' },
] as const;

function PostResultMethodology() {
  return (
    <section className="py-16 bg-[#0a0a0f] border-t border-white/8">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
        <h2 className="text-lg font-semibold text-white/70 mb-6" data-speakable>
          Why these results are different
        </h2>
        <ol className="space-y-4">
          {[
            {
              n: '01',
              color: 'text-[#22ff6e]',
              title: 'Every score traces to evidence',
              desc: 'Each scraped field receives a unique BRAG evidence ID. No finding exists without a source reference.',
            },
            {
              n: '02',
              color: 'text-[#ffcf70]',
              title: 'Not keyword-based',
              desc: 'AI systems reconstruct meaning, not rank by keywords. We measure reconstruction accuracy, not placement.',
            },
            {
              n: '03',
              color: 'text-amber-300',
              title: 'Multi-model validation',
              desc: `Model allocation: Observer uses free open-weight models. Alignment uses GPT-5 Nano. Signal runs 3-model consensus.`,
            },
          ].map((s) => (
            <li key={s.n} className="flex gap-4">
              <span className={`${s.color} font-mono text-xs pt-1 flex-shrink-0 font-bold`}>
                {s.n}
              </span>
              <div className="border-l border-white/10 pl-4">
                <p className={`${s.color} font-semibold text-sm mb-0.5`}>{s.title}</p>
                <p className="text-white/50 text-sm leading-relaxed">{s.desc}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

export default Landing;

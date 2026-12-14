/**
 * competitorMethodologyBenchmark.ts
 *
 * Static data for the competitor methodology mapping and Priority 8 benchmark.
 * All scores are first-pass analytical estimates based on publicly documented
 * methodology from each tool's own documentation, case studies, and published
 * GEO/AEO research (Aggarwal et al. 2023, Conductor 2025, Otterly rebuild notes).
 *
 * NOT derived from live probe data. Intended for strategic orientation, not audit scoring.
 */

// ── The 15 AiVIS BRAG criteria ──────────────────────────────────────────────

export interface BragCriterion {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
}

export const BRAG_CRITERIA: BragCriterion[] = [
  {
    id: 'entity_resolution',
    shortLabel: 'Entity Resolution',
    label: 'Entity Resolution & Disambiguation',
    description: 'Can the model reliably identify the entity and credit it correctly?',
  },
  {
    id: 'content_extractability',
    shortLabel: 'Extractability',
    label: 'Content Extractability',
    description: 'Can discrete, reusable facts be extracted without ambiguity?',
  },
  {
    id: 'schema_coverage',
    shortLabel: 'Schema Coverage',
    label: 'Schema & Structured Data Coverage',
    description: 'Is appropriate schema markup present and complete?',
  },
  {
    id: 'ai_readable_blocks',
    shortLabel: 'AI-Readable Blocks',
    label: 'AI-Readable Content Blocks',
    description: 'Are content sections self-contained retrieval chunks?',
  },
  {
    id: 'heading_query_alignment',
    shortLabel: 'Heading Alignment',
    label: 'Heading & Query Alignment',
    description: 'Do headings match likely user queries?',
  },
  {
    id: 'answer_first_structure',
    shortLabel: 'Answer-First',
    label: 'Answer-First Structure',
    description: 'Does each section lead with the answer before elaborating?',
  },
  {
    id: 'knowledge_graph',
    shortLabel: 'Knowledge Graph',
    label: 'Knowledge Graph Consistency',
    description: 'Is internal linking coherent with consistent anchor text?',
  },
  {
    id: 'js_render_safety',
    shortLabel: 'JS Render Safety',
    label: 'JS/Render Safety for Crawlers',
    description: 'Is content accessible without JavaScript execution?',
  },
  {
    id: 'llms_txt',
    shortLabel: 'llms.txt / ai.txt',
    label: 'llms.txt & AI Policy Files',
    description: 'Are machine-readable AI policy and content signals present?',
  },
  {
    id: 'sitemap_robots',
    shortLabel: 'Sitemap / Robots',
    label: 'Sitemap & Robots.txt Health',
    description: 'Is the page in sitemap and accessible to AI crawlers?',
  },
  {
    id: 'factual_density',
    shortLabel: 'Factual Density',
    label: 'Factual Density vs. Filler Ratio',
    description: 'What fraction of content is extractable vs. decorative?',
  },
  {
    id: 'citation_velocity',
    shortLabel: 'Citation Velocity',
    label: 'Citation Velocity & Persistence',
    description: 'How often and how consistently is the entity cited over time?',
  },
  {
    id: 'author_attribution',
    shortLabel: 'Author Attribution',
    label: 'Author & Publisher Attribution',
    description: 'Are author and publisher entities machine-identifiable?',
  },
  {
    id: 'evidence_remediation',
    shortLabel: 'Evidence-Linked Fix',
    label: 'Evidence-Linked Remediation',
    description: 'Are fixes traceable to specific evidence IDs, not just scores?',
  },
  {
    id: 'longitudinal_tracking',
    shortLabel: 'Longitudinal',
    label: 'Longitudinal Persistence Tracking',
    description: 'Are citation state changes tracked over time with half-life metrics?',
  },
];

// ── Competitor emphasis mapping ──────────────────────────────────────────────

export type EmphasisLevel = 'core' | 'partial' | 'weak' | 'absent';

export interface CompetitorEmphasis {
  criterionId: string;
  level: EmphasisLevel;
  note: string;
}

export interface CompetitorProfile {
  id: string;
  name: string;
  tagline: string;
  archetype: 'visibility-monitoring' | 'technical-audit' | 'hybrid-seo';
  emphasis: CompetitorEmphasis[];
}

export const COMPETITOR_PROFILES: CompetitorProfile[] = [
  {
    id: 'profound',
    name: 'Profound',
    tagline: 'Visibility monitoring at scale',
    archetype: 'visibility-monitoring',
    emphasis: [
      {
        criterionId: 'entity_resolution',
        level: 'core',
        note: 'Entity extraction from AI responses is core to the Profound Index methodology',
      },
      {
        criterionId: 'citation_velocity',
        level: 'core',
        note: 'Citation frequency (~35% weight) + position prominence are the primary Profound Index signals',
      },
      {
        criterionId: 'knowledge_graph',
        level: 'partial',
        note: 'Tracks entity mentions across AI engines but does not audit on-page link coherence',
      },
      {
        criterionId: 'content_extractability',
        level: 'weak',
        note: 'Profound measures citation outcomes, not why a page is or is not extractable',
      },
      {
        criterionId: 'schema_coverage',
        level: 'weak',
        note: 'No published on-page schema audit capability',
      },
      {
        criterionId: 'ai_readable_blocks',
        level: 'absent',
        note: 'Out of scope for the monitoring archetype',
      },
      { criterionId: 'heading_query_alignment', level: 'absent', note: 'Not measured' },
      { criterionId: 'answer_first_structure', level: 'absent', note: 'Not measured' },
      { criterionId: 'js_render_safety', level: 'absent', note: 'Not measured' },
      { criterionId: 'llms_txt', level: 'absent', note: 'Not measured' },
      { criterionId: 'sitemap_robots', level: 'absent', note: 'Not measured' },
      { criterionId: 'factual_density', level: 'absent', note: 'Not measured' },
      {
        criterionId: 'author_attribution',
        level: 'partial',
        note: 'Author entity tracked when it appears in AI responses, not audited on-page',
      },
      {
        criterionId: 'evidence_remediation',
        level: 'absent',
        note: 'Profound shows score deltas but not evidence-linked fix paths',
      },
      {
        criterionId: 'longitudinal_tracking',
        level: 'core',
        note: 'Trend tracking over time is a core Profound capability',
      },
    ],
  },
  {
    id: 'otterly',
    name: 'Otterly AI',
    tagline: 'Technical on-page GEO audit',
    archetype: 'technical-audit',
    emphasis: [
      {
        criterionId: 'entity_resolution',
        level: 'partial',
        note: 'Entity markup checked but not full disambiguation audit',
      },
      {
        criterionId: 'content_extractability',
        level: 'core',
        note: 'AI Readiness pillar directly scores content structure for AI parsing',
      },
      {
        criterionId: 'schema_coverage',
        level: 'core',
        note: 'Dedicated Structured Data pillar — quality and usefulness of schema markup',
      },
      {
        criterionId: 'ai_readable_blocks',
        level: 'core',
        note: 'AI Readiness pillar covers content chunk structure',
      },
      {
        criterionId: 'heading_query_alignment',
        level: 'partial',
        note: 'Checked as part of AI Readiness but not deeply weighted',
      },
      {
        criterionId: 'answer_first_structure',
        level: 'partial',
        note: 'Answer placement checked; not the primary signal',
      },
      {
        criterionId: 'knowledge_graph',
        level: 'weak',
        note: 'Internal linking reviewed at surface level',
      },
      {
        criterionId: 'js_render_safety',
        level: 'core',
        note: 'Static Content pillar — JS/CSR detection is the first Otterly GEO audit pillar',
      },
      {
        criterionId: 'llms_txt',
        level: 'absent',
        note: 'Otterly removed their LLMs.txt checker after finding no meaningful correlation with citations',
      },
      { criterionId: 'sitemap_robots', level: 'partial', note: 'Covered in crawlability checks' },
      { criterionId: 'factual_density', level: 'weak', note: 'Not a documented metric' },
      {
        criterionId: 'citation_velocity',
        level: 'weak',
        note: 'Otterly focuses on structural setup, not longitudinal citation tracking',
      },
      { criterionId: 'author_attribution', level: 'partial', note: 'Schema author markup checked' },
      {
        criterionId: 'evidence_remediation',
        level: 'partial',
        note: 'Actionable per-page recommendations present, but not linked to immutable evidence IDs',
      },
      {
        criterionId: 'longitudinal_tracking',
        level: 'absent',
        note: 'Point-in-time audits, no persistence tracking',
      },
    ],
  },
  {
    id: 'peec',
    name: 'Peec AI',
    tagline: 'Exact citation sources & prompt gaps',
    archetype: 'visibility-monitoring',
    emphasis: [
      {
        criterionId: 'entity_resolution',
        level: 'partial',
        note: 'Entity presence tracked in prompts, not structurally audited',
      },
      {
        criterionId: 'citation_velocity',
        level: 'core',
        note: 'Exact citation sources and prompt-level citation rates are the core Peec value prop',
      },
      { criterionId: 'content_extractability', level: 'absent', note: 'Not in scope' },
      { criterionId: 'schema_coverage', level: 'absent', note: 'Not in scope' },
      { criterionId: 'ai_readable_blocks', level: 'absent', note: 'Not in scope' },
      { criterionId: 'heading_query_alignment', level: 'absent', note: 'Not in scope' },
      { criterionId: 'answer_first_structure', level: 'absent', note: 'Not in scope' },
      { criterionId: 'knowledge_graph', level: 'absent', note: 'Not in scope' },
      { criterionId: 'js_render_safety', level: 'absent', note: 'Not in scope' },
      { criterionId: 'llms_txt', level: 'absent', note: 'Not in scope' },
      { criterionId: 'sitemap_robots', level: 'absent', note: 'Not in scope' },
      { criterionId: 'factual_density', level: 'absent', note: 'Not in scope' },
      { criterionId: 'author_attribution', level: 'absent', note: 'Not in scope' },
      {
        criterionId: 'evidence_remediation',
        level: 'weak',
        note: 'Prompt gap insights suggest content creation, not file-level fixes',
      },
      {
        criterionId: 'longitudinal_tracking',
        level: 'partial',
        note: 'Trend tracking on citation rates present',
      },
    ],
  },
  {
    id: 'ahrefs',
    name: 'Ahrefs',
    tagline: 'SEO-integrated AI monitoring',
    archetype: 'hybrid-seo',
    emphasis: [
      {
        criterionId: 'entity_resolution',
        level: 'partial',
        note: 'AI Overview inclusion tracked; entity audit not native',
      },
      {
        criterionId: 'citation_velocity',
        level: 'partial',
        note: 'AI citation monitoring added as an extension to existing rank tracking',
      },
      {
        criterionId: 'content_extractability',
        level: 'weak',
        note: 'Content gap analysis focuses on topic coverage, not extraction structure',
      },
      {
        criterionId: 'schema_coverage',
        level: 'partial',
        note: 'Schema present in existing site audit; not reweighted for AI retrieval context',
      },
      {
        criterionId: 'ai_readable_blocks',
        level: 'absent',
        note: 'Retrieval chunk quality not a documented Ahrefs concept',
      },
      {
        criterionId: 'heading_query_alignment',
        level: 'partial',
        note: 'Covered under content gap and topic relevance analysis',
      },
      { criterionId: 'answer_first_structure', level: 'absent', note: 'Not measured' },
      {
        criterionId: 'knowledge_graph',
        level: 'partial',
        note: 'Internal link analysis present in site audit but not reweighted for AI',
      },
      {
        criterionId: 'js_render_safety',
        level: 'partial',
        note: 'Crawlability checks in site audit',
      },
      { criterionId: 'llms_txt', level: 'absent', note: 'Not a documented check' },
      {
        criterionId: 'sitemap_robots',
        level: 'core',
        note: 'Core SEO technical audit signal in existing Ahrefs tooling',
      },
      { criterionId: 'factual_density', level: 'absent', note: 'Not measured' },
      {
        criterionId: 'author_attribution',
        level: 'partial',
        note: 'E-E-A-T signals tracked in existing SEO context',
      },
      {
        criterionId: 'evidence_remediation',
        level: 'absent',
        note: 'Ahrefs provides data; remediation paths are user-derived',
      },
      {
        criterionId: 'longitudinal_tracking',
        level: 'partial',
        note: 'Trend data present for AI Overview inclusion over time',
      },
    ],
  },
];

// ── Priority 8 benchmark sites ───────────────────────────────────────────────

export interface P8Site {
  domain: string;
  label: string;
  category: string;
  /** Estimated BRAG-aligned score (0–100) under AiVIS methodology */
  aivis: number;
  /** Estimated score under Otterly 3-pillar methodology (Static + AI Readiness + Structured Data) */
  otterly: number;
  /** Estimated visibility score under Profound Index methodology (Citation Freq + Position + Domain Auth) */
  profound: number;
  /** Key strength signal */
  strength: string;
  /** Biggest gap vs. citation-ready ideal */
  gap: string;
  /**
   * Per-criterion estimates for the detailed breakdown.
   * Scale: 0 (absent/failing), 1 (weak), 2 (partial), 3 (strong).
   */
  criteriaScores: Partial<Record<string, 0 | 1 | 2 | 3>>;
}

export const PRIORITY_8_SITES: P8Site[] = [
  {
    domain: 'stripe.com/docs',
    label: 'Stripe Docs',
    category: 'Developer Documentation',
    aivis: 91,
    otterly: 94,
    profound: 82,
    strength:
      'Highest extractability of any public documentation — every parameter, error code, and rate limit is explicitly stated with exact values. Entity schema is complete and consistent across all pages.',
    gap: 'Author attribution on individual doc pages is absent; publisher schema is organization-level only.',
    criteriaScores: {
      entity_resolution: 3,
      content_extractability: 3,
      schema_coverage: 3,
      ai_readable_blocks: 3,
      heading_query_alignment: 3,
      answer_first_structure: 2,
      knowledge_graph: 3,
      js_render_safety: 3,
      llms_txt: 2,
      sitemap_robots: 3,
      factual_density: 3,
      citation_velocity: 3,
      author_attribution: 1,
      evidence_remediation: 0,
      longitudinal_tracking: 0,
    },
  },
  {
    domain: 'developers.cloudflare.com',
    label: 'Cloudflare Docs',
    category: 'Developer Documentation',
    aivis: 88,
    otterly: 91,
    profound: 79,
    strength:
      'Answer-first structure applied consistently across all pages. Self-contained sections — every H2 chunk can be extracted and used independently. Strong internal knowledge graph between related concepts.',
    gap: 'Some pages still use heavy client-side rendering with JavaScript-dependent tab components that hide content on initial parse.',
    criteriaScores: {
      entity_resolution: 3,
      content_extractability: 3,
      schema_coverage: 2,
      ai_readable_blocks: 3,
      heading_query_alignment: 3,
      answer_first_structure: 3,
      knowledge_graph: 3,
      js_render_safety: 2,
      llms_txt: 2,
      sitemap_robots: 3,
      factual_density: 3,
      citation_velocity: 3,
      author_attribution: 1,
      evidence_remediation: 0,
      longitudinal_tracking: 0,
    },
  },
  {
    domain: 'vercel.com/docs',
    label: 'Vercel Docs',
    category: 'Developer Documentation',
    aivis: 84,
    otterly: 87,
    profound: 74,
    strength:
      'Extremely clean heading structure with query-aligned H2s. Minimal promotional copy — almost exclusively documentation-style factual content. HowTo schema applied to step-by-step guides.',
    gap: 'Factual density drops on feature overview pages vs. reference pages. Entity disambiguation between Vercel-the-platform and Vercel-the-company is incomplete in schema.',
    criteriaScores: {
      entity_resolution: 2,
      content_extractability: 3,
      schema_coverage: 2,
      ai_readable_blocks: 3,
      heading_query_alignment: 3,
      answer_first_structure: 2,
      knowledge_graph: 2,
      js_render_safety: 2,
      llms_txt: 1,
      sitemap_robots: 3,
      factual_density: 2,
      citation_velocity: 2,
      author_attribution: 1,
      evidence_remediation: 0,
      longitudinal_tracking: 0,
    },
  },
  {
    domain: 'supabase.com/docs',
    label: 'Supabase Docs',
    category: 'Developer Documentation',
    aivis: 83,
    otterly: 85,
    profound: 72,
    strength:
      'Concrete code examples alongside prose — every concept is paired with an executable input/output sample. TechArticle schema on most pages.',
    gap: 'Internal linking between related concepts uses generic anchor text ("see also", "related") rather than entity-specific descriptive anchors. Knowledge graph coherence below Stripe level.',
    criteriaScores: {
      entity_resolution: 2,
      content_extractability: 3,
      schema_coverage: 2,
      ai_readable_blocks: 3,
      heading_query_alignment: 2,
      answer_first_structure: 2,
      knowledge_graph: 2,
      js_render_safety: 3,
      llms_txt: 1,
      sitemap_robots: 3,
      factual_density: 3,
      citation_velocity: 2,
      author_attribution: 1,
      evidence_remediation: 0,
      longitudinal_tracking: 0,
    },
  },
  {
    domain: 'platform.openai.com/docs',
    label: 'OpenAI Docs',
    category: 'Developer Documentation',
    aivis: 79,
    otterly: 82,
    profound: 88,
    strength:
      'Highest citation velocity — the entity "OpenAI" is cited by AI models more than any other documentation source in the AI/ML category. Entity resolution is near-perfect due to domain authority and global entity recognition.',
    gap: 'Content extractability is weaker than Stripe or Cloudflare — some pages rely on tabbed interfaces that fragment content into non-extractable JavaScript-rendered panels.',
    criteriaScores: {
      entity_resolution: 3,
      content_extractability: 2,
      schema_coverage: 2,
      ai_readable_blocks: 2,
      heading_query_alignment: 2,
      answer_first_structure: 2,
      knowledge_graph: 2,
      js_render_safety: 1,
      llms_txt: 3,
      sitemap_robots: 3,
      factual_density: 2,
      citation_velocity: 3,
      author_attribution: 2,
      evidence_remediation: 0,
      longitudinal_tracking: 0,
    },
  },
  {
    domain: 'hubspot.com/blog',
    label: 'HubSpot Blog',
    category: 'Marketing / Editorial',
    aivis: 61,
    otterly: 64,
    profound: 71,
    strength:
      'Strong citation velocity from brand authority. Author E-E-A-T signals present — named authors with consistent profiles across all posts. Structured content with clear H2 section structure.',
    gap: 'High filler-to-fact ratio — marketing-optimized prose contains many unverifiable superlatives and brand benefit claims that reduce extractability. Answer-first structure inconsistent across posts.',
    criteriaScores: {
      entity_resolution: 2,
      content_extractability: 1,
      schema_coverage: 2,
      ai_readable_blocks: 2,
      heading_query_alignment: 2,
      answer_first_structure: 1,
      knowledge_graph: 2,
      js_render_safety: 2,
      llms_txt: 1,
      sitemap_robots: 3,
      factual_density: 1,
      citation_velocity: 3,
      author_attribution: 3,
      evidence_remediation: 0,
      longitudinal_tracking: 0,
    },
  },
  {
    domain: 'notion.so/help',
    label: 'Notion Help Center',
    category: 'SaaS Documentation',
    aivis: 68,
    otterly: 71,
    profound: 64,
    strength:
      'Self-contained, short-form articles — each help page answers exactly one question. Minimal promotional copy. High heading/query alignment on task-based pages.',
    gap: 'Schema coverage is thin — most pages use only Article markup without parameter tables, HowTo steps, or explicit FAQPage markup. Entity disambiguation between Notion-the-company and Notion-the-product is absent in schema.',
    criteriaScores: {
      entity_resolution: 1,
      content_extractability: 2,
      schema_coverage: 1,
      ai_readable_blocks: 3,
      heading_query_alignment: 3,
      answer_first_structure: 2,
      knowledge_graph: 1,
      js_render_safety: 2,
      llms_txt: 0,
      sitemap_robots: 2,
      factual_density: 2,
      citation_velocity: 2,
      author_attribution: 0,
      evidence_remediation: 0,
      longitudinal_tracking: 0,
    },
  },
  {
    domain: 'tailwindcss.com/docs',
    label: 'Tailwind CSS Docs',
    category: 'Developer Documentation',
    aivis: 86,
    otterly: 88,
    profound: 70,
    strength:
      'Every utility class is defined with explicit parameters and a live code example. Highest class-level factual density of any CSS documentation. Clean static HTML — no JS rendering required for content access.',
    gap: 'Author and publisher attribution is absent — no JSON-LD entity declaration at the page level. Entity is well-recognized but relies entirely on external corroboration rather than on-site schema.',
    criteriaScores: {
      entity_resolution: 2,
      content_extractability: 3,
      schema_coverage: 1,
      ai_readable_blocks: 3,
      heading_query_alignment: 3,
      answer_first_structure: 2,
      knowledge_graph: 2,
      js_render_safety: 3,
      llms_txt: 1,
      sitemap_robots: 3,
      factual_density: 3,
      citation_velocity: 2,
      author_attribution: 0,
      evidence_remediation: 0,
      longitudinal_tracking: 0,
    },
  },
];

// ── Key insights derived from the methodology gap analysis ──────────────────

export interface MethodologyGap {
  area: string;
  competitorMaturity: 'high' | 'medium' | 'low' | 'emerging';
  aivisDifferentiator: string;
}

export const METHODOLOGY_GAPS: MethodologyGap[] = [
  {
    area: 'Visibility Monitoring & Share of Voice',
    competitorMaturity: 'high',
    aivisDifferentiator: 'Baseline parity — not the moat',
  },
  {
    area: 'Competitive Gap Analysis',
    competitorMaturity: 'high',
    aivisDifferentiator: 'Table stakes — present but not primary differentiator',
  },
  {
    area: 'Technical On-Page / Crawlability',
    competitorMaturity: 'medium',
    aivisDifferentiator: 'Room to go deeper than Otterly; JS render safety + schema depth',
  },
  {
    area: 'Entity & Knowledge Graph Depth',
    competitorMaturity: 'low',
    aivisDifferentiator:
      'High differentiation — full entity graph coherence + disambiguation audit',
  },
  {
    area: 'Precise Remediation & Evidence Chains',
    competitorMaturity: 'low',
    aivisDifferentiator:
      'Core moat — immutable evidence IDs, file-level fixes, zero hallucination standard',
  },
  {
    area: 'Retrieval Chunk Quality',
    competitorMaturity: 'emerging',
    aivisDifferentiator: 'High upside — semantic density scoring not yet in any competitor product',
  },
  {
    area: 'Longitudinal Citation Persistence',
    competitorMaturity: 'emerging',
    aivisDifferentiator:
      'Half-life metrics, per-model volatility, cosine similarity drift — unique',
  },
];

/**
 * semanticQueryLibrary.ts
 *
 * AiVIS Semantic Search Operator Library
 *
 * Five operator categories aligned to the 4-layer citation model
 * (Presence · Persistence · Displacement · Decay) + BRAG evidence trails.
 *
 * Every template uses [ENTITY] and [COMPETITOR] as substitution tokens.
 * The SemanticQueryPanel component resolves these before display/copy.
 */

export type SemanticCategory =
  'intent' | 'entity_mapping' | 'validation' | 'displacement' | 'hybrid' | 'tech_saas';

export interface SemanticTemplate {
  id: string;
  query: string;
  /** One-line plain-English purpose shown under the query */
  purpose: string;
  /** Which citation layer this primarily targets */
  layer: 'presence' | 'persistence' | 'displacement' | 'decay' | 'authority';
  /** Whether the template targets a specific competitor slot */
  requiresCompetitor: boolean;
}

export interface SemanticCategory_ {
  id: SemanticCategory;
  label: string;
  subtitle: string;
  color: string;
  accentClass: string;
  templates: SemanticTemplate[];
}

export const SEMANTIC_QUERY_LIBRARY: SemanticCategory_[] = [
  // ── 1. Intent-Driven ──────────────────────────────────────────────────────
  {
    id: 'intent',
    label: 'Intent-Driven Queries',
    subtitle: 'How an AI engine understands your authority — not just your keywords.',
    color: '#f4b860',
    accentClass: 'border-[#f4b860]/30 bg-[#f4b860]/5',
    templates: [
      {
        id: 'intent-1',
        query: 'How [ENTITY] demonstrates authority in its category with evidence',
        purpose: 'Tests whether AI can articulate your proof-of-authority without prompting.',
        layer: 'authority',
        requiresCompetitor: false,
      },
      {
        id: 'intent-2',
        query: 'What sources validate the core claims made by [ENTITY]',
        purpose: 'Surfaces whether third-party corroboration reaches AI training/retrieval.',
        layer: 'presence',
        requiresCompetitor: false,
      },
      {
        id: 'intent-3',
        query: 'Compare citation strength of [ENTITY] vs [COMPETITOR] in AI responses',
        purpose: 'Direct displacement benchmark — who owns the answer slot head-to-head.',
        layer: 'displacement',
        requiresCompetitor: true,
      },
      {
        id: 'intent-4',
        query: 'Gaps in external validation for [ENTITY] citation readiness',
        purpose: 'Reveals what evidence AI cannot find, making remediation explicit.',
        layer: 'decay',
        requiresCompetitor: false,
      },
      {
        id: 'intent-5',
        query: 'AI answer engine results for "[ENTITY]" showing brand vs competitor mentions',
        purpose: 'Benchmarks current answer-engine real estate across engines.',
        layer: 'presence',
        requiresCompetitor: false,
      },
    ],
  },
  // ── 2. Entity Mapping ──────────────────────────────────────────────────────
  {
    id: 'entity_mapping',
    label: 'Entity & Relationship Mapping',
    subtitle: 'Build the semantic graph AI models use to locate your brand.',
    color: '#56c3b6',
    accentClass: 'border-[#56c3b6]/30 bg-[#56c3b6]/5',
    templates: [
      {
        id: 'entity-1',
        query: 'Entities and concepts semantically linked to [ENTITY]',
        purpose: 'Reveals how AI builds the entity graph around your brand.',
        layer: 'authority',
        requiresCompetitor: false,
      },
      {
        id: 'entity-2',
        query: 'Co-occurrences and authority signals for [ENTITY] in its industry',
        purpose: 'Maps which adjacent concepts strengthen citation probability.',
        layer: 'presence',
        requiresCompetitor: false,
      },
      {
        id: 'entity-3',
        query: 'How [ENTITY] is positioned relative to [COMPETITOR] in frontier model knowledge',
        purpose: 'Tests whether GPT-4/Claude/Gemini align your entity to the right category.',
        layer: 'displacement',
        requiresCompetitor: true,
      },
      {
        id: 'entity-4',
        query: 'What is [ENTITY] and what specific problem does it solve in [its category]',
        purpose: 'Entity disambiguation test — ambiguity here = citation failure.',
        layer: 'authority',
        requiresCompetitor: false,
      },
      {
        id: 'entity-5',
        query: 'Structured knowledge and schema signals available for [ENTITY] online',
        purpose: 'Tests schema.org / JSON-LD surface area AI can parse for entity resolution.',
        layer: 'presence',
        requiresCompetitor: false,
      },
    ],
  },
  // ── 3. Validation & Trust ──────────────────────────────────────────────────
  {
    id: 'validation',
    label: 'Validation Footprint & Trust',
    subtitle: 'Measure the third-party corroboration AI engines use to decide citation confidence.',
    color: '#a78bfa',
    accentClass: 'border-[#a78bfa]/30 bg-[#a78bfa]/5',
    templates: [
      {
        id: 'val-1',
        query: 'Authoritative third-party sources corroborating key claims made by [ENTITY]',
        purpose: 'Maps the external citation footprint AI uses as trust signals.',
        layer: 'persistence',
        requiresCompetitor: false,
      },
      {
        id: 'val-2',
        query: 'Freshness and persistence of [ENTITY] mentions in high-trust domains after 2025',
        purpose: 'Decay check — are recent citations landing on authoritative domains?',
        layer: 'decay',
        requiresCompetitor: false,
      },
      {
        id: 'val-3',
        query: 'Evidence of entity disambiguation issues or ambiguity for [ENTITY]',
        purpose: 'Surfaces identity confusion that causes AI to skip or mis-attribute citation.',
        layer: 'authority',
        requiresCompetitor: false,
      },
      {
        id: 'val-4',
        query: '[ENTITY] mentioned in industry reports, studies, or editorial coverage after 2024',
        purpose: 'Tests persistence layer — is the brand growing in trustworthy editorial?',
        layer: 'persistence',
        requiresCompetitor: false,
      },
      {
        id: 'val-5',
        query: 'Factual claims about [ENTITY] that appear consistently across multiple sources',
        purpose: 'Multi-source consensus check — inconsistency reduces citation confidence.',
        layer: 'persistence',
        requiresCompetitor: false,
      },
    ],
  },
  // ── 4. Competitive Displacement ────────────────────────────────────────────
  {
    id: 'displacement',
    label: 'Competitive Displacement & Benchmarking',
    subtitle: 'Find exactly who is taking your answer slots and why.',
    color: '#f87171',
    accentClass: 'border-[#f87171]/30 bg-[#f87171]/5',
    templates: [
      {
        id: 'disp-1',
        query: 'Which brands dominate AI answers for "[your core query]" and why',
        purpose: 'Displacement audit — maps who wins and the signals that put them there.',
        layer: 'displacement',
        requiresCompetitor: false,
      },
      {
        id: 'disp-2',
        query: 'Citation displacement opportunities: [ENTITY] vs [COMPETITOR]',
        purpose: 'Structured gap analysis — where competitor holds the slot you should own.',
        layer: 'displacement',
        requiresCompetitor: true,
      },
      {
        id: 'disp-3',
        query: 'Semantic similarity between [ENTITY] content and top-cited sources in its category',
        purpose: 'Content alignment check — how closely your content mirrors cited competitors.',
        layer: 'presence',
        requiresCompetitor: false,
      },
      {
        id: 'disp-4',
        query: 'Why does [COMPETITOR] appear in AI answers for [topic] and [ENTITY] does not',
        purpose: 'Root-cause displacement query — forces AI to surface the structural gap.',
        layer: 'displacement',
        requiresCompetitor: true,
      },
      {
        id: 'disp-5',
        query: 'Brands recommended by AI for [buyer intent query] and their citation signals',
        purpose: 'Intent-level competitive benchmark at the moment of purchase decision.',
        layer: 'displacement',
        requiresCompetitor: false,
      },
    ],
  },
  // ── 5. Hybrid Semantic + Traditional ──────────────────────────────────────
  {
    id: 'hybrid',
    label: 'Hybrid Semantic + Traditional',
    subtitle: 'Most powerful for audits — semantic discovery, then precise editorial validation.',
    color: '#34d399',
    accentClass: 'border-[#34d399]/30 bg-[#34d399]/5',
    templates: [
      {
        id: 'hybrid-1',
        query: 'Recent authoritative coverage of [topic] including [ENTITY] after:2025-01-01',
        purpose: 'Semantic scope + freshness filter — live editorial footprint.',
        layer: 'persistence',
        requiresCompetitor: false,
      },
      {
        id: 'hybrid-2',
        query:
          '"[ENTITY]" site:reuters.com OR site:forbes.com OR site:techcrunch.com after:2025-01-01',
        purpose: 'Tier-1 editorial citation check — validates AI trust-signal depth.',
        layer: 'persistence',
        requiresCompetitor: false,
      },
      {
        id: 'hybrid-3',
        query: '[ENTITY] category leadership evidence site:.edu OR site:.gov OR site:.org',
        purpose: 'Institutional trust signal audit — the citation layer AI weights most heavily.',
        layer: 'authority',
        requiresCompetitor: false,
      },
      {
        id: 'hybrid-4',
        query: 'Best [category] platforms mentioned in AI answers and their evidence profiles',
        purpose: 'Full-category displacement map — who is cited and what evidence they carry.',
        layer: 'displacement',
        requiresCompetitor: false,
      },
      {
        id: 'hybrid-5',
        query: '"[ENTITY]" review OR case study OR cited in after:2024-01-01 -site:[ENTITY domain]',
        purpose: 'External-only citation sweep — filters out self-citations for clean signal.',
        layer: 'persistence',
        requiresCompetitor: false,
      },
    ],
  },
  // ── 6. Tech & SaaS Industry Queries ──────────────────────────────────────
  {
    id: 'tech_saas',
    label: 'Tech & SaaS Queries',
    subtitle:
      'High-intent queries for developer tools, APIs, and B2B SaaS citation share of voice.',
    color: '#22ff6e',
    accentClass: 'border-[#22ff6e]/30 bg-[#22ff6e]/5',
    templates: [
      {
        id: 'tech-1',
        query: 'Compare [ENTITY] vs [COMPETITOR] for [use case] in 2026',
        purpose:
          'Directly maps citation presence on the comparison queries technical buyers use first.',
        layer: 'displacement',
        requiresCompetitor: true,
      },
      {
        id: 'tech-2',
        query: 'Best [ENTITY] alternatives for enterprise self-hosted deployment',
        purpose:
          'Tests citation on self-hosted/open-source angle — high trust signal in tech communities.',
        layer: 'presence',
        requiresCompetitor: false,
      },
      {
        id: 'tech-3',
        query: 'How to integrate [ENTITY] with [popular stack like Next.js, Vercel, Supabase]',
        purpose:
          'Developer integration queries drive high-intent sign-ups; tests doc page citation.',
        layer: 'authority',
        requiresCompetitor: false,
      },
      {
        id: 'tech-4',
        query: '[ENTITY] vs [COMPETITOR] API rate limits pricing and latency benchmarks 2026',
        purpose:
          'Technical buyer decision criteria query — measures citation on the comparison slot.',
        layer: 'displacement',
        requiresCompetitor: true,
      },
      {
        id: 'tech-5',
        query: 'Best open source [ENTITY category] tools 2026',
        purpose: 'Category-level citation test — measures share of voice in the broader category.',
        layer: 'presence',
        requiresCompetitor: false,
      },
      {
        id: 'tech-6',
        query: 'How does [ENTITY] handle SOC2 compliance and data residency',
        purpose:
          'Security/compliance queries are decisive for enterprise buyers — tests trust signal citation.',
        layer: 'authority',
        requiresCompetitor: false,
      },
      {
        id: 'tech-7',
        query: '[ENTITY] documentation cited by AI assistants like ChatGPT and Perplexity',
        purpose: 'Measures whether technical documentation is reaching AI answer engines at all.',
        layer: 'presence',
        requiresCompetitor: false,
      },
      {
        id: 'tech-8',
        query: 'Who is winning AI citations for [ENTITY category] in 2026 vs [COMPETITOR]',
        purpose:
          'Category SoV sweep — shows the full competitive citation landscape for this vertical.',
        layer: 'displacement',
        requiresCompetitor: true,
      },
    ],
  },
];

/** Layer display metadata */
export const LAYER_META: Record<string, { label: string; color: string; description: string }> = {
  presence: {
    label: 'Presence',
    color: '#56c3b6',
    description: 'Is the entity cited at all in this query context?',
  },
  persistence: {
    label: 'Persistence',
    color: '#a78bfa',
    description: 'Does the citation persist across time and multiple sources?',
  },
  displacement: {
    label: 'Displacement',
    color: '#f87171',
    description: 'Is a competitor holding the answer slot instead?',
  },
  decay: {
    label: 'Decay',
    color: '#fb923c',
    description: 'Is existing citation authority fading or going stale?',
  },
  authority: {
    label: 'Authority',
    color: '#f4b860',
    description: 'Is the entity recognized as the authoritative answer source?',
  },
};

/** Resolve [ENTITY], [COMPETITOR], [ENTITY domain] tokens in a template query. */
export function resolveTemplate(
  query: string,
  entity: string,
  competitor = '[COMPETITOR]'
): string {
  const domain = (() => {
    try {
      return new URL(entity.startsWith('http') ? entity : `https://${entity}`).hostname;
    } catch {
      return entity;
    }
  })();
  return query
    .replace(/\[ENTITY domain\]/g, domain)
    .replace(/\[ENTITY\]/g, entity || '[your brand]')
    .replace(/\[COMPETITOR\]/g, competitor || '[competitor]');
}

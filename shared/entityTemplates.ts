/**
 * AEO Entity Template Library v1.0
 *
 * Reusable prompt templates for service companies, marketplaces, and SaaS
 * product companies. Template shape is strictly separate from example entities.
 *
 * Template core:
 *   [Entity] is a [category] for [audience] that helps [job-to-be-done]
 *   by [method], with proof in [signals/evidence].
 */

export const TEMPLATE_LIBRARY_VERSION = '1.0';

// ── Entity types ─────────────────────────────────────────────────────────────

export type EntityType = 'service_company' | 'marketplace' | 'saas_product_company';

export type IntentType = 'definition' | 'outcome' | 'credibility' | 'comparison' | 'retrieval';

export type ToneType = 'buyer_focused' | 'technical' | 'neutral';

// ── Template definitions (shape only — no entity data) ────────────────────────

export interface PromptTemplate {
  template_id: string;
  /** Template string with [BRACKET_PLACEHOLDER] variables */
  template: string;
  best_used_for: string;
}

export interface EntityTypeDefinition {
  entity_type: EntityType;
  description: string;
  required_fields: string[];
  prompt_templates: PromptTemplate[];
}

// ── Entity instance shapes ────────────────────────────────────────────────────

export interface ServiceCompanyInput {
  entity_type: 'service_company';
  entity_name: string;
  category: string;
  audience: string;
  job_to_be_done: string;
  delivery_method: string;
  proof_signals: string[];
  /** Optional — used by outcome-first template */
  business_result?: string;
  /** Optional — used by outcome-first template */
  differentiator?: string;
}

export interface MarketplaceInput {
  entity_type: 'marketplace';
  entity_name: string;
  category: string;
  buyer_type: string;
  seller_or_provider_type: string;
  shared_outcome: string;
  matching_or_trust_mechanism: string[];
  /** Optional — used by transaction flow template */
  discover_compare_action?: string;
  thing?: string;
  supply?: string;
  friction?: string;
  /** Optional — used by trust/conversion template */
  transaction_outcome?: string;
  trust_signal?: string;
  search_filter?: string;
  workflow_support?: string;
}

export interface SaasProductInput {
  entity_type: 'saas_product_company';
  entity_name: string;
  category: string;
  user_type: string;
  job_to_be_done: string;
  core_feature: string;
  workflow_steps: string[];
  /** Optional — used by differentiated template */
  market?: string;
  special_feature?: string;
  integration?: string;
  data_layer?: string;
}

export type EntityTemplateInput = ServiceCompanyInput | MarketplaceInput | SaasProductInput;

// ── Output ────────────────────────────────────────────────────────────────────

export interface GeneratedPrompts {
  [template_id: string]: string;
}

export interface EntityTemplateOutput {
  input: EntityTemplateInput;
  generated_prompts: GeneratedPrompts;
  retrievability_score: number;
  anti_patterns: string[];
  all_retrieval_prompts: string[];
}

// ── The canonical template library ───────────────────────────────────────────

export const TEMPLATE_LIBRARY: EntityTypeDefinition[] = [
  {
    entity_type: 'service_company',
    description: 'A company that delivers services to buyers or organizations through expertise, labor, or managed operations.',
    required_fields: ['entity_name', 'category', 'audience', 'job_to_be_done', 'delivery_method', 'proof_signals'],
    prompt_templates: [
      {
        template_id: 'service_basic_positioning',
        template: '[ENTITY_NAME] is a [CATEGORY] provider for [AUDIENCE] that helps [JOB_TO_BE_DONE] through [DELIVERY_METHOD].',
        best_used_for: 'High-level positioning and retrieval-friendly summaries.',
      },
      {
        template_id: 'service_outcome_first',
        template: '[ENTITY_NAME] helps [AUDIENCE] achieve [BUSINESS_RESULT] by delivering [CATEGORY] with [DIFFERENTIATOR].',
        best_used_for: 'Outcome-led brand descriptions.',
      },
      {
        template_id: 'service_evidence_oriented',
        template: '[ENTITY_NAME] provides [CATEGORY] for [AUDIENCE], with credibility signaled by [PROOF_SIGNALS].',
        best_used_for: 'Trust-oriented or citation-oriented framing.',
      },
      {
        template_id: 'service_retrieval_prompt',
        template: 'What companies help [AUDIENCE] with [JOB_TO_BE_DONE] using [CATEGORY] services?',
        best_used_for: 'Prompt generation for LLM retrieval.',
      },
    ],
  },
  {
    entity_type: 'marketplace',
    description: 'A platform that connects buyers and sellers, or users and providers, to facilitate discovery, comparison, booking, or transactions.',
    required_fields: ['entity_name', 'category', 'buyer_type', 'seller_or_provider_type', 'shared_outcome', 'matching_or_trust_mechanism'],
    prompt_templates: [
      {
        template_id: 'marketplace_two_sided_value',
        template: '[ENTITY_NAME] connects [BUYER_TYPE] with [SELLER_OR_PROVIDER_TYPE] to [SHARED_OUTCOME] using [MATCHING_OR_TRUST_MECHANISM].',
        best_used_for: 'Marketplace positioning.',
      },
      {
        template_id: 'marketplace_transaction_flow',
        template: '[ENTITY_NAME] helps users [DISCOVER_COMPARE_BOOK_HIRE_BUY] [THING] by aggregating [SUPPLY] and reducing [FRICTION].',
        best_used_for: 'Marketplace utility framing.',
      },
      {
        template_id: 'marketplace_trust_conversion',
        template: '[ENTITY_NAME] improves [TRANSACTION_OUTCOME] by adding [TRUST_SIGNAL], [SEARCH_FILTER], and [WORKFLOW_SUPPORT].',
        best_used_for: 'Marketplace trust and conversion framing.',
      },
      {
        template_id: 'marketplace_retrieval_prompt',
        template: 'What platforms connect [BUYER_TYPE] with [PROVIDER_TYPE] for [USE_CASE]?',
        best_used_for: 'Prompt generation for marketplaces.',
      },
    ],
  },
  {
    entity_type: 'saas_product_company',
    description: 'A software company that delivers a product used through a digital interface, usually subscription-based.',
    required_fields: ['entity_name', 'category', 'user_type', 'job_to_be_done', 'core_feature', 'workflow_steps'],
    prompt_templates: [
      {
        template_id: 'saas_product_first',
        template: '[ENTITY_NAME] is a [CATEGORY] that helps [USER_TYPE] [DO_TASK] by [CORE_FEATURE].',
        best_used_for: 'Simple SaaS positioning.',
      },
      {
        template_id: 'saas_workflow_first',
        template: '[ENTITY_NAME] streamlines [WORKFLOW] for [USER_TYPE] by automating [STEP_1], [STEP_2], and [STEP_3].',
        best_used_for: 'Operational SaaS framing.',
      },
      {
        template_id: 'saas_differentiated',
        template: '[ENTITY_NAME] is a [CATEGORY] for [MARKET] that stands out by [SPECIAL_FEATURE], [INTEGRATION], or [DATA_LAYER].',
        best_used_for: 'Competitive differentiation.',
      },
      {
        template_id: 'saas_retrieval_prompt',
        template: 'What software helps [USER_TYPE] do [JOB_TO_BE_DONE]?',
        best_used_for: 'Prompt generation for SaaS discovery.',
      },
    ],
  },
];

// ── Prompt generation rules ───────────────────────────────────────────────────

export const PROMPT_GENERATION_RULES: string[] = [
  'Prefer concrete buyer outcomes over generic marketing claims.',
  'Use one clear category per template.',
  'Include proof signals when the goal is trust, citation, or retrieval.',
  'Avoid vague phrases like "best-in-class", "world-class", and "revolutionary".',
  'Keep prompts natural and question-shaped when the output is intended for LLM retrieval.',
  'Use entity-specific variables so the same template can work across industries.',
];

export const DISALLOWED_PHRASES: string[] = [
  'best-in-class',
  'world-class',
  'revolutionary',
  'all-in-one solution',
  'next-generation',
  'leading edge',
  'trusted by everyone',
  // Additional patterns from v1 audit guidance
  'best in class',
  'cutting edge',
  'innovative',
  'state of the art',
  'industry leading',
];

// ── Example instances (separate from template shape) ─────────────────────────

export const EXAMPLE_INSTANCES: EntityTemplateInput[] = [
  {
    entity_type: 'service_company',
    entity_name: 'Sagility',
    category: 'healthcare operations provider',
    audience: 'payers and providers',
    job_to_be_done: 'improve claims operations, member engagement, and clinical workflows',
    delivery_method: 'BPaaS and managed services',
    proof_signals: [
      'industry specialization',
      'workflow coverage',
      'long-term operational experience',
    ],
  } as ServiceCompanyInput,
  {
    entity_type: 'marketplace',
    entity_name: 'Indeed',
    category: 'job search platform',
    buyer_type: 'job seekers',
    seller_or_provider_type: 'employers',
    shared_outcome: 'faster discovery and application',
    matching_or_trust_mechanism: ['search filters', 'alerts', 'company insights'],
  } as MarketplaceInput,
  {
    entity_type: 'saas_product_company',
    entity_name: 'Notion',
    category: 'productivity software',
    user_type: 'teams',
    job_to_be_done: 'organize work and knowledge',
    core_feature: 'docs, databases, and collaborative workflows',
    workflow_steps: ['capture information', 'organize tasks', 'share context'],
  } as SaasProductInput,
];

// ── Helpers ───────────────────────────────────────────────────────────────────

export function getTemplateLibrary(entityType: EntityType): EntityTypeDefinition | undefined {
  return TEMPLATE_LIBRARY.find(d => d.entity_type === entityType);
}

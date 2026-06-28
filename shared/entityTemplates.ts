/**
 * AEO Entity Template Library v1.1
 *
 * Source of truth for entity template shapes, validation rules, and the
 * versioned prompt registry. Template shape is strictly separate from example
 * entity instances.
 *
 * Template core:
 *   [Entity] is a [category] for [audience] that helps [job-to-be-done]
 *   by [method], with proof in [signals/evidence].
 */

export const TEMPLATE_LIBRARY_VERSION = '1.1';

// ── Enums ─────────────────────────────────────────────────────────────────────

export type EntityType = 'service_company' | 'marketplace' | 'saas_product_company';

/** The query intent the prompt should simulate */
export type IntentType =
  | 'definition'
  | 'comparison'
  | 'evaluation'
  | 'how_to'
  | 'discovery'
  | 'workflow'
  | 'trust';

export type ToneType =
  | 'neutral'
  | 'conversational'
  | 'technical'
  | 'executive'
  | 'buyer_focused';

/** Marketplace transaction verbs */
export type TransactionType = 'discover' | 'compare' | 'book' | 'hire' | 'buy' | 'rent' | 'apply';

// ── Template definitions (shape only — no entity data) ────────────────────────

export interface PromptTemplate {
  template_id: string;
  /** Template string with [BRACKET_PLACEHOLDER] variables */
  template: string;
  best_used_for: string;
  /** Anti-patterns that must never appear in rendered output */
  exclusions?: string[];
}

export interface EntityTypeDefinition {
  entity_type: EntityType;
  description: string;
  required_fields: string[];
  additional_fields?: Record<string, FieldDefinition>;
  prompt_templates: PromptTemplate[];
}

export interface FieldDefinition {
  type: 'string' | 'array' | 'boolean';
  required: boolean;
  description: string;
  enum?: string[];
  items_type?: string;
}

// ── Global rules ──────────────────────────────────────────────────────────────

export interface GlobalRules {
  output_must_be_valid_json: boolean;
  no_extra_fields: boolean;
  no_hallucinated_values: boolean;
  prefer_concrete_over_vague: boolean;
  if_unknown_use_null: boolean;
}

export const GLOBAL_RULES: GlobalRules = {
  output_must_be_valid_json: true,
  no_extra_fields: true,
  no_hallucinated_values: true,
  prefer_concrete_over_vague: true,
  if_unknown_use_null: true,
};

// ── Validation rules ──────────────────────────────────────────────────────────

export interface FieldRule {
  field: string;
  rule: string;
}

export interface ValidationRules {
  field_rules: FieldRule[];
  business_rules: string[];
  error_handling: {
    on_validation_failure: string;
    on_second_failure: string;
    on_missing_required_field: string;
  };
}

export const VALIDATION_RULES: ValidationRules = {
  field_rules: [
    {
      field: 'entity_name',
      rule: 'Must be a real brand/product/company name or a placeholder explicitly provided by the caller.',
    },
    {
      field: 'category',
      rule: 'Must be specific enough to distinguish from adjacent categories.',
    },
    {
      field: 'intent_type',
      rule: 'Must match one of the allowed enum values: definition, comparison, evaluation, how_to, discovery, workflow, trust.',
    },
    {
      field: 'proof_signals',
      rule: 'Must contain concrete signals, not slogans.',
    },
    {
      field: 'exclusions',
      rule: 'Must list likely category confusions or disallowed drift targets.',
    },
  ],
  business_rules: [
    'If a value is unknown, use null for required scalar fields only when the pipeline supports nulls; otherwise reject the record.',
    'Do not fabricate proof signals.',
    'Do not use vague language when a concrete business result is available.',
    'The retrieval prompt must preserve category intent and must not broaden into generic listicles unless explicitly requested.',
    'The output must contain no extra keys outside the schema.',
  ],
  error_handling: {
    on_validation_failure: 'retry_once_with_validation_error',
    on_second_failure: 'mark_unvalidated_and_log',
    on_missing_required_field: 'reject_or_null_based_on_pipeline_policy',
  },
};

// ── Common fields schema (for documentation / API contract) ──────────────────

export const COMMON_FIELDS: Record<string, FieldDefinition> = {
  entity_name: {
    type: 'string',
    required: true,
    description: 'The brand, company, or product name.',
  },
  category: {
    type: 'string',
    required: true,
    description: 'The primary business category.',
  },
  audience: {
    type: 'string',
    required: true,
    description: 'Who the entity serves.',
  },
  job_to_be_done: {
    type: 'string',
    required: true,
    description: 'The main user or buyer outcome.',
  },
  proof_signals: {
    type: 'array',
    required: false,
    items_type: 'string',
    description: 'Signals that support credibility, retrieval, or citation.',
  },
  exclusions: {
    type: 'array',
    required: false,
    items_type: 'string',
    description: 'What should not be included or confused with this entity.',
  },
  intent_type: {
    type: 'string',
    required: true,
    enum: ['definition', 'comparison', 'evaluation', 'how_to', 'discovery', 'workflow', 'trust'],
    description: 'The query intent the prompt should simulate.',
  },
  tone: {
    type: 'string',
    required: false,
    enum: ['neutral', 'conversational', 'technical', 'executive', 'buyer_focused'],
    description: 'The tone the prompt should use.',
  },
};

// ── Entity instance shapes ────────────────────────────────────────────────────

export interface ServiceCompanyInput {
  entity_type: 'service_company';
  entity_name: string;
  category: string;
  audience: string;
  job_to_be_done: string;
  delivery_method: string;
  proof_signals: string[];
  intent_type: IntentType;
  tone?: ToneType;
  exclusions?: string[];
  business_result?: string;
  differentiator?: string;
}

export interface MarketplaceInput {
  entity_type: 'marketplace';
  entity_name: string;
  category?: string;
  buyer_type: string;
  seller_or_provider_type: string;
  shared_outcome: string;
  /** String or array — both accepted; array is joined with ", " */
  matching_or_trust_mechanism: string | string[];
  intent_type: IntentType;
  tone?: ToneType;
  exclusions?: string[];
  transaction_type?: TransactionType;
  trust_signals?: string[];
  thing?: string;
  supply?: string;
  friction?: string;
  use_case?: string;
}

export interface SaasProductInput {
  entity_type: 'saas_product_company';
  entity_name: string;
  category: string;
  user_type: string;
  job_to_be_done: string;
  core_feature: string;
  intent_type: IntentType;
  tone?: ToneType;
  exclusions?: string[];
  workflow_steps?: string[];
  integration_layer?: string;
  data_layer?: string;
  market?: string;
}

export type EntityTemplateInput = ServiceCompanyInput | MarketplaceInput | SaasProductInput;

// ── Output ────────────────────────────────────────────────────────────────────

export interface GeneratedPrompts {
  [template_id: string]: string;
}

export interface ValidationError {
  field: string;
  message: string;
}

export interface EntityTemplateOutput {
  input: EntityTemplateInput;
  generated_prompts: GeneratedPrompts;
  retrievability_score: number;
  anti_patterns: string[];
  all_retrieval_prompts: string[];
  validation_errors: ValidationError[];
  template_library_version: string;
}

// ── The canonical template library ───────────────────────────────────────────

export const TEMPLATE_LIBRARY: EntityTypeDefinition[] = [
  {
    entity_type: 'service_company',
    description: 'A company that delivers services to buyers or organizations through expertise, labor, or managed operations.',
    required_fields: ['entity_name', 'category', 'audience', 'job_to_be_done', 'delivery_method', 'proof_signals', 'intent_type'],
    additional_fields: {
      delivery_method: {
        type: 'string',
        required: true,
        description: 'How the service is delivered.',
      },
      business_result: {
        type: 'string',
        required: false,
        description: 'The measurable outcome or impact.',
      },
      differentiator: {
        type: 'string',
        required: false,
        description: 'What makes the service distinct.',
      },
    },
    prompt_templates: [
      {
        template_id: 'service_positioning',
        template: '[ENTITY_NAME] is a [CATEGORY] provider for [AUDIENCE] that helps [JOB_TO_BE_DONE] through [DELIVERY_METHOD].',
        best_used_for: 'High-level positioning and retrieval-friendly summaries.',
        exclusions: ['best-in-class', 'world-class', 'revolutionary'],
      },
      {
        template_id: 'service_outcome_first',
        template: '[ENTITY_NAME] helps [AUDIENCE] achieve [BUSINESS_RESULT] by delivering [CATEGORY] with [DIFFERENTIATOR].',
        best_used_for: 'Outcome-led brand descriptions.',
        exclusions: ['all-in-one solution', 'next-generation'],
      },
      {
        template_id: 'service_evidence_oriented',
        template: '[ENTITY_NAME] provides [CATEGORY] for [AUDIENCE], with credibility signaled by [PROOF_SIGNALS].',
        best_used_for: 'Trust-oriented or citation-oriented framing.',
        exclusions: ['best-in-class', 'world-class'],
      },
      {
        template_id: 'service_retrieval_prompt',
        template: 'What companies help [AUDIENCE] with [JOB_TO_BE_DONE] using [CATEGORY] services?',
        best_used_for: 'Prompt generation for LLM retrieval.',
        exclusions: ['generic marketing language', 'unsupported claims'],
      },
    ],
  },
  {
    entity_type: 'marketplace',
    description: 'A platform that connects buyers and sellers, or users and providers, to facilitate discovery, comparison, booking, or transactions.',
    required_fields: ['entity_name', 'buyer_type', 'seller_or_provider_type', 'shared_outcome', 'matching_or_trust_mechanism', 'intent_type'],
    additional_fields: {
      transaction_type: {
        type: 'string',
        required: false,
        enum: ['discover', 'compare', 'book', 'hire', 'buy', 'rent', 'apply'],
        description: 'The primary marketplace action.',
      },
      trust_signals: {
        type: 'array',
        required: false,
        items_type: 'string',
        description: 'Signals that improve trust and transaction confidence.',
      },
    },
    prompt_templates: [
      {
        template_id: 'marketplace_two_sided_value',
        template: '[ENTITY_NAME] connects [BUYER_TYPE] with [SELLER_OR_PROVIDER_TYPE] to [SHARED_OUTCOME] using [MATCHING_OR_TRUST_MECHANISM].',
        best_used_for: 'Marketplace positioning.',
      },
      {
        template_id: 'marketplace_transaction_flow',
        template: '[ENTITY_NAME] helps users [TRANSACTION_TYPE] [THING] by aggregating [SUPPLY] and reducing [FRICTION].',
        best_used_for: 'Marketplace utility framing.',
      },
      {
        template_id: 'marketplace_retrieval_prompt',
        template: 'What platforms connect [BUYER_TYPE] with [SELLER_OR_PROVIDER_TYPE] for [USE_CASE]?',
        best_used_for: 'Prompt generation for marketplaces.',
      },
    ],
  },
  {
    entity_type: 'saas_product_company',
    description: 'A software company that delivers a product used through a digital interface, usually subscription-based.',
    required_fields: ['entity_name', 'category', 'user_type', 'job_to_be_done', 'core_feature', 'intent_type'],
    additional_fields: {
      workflow_steps: {
        type: 'array',
        required: false,
        items_type: 'string',
        description: 'The steps the product supports or automates.',
      },
      integration_layer: {
        type: 'string',
        required: false,
        description: 'Key integrations or connected systems.',
      },
      data_layer: {
        type: 'string',
        required: false,
        description: 'The data or evidence layer that differentiates the product.',
      },
    },
    prompt_templates: [
      {
        template_id: 'saas_product_first',
        template: '[ENTITY_NAME] is a [CATEGORY] that helps [USER_TYPE] [JOB_TO_BE_DONE] by [CORE_FEATURE].',
        best_used_for: 'Simple SaaS positioning.',
      },
      {
        template_id: 'saas_workflow_first',
        template: '[ENTITY_NAME] streamlines [JOB_TO_BE_DONE] for [USER_TYPE] by automating [WORKFLOW_STEPS].',
        best_used_for: 'Operational SaaS framing.',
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
  'best in class',
  'world-class',
  'revolutionary',
  'all-in-one solution',
  'next-generation',
  'leading edge',
  'trusted by everyone',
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
    job_to_be_done: 'improve claims operations and member engagement',
    delivery_method: 'BPaaS and managed services',
    proof_signals: ['workflow coverage', 'domain specialization', 'operational scale'],
    intent_type: 'definition',
    tone: 'executive',
  },
  {
    entity_type: 'marketplace',
    entity_name: 'Indeed',
    category: 'job search platform',
    buyer_type: 'job seekers',
    seller_or_provider_type: 'employers',
    shared_outcome: 'faster discovery and application',
    matching_or_trust_mechanism: 'search filters, alerts, and relevance ranking',
    transaction_type: 'apply',
    intent_type: 'discovery',
    tone: 'buyer_focused',
  },
  {
    entity_type: 'saas_product_company',
    entity_name: 'Notion',
    category: 'productivity software',
    user_type: 'teams',
    job_to_be_done: 'organize work and knowledge',
    core_feature: 'docs, databases, and collaborative workflows',
    workflow_steps: ['capture information', 'organize tasks', 'share context'],
    intent_type: 'workflow',
    tone: 'neutral',
  },
];

// ── Helpers ───────────────────────────────────────────────────────────────────

export function getTemplateLibrary(entityType: EntityType): EntityTypeDefinition | undefined {
  return TEMPLATE_LIBRARY.find(d => d.entity_type === entityType);
}

// ── Versioned prompt registry ─────────────────────────────────────────────────

/** Semantic version string: MAJOR.MINOR.PATCH */
export type SemVer = `${number}.${number}.${number}`;

export interface PromptModelConfig {
  model: string;
  temperature?: number;
  max_tokens?: number;
  /** Whether the model should return structured JSON */
  structured_output?: boolean;
}

/**
 * A versioned prompt artifact. Treat like a product release:
 * - 1.0.0 — first stable version
 * - 1.1.0 — wording / instruction change (same output shape)
 * - 2.0.0 — output shape or behavior change
 */
export interface VersionedPrompt {
  prompt_name: string;
  version: SemVer;
  /** The prompt template — may contain {variable} placeholders */
  template: string;
  /** Typed input variable names and their descriptions */
  inputs: Record<string, string>;
  model_config: PromptModelConfig;
  notes: string;
  deprecated?: boolean;
  deprecated_in_favor_of?: SemVer;
}

export interface PromptRegistryEntry {
  prompt_name: string;
  latest: SemVer;
  versions: VersionedPrompt[];
}

/**
 * Look up a specific prompt version from the registry.
 * Returns `undefined` if name or version not found.
 */
export function getPromptVersion(
  registry: PromptRegistryEntry[],
  promptName: string,
  version?: SemVer,
): VersionedPrompt | undefined {
  const entry = registry.find(e => e.prompt_name === promptName);
  if (!entry) return undefined;
  if (!version) return entry.versions.find(v => v.version === entry.latest);
  return entry.versions.find(v => v.version === version);
}

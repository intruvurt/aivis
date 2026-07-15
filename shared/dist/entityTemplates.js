// Runtime shim for entity templates subpath used by server imports.
// Provide minimal runtime exports so ESM imports like
// `@aivis/shared-types/entityTemplates` resolve during server startup.

export const TEMPLATE_LIBRARY_VERSION = "1.1";
export const TEMPLATE_LIBRARY = [];

export const PROMPT_GENERATION_RULES = [
  "Prefer concrete buyer outcomes over generic marketing claims.",
  "Use one clear category per template.",
  "Include proof signals when the goal is trust, citation, or retrieval.",
  'Avoid vague phrases like "best-in-class", "world-class", and "revolutionary".',
  "Keep prompts natural and question-shaped when the output is intended for LLM retrieval.",
  "Use entity-specific variables so the same template can work across industries.",
];

export const DISALLOWED_PHRASES = [
  "best-in-class",
  "best in class",
  "world-class",
  "revolutionary",
  "all-in-one solution",
  "next-generation",
  "leading edge",
  "trusted by everyone",
  "cutting edge",
  "innovative",
  "state of the art",
  "industry leading",
];

export const GLOBAL_RULES = {
  output_must_be_valid_json: true,
  no_extra_fields: true,
  no_hallucinated_values: true,
  prefer_concrete_over_vague: true,
  if_unknown_use_null: true,
};

export const VALIDATION_RULES = {
  field_rules: [
    {
      field: "entity_name",
      rule: "Must be a real brand/product/company name or a placeholder explicitly provided by the caller.",
    },
    {
      field: "category",
      rule: "Must be specific enough to distinguish from adjacent categories.",
    },
    {
      field: "intent_type",
      rule: "Must match one of the allowed enum values: definition, comparison, evaluation, how_to, discovery, workflow, trust.",
    },
    {
      field: "proof_signals",
      rule: "Must contain concrete signals, not slogans.",
    },
    {
      field: "exclusions",
      rule: "Must list likely category confusions or disallowed drift targets.",
    },
  ],
  business_rules: [
    "If a value is unknown, use null for required scalar fields only when the pipeline supports nulls; otherwise reject the record.",
    "Do not fabricate proof signals.",
    "Do not use vague language when a concrete business result is available.",
    "The retrieval prompt must preserve category intent and must not broaden into generic listicles unless explicitly requested.",
    "The output must contain no extra keys outside the schema.",
  ],
  error_handling: {
    on_validation_failure: "retry_once_with_validation_error",
    on_second_failure: "mark_unvalidated_and_log",
    on_missing_required_field: "reject_or_null_based_on_pipeline_policy",
  },
};

export const COMMON_FIELDS = {
  entity_name: {
    type: "string",
    required: true,
    description: "The brand, company, or product name.",
  },
  category: {
    type: "string",
    required: true,
    description: "The primary business category.",
  },
  audience: {
    type: "string",
    required: true,
    description: "Who the entity serves.",
  },
  job_to_be_done: {
    type: "string",
    required: true,
    description: "The main user or buyer outcome.",
  },
  proof_signals: {
    type: "array",
    required: false,
    items_type: "string",
    description: "Signals that support credibility, retrieval, or citation.",
  },
  exclusions: {
    type: "array",
    required: false,
    items_type: "string",
    description: "What should not be included or confused with this entity.",
  },
  intent_type: {
    type: "string",
    required: true,
    enum: [
      "definition",
      "comparison",
      "evaluation",
      "how_to",
      "discovery",
      "workflow",
      "trust",
    ],
    description: "The query intent the prompt should simulate.",
  },
  tone: {
    type: "string",
    required: false,
    enum: [
      "neutral",
      "conversational",
      "technical",
      "executive",
      "buyer_focused",
    ],
    description: "The tone the prompt should use.",
  },
};

export const EXAMPLE_INSTANCES = [
  {
    entity_type: "service_company",
    entity_name: "Sagility",
    category: "healthcare operations provider",
    audience: "payers and providers",
    job_to_be_done: "improve claims operations and member engagement",
    delivery_method: "BPaaS and managed services",
    proof_signals: [
      "workflow coverage",
      "domain specialization",
      "operational scale",
    ],
    intent_type: "definition",
    tone: "executive",
  },
  {
    entity_type: "marketplace",
    entity_name: "Indeed",
    category: "job search platform",
    buyer_type: "job seekers",
    seller_or_provider_type: "employers",
    shared_outcome: "faster discovery and application",
    matching_or_trust_mechanism:
      "search filters, alerts, and relevance ranking",
    transaction_type: "apply",
    intent_type: "discovery",
    tone: "buyer_focused",
  },
  {
    entity_type: "saas_product_company",
    entity_name: "Notion",
    category: "productivity software",
    user_type: "teams",
    job_to_be_done: "organize work and knowledge",
    core_feature: "docs, databases, and collaborative workflows",
    workflow_steps: ["capture information", "organize tasks", "share context"],
    intent_type: "workflow",
    tone: "neutral",
  },
];

export function getTemplateLibrary(entityType) {
  return TEMPLATE_LIBRARY.find((d) => d.entity_type === entityType);
}

export function getPromptVersion(registry, promptName, version) {
  if (!Array.isArray(registry)) return undefined;
  const entry = registry.find((e) => e.prompt_name === promptName);
  if (!entry) return undefined;
  if (!version) return entry.versions.find((v) => v.version === entry.latest);
  return entry.versions.find((v) => v.version === version);
}

export default undefined;

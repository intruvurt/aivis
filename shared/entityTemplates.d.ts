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
export declare const TEMPLATE_LIBRARY_VERSION = "1.1";
export type EntityType = 'service_company' | 'marketplace' | 'saas_product_company';
/** The query intent the prompt should simulate */
export type IntentType = 'definition' | 'comparison' | 'evaluation' | 'how_to' | 'discovery' | 'workflow' | 'trust';
export type ToneType = 'neutral' | 'conversational' | 'technical' | 'executive' | 'buyer_focused';
/** Marketplace transaction verbs */
export type TransactionType = 'discover' | 'compare' | 'book' | 'hire' | 'buy' | 'rent' | 'apply';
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
export interface GlobalRules {
    output_must_be_valid_json: boolean;
    no_extra_fields: boolean;
    no_hallucinated_values: boolean;
    prefer_concrete_over_vague: boolean;
    if_unknown_use_null: boolean;
}
export declare const GLOBAL_RULES: GlobalRules;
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
export declare const VALIDATION_RULES: ValidationRules;
export declare const COMMON_FIELDS: Record<string, FieldDefinition>;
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
export declare const TEMPLATE_LIBRARY: EntityTypeDefinition[];
export declare const PROMPT_GENERATION_RULES: string[];
export declare const DISALLOWED_PHRASES: string[];
export declare const EXAMPLE_INSTANCES: EntityTemplateInput[];
export declare function getTemplateLibrary(entityType: EntityType): EntityTypeDefinition | undefined;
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
export declare function getPromptVersion(registry: PromptRegistryEntry[], promptName: string, version?: SemVer): VersionedPrompt | undefined;
//# sourceMappingURL=entityTemplates.d.ts.map
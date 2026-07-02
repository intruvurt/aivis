/**
 * Entity Copy Generator — v1.1
 *
 * Renders AEO-optimized copy by substituting [BRACKET_PLACEHOLDER] variables
 * into the canonical template library (shared/entityTemplates.ts).
 * Validates against schema rules and returns structured errors on the output.
 *
 * Pure functions — no DB, no LLM, no side effects.
 */
import type {
  EntityTemplateInput,
  EntityTemplateOutput,
  GeneratedPrompts,
  ValidationError,
  ServiceCompanyInput,
  MarketplaceInput,
  SaasProductInput,
  VersionedPrompt,
  PromptRegistryEntry,
  SemVer,
} from '@shared/entityTemplates.js';
import {
  TEMPLATE_LIBRARY,
  TEMPLATE_LIBRARY_VERSION,
  DISALLOWED_PHRASES,
  VALIDATION_RULES,
  getTemplateLibrary,
  getPromptVersion,
} from '@shared/entityTemplates.js';

// ── Schema validation ─────────────────────────────────────────────────────────

export function validateInput(input: EntityTemplateInput): ValidationError[] {
  const errors: ValidationError[] = [];
  const def = getTemplateLibrary(input.entity_type);
  if (!def) {
    errors.push({ field: 'entity_type', message: `Unknown entity_type: ${input.entity_type}` });
    return errors;
  }

  // Required field check from schema definition
  for (const field of def.required_fields) {
    const val = (input as unknown as Record<string, unknown>)[field];
    if (val === undefined || val === null || val === '') {
      errors.push({ field, message: `Required field missing: ${field}` });
    }
  }

  // Field-rule checks from VALIDATION_RULES
  const b = input as unknown as Record<string, unknown>;

  if (typeof b.entity_name === 'string' && b.entity_name.trim().length < 2) {
    errors.push({ field: 'entity_name', message: 'entity_name is too short to be a real brand name.' });
  }

  if (Array.isArray(b.proof_signals)) {
    for (const sig of b.proof_signals as string[]) {
      if (DISALLOWED_PHRASES.some(p => sig.toLowerCase().includes(p))) {
        errors.push({ field: 'proof_signals', message: `proof_signal contains a disallowed phrase: "${sig}"` });
      }
    }
  }

  // intent_type enum check
  const validIntents = ['definition', 'comparison', 'evaluation', 'how_to', 'discovery', 'workflow', 'trust'];
  if (b.intent_type !== undefined && !validIntents.includes(b.intent_type as string)) {
    errors.push({ field: 'intent_type', message: `intent_type must be one of: ${validIntents.join(', ')}` });
  }

  // tone enum check
  const validTones = ['neutral', 'conversational', 'technical', 'executive', 'buyer_focused'];
  if (b.tone !== undefined && !validTones.includes(b.tone as string)) {
    errors.push({ field: 'tone', message: `tone must be one of: ${validTones.join(', ')}` });
  }

  return errors;
}

// ── Variable extraction ───────────────────────────────────────────────────────

function mechanismString(m: string | string[]): string {
  return Array.isArray(m) ? m.join(', ') : String(m);
}

function buildVarMap(input: EntityTemplateInput): Record<string, string> {
  const base: Record<string, string> = {
    ENTITY_NAME: input.entity_name,
  };

  if (input.entity_type === 'service_company') {
    const s = input as ServiceCompanyInput;
    return {
      ...base,
      CATEGORY:        s.category,
      AUDIENCE:        s.audience,
      JOB_TO_BE_DONE:  s.job_to_be_done,
      DELIVERY_METHOD: s.delivery_method,
      PROOF_SIGNALS:   s.proof_signals.join(', '),
      BUSINESS_RESULT: s.business_result ?? s.job_to_be_done,
      DIFFERENTIATOR:  s.differentiator ?? s.delivery_method,
    };
  }

  if (input.entity_type === 'marketplace') {
    const m = input as MarketplaceInput;
    const mechanism = mechanismString(m.matching_or_trust_mechanism);
    return {
      ...base,
      CATEGORY:                    m.category ?? m.buyer_type,
      BUYER_TYPE:                  m.buyer_type,
      SELLER_OR_PROVIDER_TYPE:     m.seller_or_provider_type,
      SHARED_OUTCOME:              m.shared_outcome,
      MATCHING_OR_TRUST_MECHANISM: mechanism,
      USE_CASE:                    m.use_case ?? m.shared_outcome,
      TRANSACTION_TYPE:            m.transaction_type ?? 'discover',
      THING:   m.thing ?? (m.category ?? m.seller_or_provider_type),
      SUPPLY:  m.supply ?? `${m.category ?? m.buyer_type} listings`,
      FRICTION: m.friction ?? 'discovery friction',
    };
  }

  // saas_product_company
  const p = input as SaasProductInput;
  const steps = p.workflow_steps ?? [];
  return {
    ...base,
    CATEGORY:       p.category,
    USER_TYPE:      p.user_type,
    JOB_TO_BE_DONE: p.job_to_be_done,
    CORE_FEATURE:   p.core_feature,
    WORKFLOW_STEPS: steps.join(', ') || p.core_feature,
    MARKET:         p.market ?? p.user_type,
    INTEGRATION_LAYER: p.integration_layer ?? 'native integrations',
    DATA_LAYER:     p.data_layer ?? 'a unified data layer',
  };
}

/** Substitute all [PLACEHOLDER] tokens in a template string */
function render(template: string, vars: Record<string, string>): string {
  return template.replace(/\[([A-Z_]+)\]/g, (_match, key: string) => vars[key] ?? `[${key}]`);
}

// ── Anti-pattern detection ────────────────────────────────────────────────────

export function detectAntiPatterns(text: string): string[] {
  const lower = text.toLowerCase();
  return DISALLOWED_PHRASES.filter(p => lower.includes(p.toLowerCase()));
}

/** Check rendered output against per-template exclusion lists */
function checkTemplateExclusions(rendered: string, exclusions?: string[]): string[] {
  if (!exclusions?.length) return [];
  const lower = rendered.toLowerCase();
  return exclusions.filter(e => lower.includes(e.toLowerCase()));
}

// ── Retrievability score ──────────────────────────────────────────────────────

export function scoreRetrievability(input: EntityTemplateInput): number {
  const allText = buildAllText(input);
  let score = 70;

  const hits = detectAntiPatterns(allText);
  score -= hits.length * 15;

  if (input.entity_type === 'service_company') {
    const sigs = (input as ServiceCompanyInput).proof_signals.length;
    if (sigs >= 3) score += 10;
    else if (sigs >= 1) score += 5;
  }

  // Reward specificity (longer audience text = more specific)
  const audienceText = getAudienceText(input);
  if (audienceText.split(/\s+/).length >= 4) score += 5;

  // Reward intent_type being set
  if ((input as unknown as Record<string, unknown>).intent_type) score += 5;

  // Reward exclusions being set
  if ((input as unknown as Record<string, unknown>).exclusions) score += 5;

  return Math.max(0, Math.min(100, score));
}

// ── Main export ───────────────────────────────────────────────────────────────

export function generateEntityCopy(input: EntityTemplateInput): EntityTemplateOutput {
  const def = getTemplateLibrary(input.entity_type);
  if (!def) throw new Error(`Unknown entity_type: ${input.entity_type}`);

  const validation_errors = validateInput(input);
  const vars = buildVarMap(input);
  const generated_prompts: GeneratedPrompts = {};

  for (const t of def.prompt_templates) {
    const rendered = render(t.template, vars);

    // Template-level exclusion check — add to validation_errors if hit
    const templateExclusionHits = checkTemplateExclusions(rendered, t.exclusions);
    for (const hit of templateExclusionHits) {
      validation_errors.push({
        field: t.template_id,
        message: `Rendered output contains disallowed phrase: "${hit}"`,
      });
    }

    generated_prompts[t.template_id] = rendered;
  }

  const anti_patterns = detectAntiPatterns(buildAllText(input));
  const all_retrieval_prompts = def.prompt_templates
    .filter(t => t.template_id.endsWith('_retrieval_prompt'))
    .map(t => render(t.template, vars));

  return {
    input,
    generated_prompts,
    retrievability_score: scoreRetrievability(input),
    anti_patterns,
    all_retrieval_prompts,
    validation_errors,
    template_library_version: TEMPLATE_LIBRARY_VERSION,
  };
}

export function getFullTemplateLibrary() {
  return TEMPLATE_LIBRARY;
}

// ── Versioned prompt registry ─────────────────────────────────────────────────

/**
 * Render a versioned prompt by substituting {variable} placeholders.
 * Returns null if the prompt version is not found or is deprecated.
 */
export function renderVersionedPrompt(
  registry: PromptRegistryEntry[],
  promptName: string,
  variables: Record<string, string>,
  version?: SemVer,
): { rendered: string; prompt: VersionedPrompt } | null {
  const prompt = getPromptVersion(registry, promptName, version);
  if (!prompt) return null;

  const rendered = prompt.template.replace(/\{(\w+)\}/g, (_m, key: string) => variables[key] ?? `{${key}}`);
  return { rendered, prompt };
}

/**
 * Register a new version of a prompt into a mutable registry.
 * Marks the previous latest as superseded.
 */
export function registerPromptVersion(
  registry: PromptRegistryEntry[],
  prompt: VersionedPrompt,
): PromptRegistryEntry[] {
  const existing = registry.find(e => e.prompt_name === prompt.prompt_name);
  if (!existing) {
    return [...registry, { prompt_name: prompt.prompt_name, latest: prompt.version, versions: [prompt] }];
  }
  return registry.map(e =>
    e.prompt_name === prompt.prompt_name
      ? { ...e, latest: prompt.version, versions: [...e.versions, prompt] }
      : e,
  );
}

// ── Internal helpers ──────────────────────────────────────────────────────────

function buildAllText(input: EntityTemplateInput): string {
  const parts: string[] = [input.entity_name];

  if (input.entity_type === 'service_company') {
    const s = input as ServiceCompanyInput;
    parts.push(s.category, s.audience, s.job_to_be_done, s.delivery_method, ...s.proof_signals);
    if (s.differentiator) parts.push(s.differentiator);
  } else if (input.entity_type === 'marketplace') {
    const m = input as MarketplaceInput;
    parts.push(m.buyer_type, m.seller_or_provider_type, m.shared_outcome,
      mechanismString(m.matching_or_trust_mechanism));
    if (m.trust_signals) parts.push(...m.trust_signals);
  } else {
    const p = input as SaasProductInput;
    parts.push(p.category, p.user_type, p.job_to_be_done, p.core_feature);
    if (p.workflow_steps) parts.push(...p.workflow_steps);
  }

  return parts.join(' ');
}

function getAudienceText(input: EntityTemplateInput): string {
  if (input.entity_type === 'service_company')  return (input as ServiceCompanyInput).audience;
  if (input.entity_type === 'marketplace')       return (input as MarketplaceInput).buyer_type;
  return (input as SaasProductInput).user_type;
}

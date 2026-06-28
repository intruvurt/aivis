/**
 * Entity Copy Generator
 *
 * Renders AEO-optimized copy by substituting [BRACKET_PLACEHOLDER] variables
 * into the canonical template library defined in shared/entityTemplates.ts.
 *
 * Pure functions — no DB, no LLM, no side effects.
 */
import type {
  EntityTemplateInput,
  EntityTemplateOutput,
  GeneratedPrompts,
  ServiceCompanyInput,
  MarketplaceInput,
  SaasProductInput,
} from '@shared/entityTemplates.js';
import {
  TEMPLATE_LIBRARY,
  DISALLOWED_PHRASES,
  getTemplateLibrary,
} from '@shared/entityTemplates.js';

// ── Variable extraction ───────────────────────────────────────────────────────

/** Build the substitution map for a given entity input */
function buildVarMap(input: EntityTemplateInput): Record<string, string> {
  const base: Record<string, string> = {
    ENTITY_NAME: input.entity_name,
    CATEGORY:    input.category,
  };

  if (input.entity_type === 'service_company') {
    const s = input as ServiceCompanyInput;
    return {
      ...base,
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
    const mechanism = Array.isArray(m.matching_or_trust_mechanism)
      ? m.matching_or_trust_mechanism.join(', ')
      : String(m.matching_or_trust_mechanism);
    return {
      ...base,
      BUYER_TYPE:                  m.buyer_type,
      SELLER_OR_PROVIDER_TYPE:     m.seller_or_provider_type,
      PROVIDER_TYPE:               m.seller_or_provider_type,
      SHARED_OUTCOME:              m.shared_outcome,
      MATCHING_OR_TRUST_MECHANISM: mechanism,
      USE_CASE:                    m.shared_outcome,
      DISCOVER_COMPARE_BOOK_HIRE_BUY: m.discover_compare_action ?? 'discover and compare',
      THING:            m.thing ?? m.category,
      SUPPLY:           m.supply ?? `${m.category} listings`,
      FRICTION:         m.friction ?? 'discovery friction',
      TRANSACTION_OUTCOME: m.transaction_outcome ?? m.shared_outcome,
      TRUST_SIGNAL:     m.trust_signal ?? (m.matching_or_trust_mechanism[0] ?? 'verified reviews'),
      SEARCH_FILTER:    m.search_filter ?? (m.matching_or_trust_mechanism[1] ?? 'search filters'),
      WORKFLOW_SUPPORT: m.workflow_support ?? (m.matching_or_trust_mechanism[2] ?? 'workflow tracking'),
    };
  }

  // saas_product_company
  const p = input as SaasProductInput;
  const [step1 = '', step2 = '', step3 = ''] = p.workflow_steps;
  return {
    ...base,
    USER_TYPE:      p.user_type,
    JOB_TO_BE_DONE: p.job_to_be_done,
    DO_TASK:        p.job_to_be_done,
    CORE_FEATURE:   p.core_feature,
    WORKFLOW:       p.job_to_be_done,
    STEP_1:         step1,
    STEP_2:         step2,
    STEP_3:         step3,
    MARKET:         p.market ?? p.user_type,
    SPECIAL_FEATURE: p.special_feature ?? p.core_feature,
    INTEGRATION:    p.integration ?? 'native integrations',
    DATA_LAYER:     p.data_layer ?? 'a unified data layer',
  };
}

/** Substitute all [PLACEHOLDER] tokens in a template string */
function render(template: string, vars: Record<string, string>): string {
  return template.replace(/\[([A-Z_]+)\]/g, (match, key: string) => vars[key] ?? match);
}

// ── Anti-pattern detection ────────────────────────────────────────────────────

export function detectAntiPatterns(text: string): string[] {
  const lower = text.toLowerCase();
  return DISALLOWED_PHRASES.filter(p => lower.includes(p.toLowerCase()));
}

// ── Retrievability score ──────────────────────────────────────────────────────

export function scoreRetrievability(input: EntityTemplateInput): number {
  const allText = buildAllText(input);
  let score = 70; // baseline — a filled template is already structured

  const hits = detectAntiPatterns(allText);
  score -= hits.length * 15;

  // Reward proof signals
  if (input.entity_type === 'service_company') {
    const sigs = (input as ServiceCompanyInput).proof_signals.length;
    if (sigs >= 3) score += 10;
    else if (sigs >= 1) score += 5;
  }

  // Reward specific audience / user_type (word count proxy for specificity)
  const audienceText = getAudienceText(input);
  if (audienceText.split(/\s+/).length >= 4) score += 5;

  // Reward exclusions for service companies
  if (input.entity_type === 'service_company') score += 5;

  return Math.max(0, Math.min(100, score));
}

// ── Main exports ──────────────────────────────────────────────────────────────

export function generateEntityCopy(input: EntityTemplateInput): EntityTemplateOutput {
  const def = getTemplateLibrary(input.entity_type);
  if (!def) throw new Error(`Unknown entity_type: ${input.entity_type}`);

  const vars = buildVarMap(input);
  const generated_prompts: GeneratedPrompts = {};

  for (const t of def.prompt_templates) {
    generated_prompts[t.template_id] = render(t.template, vars);
  }

  const anti_patterns = detectAntiPatterns(buildAllText(input));
  const retrievability_score = scoreRetrievability(input);

  // Retrieval prompts = all question-shaped templates
  const all_retrieval_prompts = def.prompt_templates
    .filter(t => t.template_id.endsWith('_retrieval_prompt'))
    .map(t => render(t.template, vars));

  return {
    input,
    generated_prompts,
    retrievability_score,
    anti_patterns,
    all_retrieval_prompts,
  };
}

/** Return the full template library in its canonical JSON shape */
export function getFullTemplateLibrary() {
  return TEMPLATE_LIBRARY;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function buildAllText(input: EntityTemplateInput): string {
  const parts: string[] = [input.entity_name, input.category];

  if (input.entity_type === 'service_company') {
    const s = input as ServiceCompanyInput;
    parts.push(s.audience, s.job_to_be_done, s.delivery_method, ...s.proof_signals);
    if (s.differentiator) parts.push(s.differentiator);
  } else if (input.entity_type === 'marketplace') {
    const m = input as MarketplaceInput;
    parts.push(m.buyer_type, m.seller_or_provider_type, m.shared_outcome,
      ...(Array.isArray(m.matching_or_trust_mechanism) ? m.matching_or_trust_mechanism : [m.matching_or_trust_mechanism]));
  } else {
    const p = input as SaasProductInput;
    parts.push(p.user_type, p.job_to_be_done, p.core_feature, ...p.workflow_steps);
  }

  return parts.join(' ');
}

function getAudienceText(input: EntityTemplateInput): string {
  if (input.entity_type === 'service_company')      return (input as ServiceCompanyInput).audience;
  if (input.entity_type === 'marketplace')           return (input as MarketplaceInput).buyer_type;
  return (input as SaasProductInput).user_type;
}

/**
 * Entity Copy Generator Routes
 *
 * GET  /api/entity-copy/templates          — return the full template library
 * POST /api/entity-copy/generate           — generate AEO copy from entity input
 * POST /api/entity-copy/validate           — score free text for retrievability
 */
import { Router, Request, Response } from 'express';
import { authRequired } from '../middleware/authRequired.js';
import {
  generateEntityCopy,
  getFullTemplateLibrary,
  detectAntiPatterns,
  scoreRetrievability,
} from '../services/entityCopyGenerator.js';
import {
  TEMPLATE_LIBRARY_VERSION,
  PROMPT_GENERATION_RULES,
  DISALLOWED_PHRASES,
  EXAMPLE_INSTANCES,
} from '@shared/entityTemplates.js';
import type {
  EntityTemplateInput,
  EntityType,
  ServiceCompanyInput,
  MarketplaceInput,
  SaasProductInput,
} from '@shared/entityTemplates.js';

const router = Router();

const VALID_ENTITY_TYPES = new Set<EntityType>([
  'service_company', 'marketplace', 'saas_product_company',
]);

// ── Input validation ─────────────────────────────────────────────────────────

function validateServiceCompany(b: Record<string, unknown>): string | null {
  for (const f of ['entity_name', 'category', 'audience', 'job_to_be_done', 'delivery_method']) {
    if (!b[f] || typeof b[f] !== 'string') return `Missing or invalid field: ${f}`;
  }
  if (!Array.isArray(b.proof_signals) || b.proof_signals.length === 0) {
    return 'proof_signals must be a non-empty array';
  }
  return null;
}

function validateMarketplace(b: Record<string, unknown>): string | null {
  for (const f of ['entity_name', 'category', 'buyer_type', 'seller_or_provider_type', 'shared_outcome']) {
    if (!b[f] || typeof b[f] !== 'string') return `Missing or invalid field: ${f}`;
  }
  if (!Array.isArray(b.matching_or_trust_mechanism) || b.matching_or_trust_mechanism.length === 0) {
    return 'matching_or_trust_mechanism must be a non-empty array';
  }
  return null;
}

function validateSaas(b: Record<string, unknown>): string | null {
  for (const f of ['entity_name', 'category', 'user_type', 'job_to_be_done', 'core_feature']) {
    if (!b[f] || typeof b[f] !== 'string') return `Missing or invalid field: ${f}`;
  }
  if (!Array.isArray(b.workflow_steps) || b.workflow_steps.length < 2) {
    return 'workflow_steps must be an array with at least 2 steps';
  }
  return null;
}

function parseInput(body: unknown): { input: EntityTemplateInput } | { error: string } {
  if (!body || typeof body !== 'object') return { error: 'Request body must be a JSON object' };
  const b = body as Record<string, unknown>;

  if (!b.entity_type || !VALID_ENTITY_TYPES.has(b.entity_type as EntityType)) {
    return { error: `entity_type must be one of: ${[...VALID_ENTITY_TYPES].join(', ')}` };
  }

  const type = b.entity_type as EntityType;

  let err: string | null = null;
  if (type === 'service_company')     err = validateServiceCompany(b);
  else if (type === 'marketplace')    err = validateMarketplace(b);
  else                                err = validateSaas(b);
  if (err) return { error: err };

  // Cast to correct shape — extra optional fields pass through
  return { input: b as unknown as EntityTemplateInput };
}

// ── Routes ───────────────────────────────────────────────────────────────────

/**
 * GET /api/entity-copy/templates
 * Return the full versioned template library with rules and example instances.
 * No auth required — the template schema is public.
 */
router.get('/templates', (_req: Request, res: Response) => {
  return res.json({
    template_library_version: TEMPLATE_LIBRARY_VERSION,
    purpose: 'Reusable prompt templates for service companies, marketplaces, and SaaS product companies',
    entity_types: getFullTemplateLibrary(),
    prompt_generation_rules: {
      rules: PROMPT_GENERATION_RULES,
      disallowed_phrases: DISALLOWED_PHRASES,
    },
    example_instances: EXAMPLE_INSTANCES,
  });
});

/**
 * POST /api/entity-copy/generate
 * Generate all AEO-optimized copy variants from a structured entity input.
 *
 * Body shape varies by entity_type:
 *   service_company      — entity_name, category, audience, job_to_be_done, delivery_method, proof_signals[]
 *   marketplace          — entity_name, category, buyer_type, seller_or_provider_type, shared_outcome, matching_or_trust_mechanism[]
 *   saas_product_company — entity_name, category, user_type, job_to_be_done, core_feature, workflow_steps[]
 */
router.post('/generate', authRequired, (req: Request, res: Response) => {
  const result = parseInput(req.body);
  if ('error' in result) return res.status(400).json({ error: result.error });

  try {
    const output = generateEntityCopy(result.input);
    return res.json(output);
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Generation failed' });
  }
});

/**
 * POST /api/entity-copy/validate
 * Score a free-text entity description for AI retrievability.
 * Does not require a structured input — takes raw text and optional entity_type.
 */
router.post('/validate', authRequired, (req: Request, res: Response) => {
  const { text, entity_type } = (req.body ?? {}) as { text?: unknown; entity_type?: unknown };

  if (!text || typeof text !== 'string' || text.trim().length === 0) {
    return res.status(400).json({ error: 'text is required and must be a non-empty string' });
  }
  if (entity_type !== undefined && !VALID_ENTITY_TYPES.has(entity_type as EntityType)) {
    return res.status(400).json({ error: `entity_type must be one of: ${[...VALID_ENTITY_TYPES].join(', ')}` });
  }

  const anti_patterns = detectAntiPatterns(text);

  const signals_present = {
    has_audience:  /\bfor\b/i.test(text),
    has_outcome:   /\bhelps?\b|\bachieve\b|\bimprove\b|\bstreamlines?\b/i.test(text),
    has_proof:     /\bsignaled by\b|\bwith proof\b|\bverified\b|\breviews?\b|\bcertif|\bspecializ|\bcomplian/i.test(text),
    has_method:    /\bthrough\b|\bby\b|\bvia\b|\busing\b|\bautomating\b/i.test(text),
    has_category:  /\bis a\b|\bis an\b|\bprovider\b|\bplatform\b|\bsoftware\b|\bservice\b/i.test(text),
  };

  const signals_hit = Object.values(signals_present).filter(Boolean).length;
  const score = Math.max(0, Math.min(100, signals_hit * 16 - anti_patterns.length * 15));

  const recommendations: string[] = [];
  if (!signals_present.has_category) recommendations.push('Add category framing: "is a [category]"');
  if (!signals_present.has_audience)  recommendations.push('Add audience framing: "for [who]"');
  if (!signals_present.has_outcome)   recommendations.push('Add outcome language: "helps [job-to-be-done]"');
  if (!signals_present.has_method)    recommendations.push('Add delivery method: "through/by/via [how]"');
  if (!signals_present.has_proof)     recommendations.push('Add a proof signal: certifications, reviews, scale, or compliance');
  if (anti_patterns.length)           recommendations.push(`Remove vague phrases: ${anti_patterns.join(', ')}`);

  return res.json({
    retrievability_score: score,
    anti_patterns,
    signals_present,
    recommendations,
  });
});

export default router;

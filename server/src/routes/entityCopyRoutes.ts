/**
 * Entity Copy Generator Routes — v1.1
 *
 * GET  /api/entity-copy/templates   — full versioned schema (no auth)
 * POST /api/entity-copy/generate    — generate + validate AEO copy
 * POST /api/entity-copy/validate    — score free text for retrievability
 */
import { Router, Request, Response } from 'express';
import { authRequired } from '../middleware/authRequired.js';
import {
  generateEntityCopy,
  getFullTemplateLibrary,
  detectAntiPatterns,
  scoreRetrievability,
  validateInput,
} from '../services/entityCopyGenerator.js';
import {
  TEMPLATE_LIBRARY_VERSION,
  PROMPT_GENERATION_RULES,
  DISALLOWED_PHRASES,
  EXAMPLE_INSTANCES,
  GLOBAL_RULES,
  VALIDATION_RULES,
  COMMON_FIELDS,
} from '@shared/entityTemplates.js';
import type { EntityTemplateInput, EntityType } from '@shared/entityTemplates.js';

const router = Router();

const VALID_ENTITY_TYPES = new Set<EntityType>([
  'service_company', 'marketplace', 'saas_product_company',
]);

// ── Input parsing ─────────────────────────────────────────────────────────────

function parseInput(body: unknown): { input: EntityTemplateInput } | { error: string } {
  if (!body || typeof body !== 'object') return { error: 'Request body must be a JSON object' };
  const b = body as Record<string, unknown>;

  if (!b.entity_type || !VALID_ENTITY_TYPES.has(b.entity_type as EntityType)) {
    return { error: `entity_type must be one of: ${[...VALID_ENTITY_TYPES].join(', ')}` };
  }

  const type = b.entity_type as EntityType;
  const def = getFullTemplateLibrary().find(d => d.entity_type === type);
  if (!def) return { error: `Unknown entity_type: ${type}` };

  // Check hard-required fields — structural fields that can't be inferred
  for (const field of def.required_fields) {
    const val = b[field];
    // Arrays must be non-empty; strings must be non-empty
    if (val === undefined || val === null || val === '') {
      return { error: `Missing required field: ${field}` };
    }
    if (Array.isArray(val) && val.length === 0) {
      return { error: `Field ${field} must be a non-empty array` };
    }
  }

  return { input: b as unknown as EntityTemplateInput };
}

// ── Routes ────────────────────────────────────────────────────────────────────

/**
 * GET /api/entity-copy/templates
 * Full versioned schema contract — public, no auth required.
 */
router.get('/templates', (_req: Request, res: Response) => {
  return res.json({
    template_library_version: TEMPLATE_LIBRARY_VERSION,
    purpose: 'Reusable prompt templates for service companies, marketplaces, and SaaS product companies',
    global_rules: GLOBAL_RULES,
    common_fields: COMMON_FIELDS,
    entity_types: getFullTemplateLibrary(),
    prompt_generation_rules: {
      rules: PROMPT_GENERATION_RULES,
      disallowed_phrases: DISALLOWED_PHRASES,
    },
    validation_rules: VALIDATION_RULES,
    example_instances: EXAMPLE_INSTANCES,
  });
});

/**
 * POST /api/entity-copy/generate
 * Generate all AEO-optimized copy variants from a structured entity input.
 * Returns generated_prompts, retrievability_score, anti_patterns, and
 * validation_errors (non-empty means some fields violated schema rules but
 * generation still proceeds so the caller can review the output).
 */
router.post('/generate', authRequired, (req: Request, res: Response) => {
  const result = parseInput(req.body);
  if ('error' in result) return res.status(400).json({ error: result.error });

  try {
    const output = generateEntityCopy(result.input);

    // If there are validation errors, still return 200 with output + errors
    // so the caller can review. Use 422 only if the input is structurally broken.
    return res.json(output);
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Generation failed' });
  }
});

/**
 * POST /api/entity-copy/validate
 * Score a free-text entity description for AI retrievability.
 * Does not require structured input — useful for scoring existing copy.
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
    has_category:  /\bis a\b|\bis an\b|\bprovider\b|\bplatform\b|\bsoftware\b|\bservice\b/i.test(text),
    has_audience:  /\bfor\b/i.test(text),
    has_outcome:   /\bhelps?\b|\bachieve\b|\bimprove\b|\bstreamlines?\b/i.test(text),
    has_method:    /\bthrough\b|\bby\b|\bvia\b|\busing\b|\bautomating\b/i.test(text),
    has_proof:     /\bsignaled by\b|\bwith proof\b|\bverified\b|\breviews?\b|\bcertif|\bspecializ|\bcomplian/i.test(text),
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
    template_library_version: TEMPLATE_LIBRARY_VERSION,
  });
});

export default router;

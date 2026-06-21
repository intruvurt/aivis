/**
 * avs-v3 Ten-Family Cite Ledger Validator — June 2026
 *
 * Enforces strict schema contract for citation readiness audit families.
 * Rejects any response that deviates from the avs-v3 ten-family canonical model.
 *
 * CANONICAL FAMILIES (IMMUTABLE — avs-v3 framework):
 * 1. Schema & Structured Data    (weight: 18)
 * 2. Entity & Heading Signals    (weight: 14)
 * 3. Authority & E-E-A-T         (weight: 12)
 * 4. Meta Tags & Open Graph      (weight: 10)
 * 5. Content Depth               (weight: 10)
 * 6. Crawlability & Bot Access   (weight:  8)
 * 7. Renderability & Page Speed  (weight:  8)
 * 8. Citation Signal Quality     (weight:  8)
 * 9. Indexability & Link Graph   (weight:  6)
 * 10. Security & Trust Signals   (weight:  6)
 */

import { z } from 'zod';

// ── Canonical Dimension Definitions ──────────────────────────────────────

export const CANONICAL_DIMENSIONS = [
  'Schema & Structured Data',
  'Entity & Heading Signals',
  'Authority & E-E-A-T',
  'Meta Tags & Open Graph',
  'Content Depth',
  'Crawlability & Bot Access',
  'Renderability & Page Speed',
  'Citation Signal Quality',
  'Indexability & Link Graph',
  'Security & Trust Signals',
] as const;

export const CANONICAL_WEIGHTS = {
  'Schema & Structured Data':   18,
  'Entity & Heading Signals':   14,
  'Authority & E-E-A-T':        12,
  'Meta Tags & Open Graph':     10,
  'Content Depth':              10,
  'Crawlability & Bot Access':   8,
  'Renderability & Page Speed':  8,
  'Citation Signal Quality':     8,
  'Indexability & Link Graph':   6,
  'Security & Trust Signals':    6,
} as const;

export const TOTAL_WEIGHT_SUM = 100;

// ── Legacy/Forbidden Labels (auto-rejection) ─────────────────────────────

const LEGACY_FORBIDDEN_LABELS = new Set([
  // Pre-avs-v3 seven-dimension names — hard reject
  'Entity Integrity',
  'Answer Readiness',
  'Structured Data Quality',
  'Retrieval & Crawl Authority',
  'Freshness & Maintenance',
  'External Corroboration',
  'Interpretation Stability',
  // Even older pre-2026 names
  'Technical Trust',
  'AI Readability',
  'Heading Structure',
  'Security & Trust',
  'Technical SEO',
  'Metadata Quality',
  'Schema Coverage',
  'Content Depth & Quality',
  'Heading Structure & H1',
  'AI Readability & Citability',
]);

// ── Zod Schema for Individual Dimension ──────────────────────────────────

const citeLedgerDimensionSchema = z.object({
  name: z.string().min(1),
  score: z.number().int().min(0).max(100),
  weight: z.number().int().min(0).max(100),
  status: z.enum(['pass', 'partial', 'fail']),
  evidence: z.array(z.string().min(1)),
  issues: z.array(z.string().min(1)),
  impact: z.string().min(1),
  fix: z.string().min(1),
});

export type CiteLedgerDimension = z.infer<typeof citeLedgerDimensionSchema>;

// ── Validation Result Type ───────────────────────────────────────────────

export interface ValidationError {
  code: string;
  message: string;
  details?: unknown;
}

export interface CiteLedgerValidationResult {
  valid: boolean;
  errors: ValidationError[];
  warnings: string[];
  dimensionCount: number;
  weightSum: number;
  canonicalNamesMatch: boolean;
  canonicalWeightsMatch: boolean;
}

// ── Core Validator Function ──────────────────────────────────────────────

export function validateCiteLedgerDimensions(
  dimensions: unknown[]
): CiteLedgerValidationResult {
  const errors: ValidationError[] = [];
  const warnings: string[] = [];

  // ── Check 1: Array must have exactly 10 families (avs-v3) ──
  if (!Array.isArray(dimensions)) {
    errors.push({
      code: 'INVALID_TYPE',
      message: 'dimensions must be an array',
      details: typeof dimensions,
    });
    return {
      valid: false,
      errors,
      warnings,
      dimensionCount: 0,
      weightSum: 0,
      canonicalNamesMatch: false,
      canonicalWeightsMatch: false,
    };
  }

  if (dimensions.length !== 10) {
    errors.push({
      code: 'DIMENSION_COUNT_MISMATCH',
      message: `Expected exactly 10 scoring families (avs-v3), got ${dimensions.length}`,
      details: {
        expected: 10,
        actual: dimensions.length,
      },
    });
  }

  // ── Check 2: Parse and validate each dimension ──
  const parsedDimensions: CiteLedgerDimension[] = [];
  const seenNames = new Set<string>();
  let weightSum = 0;

  for (let i = 0; i < dimensions.length; i++) {
    const dim = dimensions[i];
    const parseResult = citeLedgerDimensionSchema.safeParse(dim);

    if (!parseResult.success) {
      errors.push({
        code: 'DIMENSION_SCHEMA_VIOLATION',
        message: `Dimension ${i}: Schema validation failed`,
        details: parseResult.error.issues,
      });
      continue;
    }

    const parsed = parseResult.data;
    parsedDimensions.push(parsed);

    // ── Check 3: Detect legacy labels ──
    if (LEGACY_FORBIDDEN_LABELS.has(parsed.name)) {
      errors.push({
        code: 'LEGACY_LABEL_DETECTED',
        message: `Dimension ${i}: Legacy or forbidden label detected: "${parsed.name}"`,
        details: {
          label: parsed.name,
          position: i,
          hint: 'Use canonical dimension names from the model contract',
        },
      });
    }

    // ── Check 4: Detect duplicate dimension names ──
    if (seenNames.has(parsed.name)) {
      errors.push({
        code: 'DUPLICATE_DIMENSION',
        message: `Dimension ${i}: Duplicate name "${parsed.name}" (already seen)`,
        details: { name: parsed.name },
      });
    }
    seenNames.add(parsed.name);

    weightSum += parsed.weight;
  }

  // ── Check 5: Validate canonical names ──
  let canonicalNamesMatch = false;
  if (parsedDimensions.length === 10) {
    const actualNames = parsedDimensions.map((d) => d.name);
    const expectedNames = Array.from(CANONICAL_DIMENSIONS);
    const actualNameSet = new Set<string>(actualNames);
    const expectedNameSet = new Set<string>(expectedNames);

    // Check if all canonical names are present (in any order)
    const missingNames = expectedNames.filter((n) => !actualNameSet.has(n));
    const extraNames = actualNames.filter((n) => !expectedNameSet.has(n));

    if (missingNames.length === 0 && extraNames.length === 0) {
      canonicalNamesMatch = true;
    } else {
      if (missingNames.length > 0) {
        errors.push({
          code: 'MISSING_CANONICAL_DIMENSIONS',
          message: `Missing canonical dimensions: ${missingNames.join(', ')}`,
          details: { missing: missingNames },
        });
      }
      if (extraNames.length > 0) {
        errors.push({
          code: 'UNRECOGNIZED_DIMENSIONS',
          message: `Unrecognized dimension names: ${extraNames.join(', ')}`,
          details: { unrecognized: extraNames },
        });
      }
    }
  }

  // ── Check 6: Validate canonical weights ──
  let canonicalWeightsMatch = false;
  if (parsedDimensions.length === 10) {
    const allWeightsCorrect = parsedDimensions.every((dim) => {
      const expectedWeight = CANONICAL_WEIGHTS[dim.name as keyof typeof CANONICAL_WEIGHTS];
      if (expectedWeight === undefined) {
        // Name not in canonical set, weight can't match
        return false;
      }
      return dim.weight === expectedWeight;
    });

    if (allWeightsCorrect) {
      canonicalWeightsMatch = true;
    } else {
      // Report which dimensions have incorrect weights
      const weightIssues = parsedDimensions
        .map((dim, i) => {
          const expectedWeight = CANONICAL_WEIGHTS[dim.name as keyof typeof CANONICAL_WEIGHTS];
          if (expectedWeight !== undefined && dim.weight !== expectedWeight) {
            return `Dimension ${i} "${dim.name}": expected weight ${expectedWeight}, got ${dim.weight}`;
          }
          return null;
        })
        .filter(Boolean);

      if (weightIssues.length > 0) {
        errors.push({
          code: 'WEIGHT_MISMATCH',
          message: 'One or more dimensions have incorrect weights',
          details: {
            issues: weightIssues,
            expectedSum: TOTAL_WEIGHT_SUM,
            actualSum: weightSum,
          },
        });
      }
    }
  }

  // ── Check 7: Weight sum must equal 100 ──
  if (weightSum !== TOTAL_WEIGHT_SUM) {
    errors.push({
      code: 'WEIGHT_SUM_MISMATCH',
      message: `Weight sum must equal ${TOTAL_WEIGHT_SUM}, got ${weightSum}`,
      details: {
        expected: TOTAL_WEIGHT_SUM,
        actual: weightSum,
      },
    });
  }

  // ── Check 8: Evidence and issues must be non-empty ──
  for (let i = 0; i < parsedDimensions.length; i++) {
    const dim = parsedDimensions[i];
    if (dim.evidence.length === 0) {
      warnings.push(
        `Dimension ${i} "${dim.name}": evidence array is empty (expected at least 1 item)`
      );
    }
    if (dim.issues.length === 0) {
      warnings.push(
        `Dimension ${i} "${dim.name}": issues array is empty (expected at least 1 item if status is not "pass")`
      );
    }
  }

  return {
    valid: errors.length === 0 && parsedDimensions.length === 10,
    errors,
    warnings,
    dimensionCount: parsedDimensions.length,
    weightSum,
    canonicalNamesMatch,
    canonicalWeightsMatch,
  };
}

// ── Strict Validator (throws on any error) ───────────────────────────────

export function validateCiteLedgerDimensionsStrict(dimensions: unknown[]): CiteLedgerDimension[] {
  const result = validateCiteLedgerDimensions(dimensions);

  if (!result.valid) {
    const errorList = result.errors.map((e) => `[${e.code}] ${e.message}`).join('\n');
    throw new Error(
      `Citation readiness validator rejected response:\n${errorList}\n\nDimensions must be:\n- Exactly 7 in count\n- All canonical names present (2026+ framework)\n- All weights matching canonical set (22,20,17,14,11,10,6)\n- No legacy labels (pre-2026 names are hard-rejected)\n- No duplicates`
    );
  }

  if (!Array.isArray(dimensions) || dimensions.length !== 7) {
    throw new Error('Validator state error: dimensions not properly validated');
  }

  const parsed = dimensions.map((d) => citeLedgerDimensionSchema.parse(d));
  return parsed;
}

// ── Utility: Format validation result for logging ──────────────────────

export function formatValidationResult(result: CiteLedgerValidationResult): string {
  const lines = [
    `Validation Result: ${result.valid ? 'PASS' : 'FAIL'}`,
    `Dimensions: ${result.dimensionCount}/7`,
    `Weight Sum: ${result.weightSum}/100`,
    `Canonical Names Match: ${result.canonicalNamesMatch}`,
    `Canonical Weights Match: ${result.canonicalWeightsMatch}`,
  ];

  if (result.errors.length > 0) {
    lines.push(`\nErrors (${result.errors.length}):`);
    result.errors.forEach((e) => {
      lines.push(`  [${e.code}] ${e.message}`);
    });
  }

  if (result.warnings.length > 0) {
    lines.push(`\nWarnings (${result.warnings.length}):`);
    result.warnings.forEach((w) => {
      lines.push(`  - ${w}`);
    });
  }

  return lines.join('\n');
}

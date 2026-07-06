/**
 * Audit Response Validator — avs-v3 Ten-Family Enforcement
 *
 * Validates AI-generated audit responses to ensure:
 * - Exactly 10 scoring families present in cite_ledger
 * - All family names match canonical avs-v3 set exactly
 * - All weights match canonical weights exactly (18,14,12,10,10,8,8,8,6,6)
 * - No legacy or forbidden labels
 * - No duplicate families
 *
 * Use this validator before persisting any audit response to the database.
 */

import { z } from 'zod';
import {
  validateCiteLedgerDimensions,
  validateCiteLedgerDimensionsStrict,
  formatValidationResult,
  type CiteLedgerValidationResult,
  type CiteLedgerDimension,
  CANONICAL_DIMENSIONS,
} from '../schemas/citeLedgerValidator.js';

// ── Audit Response Shape ──────────────────────────────────────────────────

export interface AuditResponseCiteLedger {
  cite_ledger_score: number;
  data_confidence: 'high' | 'medium' | 'low';
  dimensions: unknown[];
  brag_entries?: unknown[];
  hard_blockers?: unknown[];
  verdict?: string;
  top_fixes?: unknown[];
  citation_probability?: {
    score: number;
    confidence: 'low' | 'medium' | 'high';
    reasoning: string;
  };
}

export interface AuditResponse {
  url: string;
  visibility_score: number;
  category_grades?: Record<string, unknown>;
  recommendations?: unknown[];
  evidence?: unknown[];
  cite_ledger: AuditResponseCiteLedger;
  [key: string]: unknown;
}

// ── Validation Result ─────────────────────────────────────────────────────

export interface AuditResponseValidationResult {
  valid: boolean;
  auditUrl: string;
  citeLedgerValidation: CiteLedgerValidationResult;
  dimensionCount: number;
  errors: Array<{
    code: string;
    message: string;
  }>;
  warnings: string[];
  parsedDimensions?: CiteLedgerDimension[];
}

// ── Core Validator ────────────────────────────────────────────────────────

export function validateAuditResponse(response: unknown): AuditResponseValidationResult {
  const errors: Array<{ code: string; message: string }> = [];
  const warnings: string[] = [];
  let auditUrl = 'unknown';
  let citeLedgerValidation: CiteLedgerValidationResult = {
    valid: false,
    errors: [],
    warnings: [],
    dimensionCount: 0,
    weightSum: 0,
    canonicalNamesMatch: false,
    canonicalWeightsMatch: false,
  };

  // ── Check 1: Response is an object with required fields ──
  if (!response || typeof response !== 'object') {
    errors.push({
      code: 'INVALID_RESPONSE_TYPE',
      message: 'Audit response must be an object',
    });
    return {
      valid: false,
      auditUrl,
      citeLedgerValidation,
      dimensionCount: 0,
      errors,
      warnings,
    };
  }

  const audit = response as Record<string, unknown>;
  auditUrl = String(audit.url || 'unknown');

  const directCiteLedger = audit.cite_ledger;
  const nestedCiteLedger =
    audit.brag_validation &&
      typeof audit.brag_validation === 'object' &&
      !Array.isArray(audit.brag_validation)
      ? (audit.brag_validation as Record<string, unknown>).cite_ledger
      : null;

  const citeLedger =
    directCiteLedger && typeof directCiteLedger === 'object' && !Array.isArray(directCiteLedger)
      ? (directCiteLedger as Record<string, unknown>)
      : nestedCiteLedger && typeof nestedCiteLedger === 'object' && !Array.isArray(nestedCiteLedger)
        ? (nestedCiteLedger as Record<string, unknown>)
        : null;

  if (!citeLedger) {
    errors.push({
      code: 'MISSING_CITE_LEDGER',
      message: 'cite_ledger field must be present and be an object',
    });
    return {
      valid: false,
      auditUrl,
      citeLedgerValidation,
      dimensionCount: 0,
      errors,
      warnings,
    };
  }

  if (citeLedger !== directCiteLedger) {
    warnings.push('Using legacy brag_validation.cite_ledger container during audit validation');
  }

  // ── Check 3: dimensions field is present and is an array ──
  if (!Array.isArray(citeLedger.dimensions)) {
    errors.push({
      code: 'INVALID_DIMENSIONS_FIELD',
      message: 'cite_ledger.dimensions must be an array',
    });
    return {
      valid: false,
      auditUrl,
      citeLedgerValidation,
      dimensionCount: 0,
      errors,
      warnings,
    };
  }

  // ── Check 4: Validate dimensions using the avs-v3 ten-family validator ──
  citeLedgerValidation = validateCiteLedgerDimensions(citeLedger.dimensions);

  if (!citeLedgerValidation.valid) {
    // Convert validator errors to audit response errors
    for (const validatorError of citeLedgerValidation.errors) {
      errors.push({
        code: validatorError.code,
        message: validatorError.message,
      });
    }
  }

  // ── Check 5: cite_ledger_score should match visibility_score ──
  const visibilityScore = typeof audit.visibility_score === 'number' ? audit.visibility_score : null;
  const citeLedgerScore = typeof citeLedger.cite_ledger_score === 'number' ? citeLedger.cite_ledger_score : null;

  if (visibilityScore !== null && citeLedgerScore !== null && visibilityScore !== citeLedgerScore) {
    warnings.push(
      `cite_ledger_score (${citeLedgerScore}) does not match visibility_score (${visibilityScore})`
    );
  }

  // ── Merge validator warnings ──
  warnings.push(...citeLedgerValidation.warnings);

  const isValid = errors.length === 0 && citeLedgerValidation.valid;

  return {
    valid: isValid,
    auditUrl,
    citeLedgerValidation,
    dimensionCount: citeLedgerValidation.dimensionCount,
    errors,
    warnings,
    parsedDimensions: isValid ? (citeLedger.dimensions as CiteLedgerDimension[]) : undefined,
  };
}

// ── Strict Validator (throws on any error) ────────────────────────────────

export function validateAuditResponseStrict(response: unknown): AuditResponse & {
  __validated_dimensions: CiteLedgerDimension[];
} {
  const validation = validateAuditResponse(response);

  if (!validation.valid) {
    const errorList = validation.errors.map((e) => `[${e.code}] ${e.message}`).join('\n');
    const fullMessage = [
      `Audit response validation failed for ${validation.auditUrl}:`,
      errorList,
      '',
      'Cite ledger validator report:',
      formatValidationResult(validation.citeLedgerValidation),
    ].join('\n');

    throw new Error(fullMessage);
  }

  if (!validation.parsedDimensions) {
    throw new Error('Validator state error: dimensions not available after validation');
  }

  const auditResponse = response as AuditResponse;
  return Object.assign(auditResponse, {
    __validated_dimensions: validation.parsedDimensions,
  });
}

// ── Utility: Format full validation report ───────────────────────────────

export function formatAuditResponseValidationReport(validation: AuditResponseValidationResult): string {
  const lines = [
    `═══════════════════════════════════════════════════════════════════`,
    `AUDIT RESPONSE VALIDATION REPORT`,
    `═══════════════════════════════════════════════════════════════════`,
    `URL: ${validation.auditUrl}`,
    `Status: ${validation.valid ? '✓ PASS' : '✗ FAIL'}`,
    `Dimensions: ${validation.dimensionCount}/10`,
    ``,
  ];

  if (validation.errors.length > 0) {
    lines.push(`ERRORS (${validation.errors.length}):`);
    validation.errors.forEach((e) => {
      lines.push(`  [${e.code}] ${e.message}`);
    });
    lines.push('');
  }

  if (validation.warnings.length > 0) {
    lines.push(`WARNINGS (${validation.warnings.length}):`);
    validation.warnings.forEach((w) => {
      lines.push(`  ⚠ ${w}`);
    });
    lines.push('');
  }

  lines.push('CITE LEDGER VALIDATOR DETAIL:');
  lines.push(formatValidationResult(validation.citeLedgerValidation));
  lines.push(`═══════════════════════════════════════════════════════════════════`);

  return lines.join('\n');
}

// ── Middleware: Wrap response parsing with validation ─────────────────────

export async function parseAndValidateAuditResponse(
  jsonString: string,
  strict = true
): Promise<AuditResponse & { __validated_dimensions?: CiteLedgerDimension[] }> {
  let response: unknown;

  try {
    response = JSON.parse(jsonString);
  } catch (err) {
    throw new Error(`Failed to parse audit response JSON: ${err instanceof Error ? err.message : String(err)}`);
  }

  if (strict) {
    return validateAuditResponseStrict(response);
  } else {
    const validation = validateAuditResponse(response);
    if (!validation.valid) {
      console.warn(
        `Audit response validation warnings:\n${formatAuditResponseValidationReport(validation)}`
      );
    }
    const result = response as AuditResponse;
    if (validation.parsedDimensions) {
      result.__validated_dimensions = validation.parsedDimensions;
    }
    return result;
  }
}

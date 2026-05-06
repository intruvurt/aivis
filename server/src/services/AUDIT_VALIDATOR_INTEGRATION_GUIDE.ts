/**
 * Integration Guide: 7-Dimension Validator in Audit Pipeline
 *
 * This document shows how to integrate the validators into your audit response
 * parsing pipeline to ensure bad AI outputs are rejected before persistence.
 */

// ─────────────────────────────────────────────────────────────────────────────
// OPTION 1: In an audit response endpoint (Express route)
// ─────────────────────────────────────────────────────────────────────────────

// Example: POST /api/audits/responses

import { Router, Request, Response } from 'express';
import {
  parseAndValidateAuditResponse,
  validateAuditResponse,
  formatAuditResponseValidationReport,
  type AuditResponse,
} from '../services/auditResponseValidator.js';

const router = Router();

/**
 * Strict mode: rejects any response that violates 7-dimension contract
 * Returns 422 Unprocessable Entity if validation fails
 */
router.post('/api/audits/responses/strict', async (req: Request, res: Response) => {
  try {
    const jsonString = JSON.stringify(req.body || {});
    const validatedResponse = await parseAndValidateAuditResponse(jsonString, true);

    // At this point, response is guaranteed to have exactly 7 dimensions
    // with canonical names and weights
    console.log(`✓ Audit response validated for ${validatedResponse.url}`);
    console.log(`  Dimensions: ${validatedResponse.__validated_dimensions?.length ?? 0}/7`);

    // Persist to database
    await persistAuditResponseToDB(validatedResponse);

    return res.status(200).json({
      success: true,
      message: 'Audit response accepted and validated',
      url: validatedResponse.url,
      dimensionCount: validatedResponse.__validated_dimensions?.length,
    });
  } catch (error) {
    console.error(`✗ Audit response validation failed: ${error instanceof Error ? error.message : error}`);
    return res.status(422).json({
      error: 'Audit response failed validation',
      message: error instanceof Error ? error.message : 'Unknown error',
      hint: 'Response must contain exactly 7 dimensions with canonical names and weights (20,18,15,15,12,10,10)',
    });
  }
});

/**
 * Lenient mode: accepts response but logs warnings if dimensions don't match
 * Returns 200 but includes validation report in response
 */
router.post('/api/audits/responses/lenient', async (req: Request, res: Response) => {
  try {
    const jsonString = JSON.stringify(req.body || {});
    const response = await parseAndValidateAuditResponse(jsonString, false);

    // Persist even if there are warnings
    await persistAuditResponseToDB(response);

    return res.status(200).json({
      success: true,
      message: 'Audit response accepted (with validation warnings)',
      url: response.url,
      validatedDimensions: response.__validated_dimensions?.length ?? 0,
      warnings: response.__validated_dimensions ? [] : ['Dimensions did not pass validation'],
    });
  } catch (error) {
    return res.status(500).json({
      error: 'Failed to process audit response',
      message: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// OPTION 2: In a worker/background job (async processing)
// ─────────────────────────────────────────────────────────────────────────────

import {
  validateAuditResponse,
  formatAuditResponseValidationReport,
} from '../services/auditResponseValidator.js';

async function processAuditResponseJob(jobData: { responseJson: string; auditId: string }) {
  const validation = validateAuditResponse(JSON.parse(jobData.responseJson));

  if (!validation.valid) {
    console.error(
      `Audit response ${validation.auditUrl} failed validation:\n` +
        formatAuditResponseValidationReport(validation)
    );

    // Queue for manual review
    await queueAuditResponseForManualReview(jobData.auditId, validation);
    return;
  }

  // Dimensions are validated — safe to persist
  const response = JSON.parse(jobData.responseJson);
  await persistAuditResponseToDB(response);
  console.log(`✓ Audit ${jobData.auditId} response validated and persisted`);
}

// ─────────────────────────────────────────────────────────────────────────────
// OPTION 3: In AI response post-processing (after calling AI provider)
// ─────────────────────────────────────────────────────────────────────────────

import { callAIProvider } from '../services/aiProviders.js';
import { validateAuditResponseStrict } from '../services/auditResponseValidator.js';

async function runAuditWithValidation(auditId: string, prompt: string) {
  // Call AI to get audit response
  const aiResponse = await callAIProvider({
    model: 'gpt-5-nano',
    messages: [{ role: 'user', content: prompt }],
    temperature: 0,
  });

  let parsedResponse: any;
  try {
    parsedResponse = JSON.parse(aiResponse.content);
  } catch {
    throw new Error(`AI response is not valid JSON: ${aiResponse.content.slice(0, 200)}`);
  }

  // Validate response structure and 7 dimensions
  const validatedResponse = validateAuditResponseStrict(parsedResponse);

  // At this point, we know:
  // - Response has cite_ledger with exactly 7 dimensions
  // - All dimension names match canonical set
  // - All weights match canonical weights (20,18,15,15,12,10,10)
  // - No legacy labels or duplicates

  console.log(`✓ AI audit response validated for ${validatedResponse.url}`);
  console.log(`  Dimensions: ${validatedResponse.__validated_dimensions.length}/7 ✓`);
  console.log(`  Citation probability: ${validatedResponse.cite_ledger?.citation_probability?.score ?? 'N/A'}`);

  // Safe to persist
  await persistAuditResponseToDB(validatedResponse);
}

// ─────────────────────────────────────────────────────────────────────────────
// HELPER: Placeholder for persistence layer
// ─────────────────────────────────────────────────────────────────────────────

async function persistAuditResponseToDB(response: any) {
  const pool = getPool();
  // Example insert (adapt to your schema):
  await pool.query(
    `INSERT INTO audit_responses (url, visibility_score, cite_ledger_json, created_at)
     VALUES ($1, $2, $3, NOW())`,
    [response.url, response.visibility_score, JSON.stringify(response.cite_ledger)]
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// MONITORING: Log all validation events
// ─────────────────────────────────────────────────────────────────────────────

import { Logger } from '../lib/logger.js';

const logger = new Logger('AuditResponseValidator');

function logValidationEvent(validation: any, eventType: 'PASS' | 'FAIL') {
  const level = eventType === 'PASS' ? 'info' : 'warn';
  logger[level](`Audit validation ${eventType}`, {
    url: validation.auditUrl,
    dimensionCount: validation.dimensionCount,
    canonicalMatch: validation.citeLedgerValidation?.canonicalNamesMatch,
    weightsMatch: validation.citeLedgerValidation?.canonicalWeightsMatch,
    errors: validation.errors.length,
    warnings: validation.warnings.length,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// KEY INVARIANT: This validator ensures determinism
// ─────────────────────────────────────────────────────────────────────────────

/**
 * BEFORE this validator:
 * - AI could output 6, 7, or 8 dimensions
 * - Dimension names could drift (e.g., "Technical SEO" vs "Technical Trust")
 * - Weights could be incorrect (e.g., 25, 22, 20, 15, 10, 8)
 * - Legacy labels could reappear
 *
 * AFTER this validator:
 * - Response MUST have exactly 7 dimensions or be rejected
 * - Dimension names MUST match canonical set or response is rejected
 * - Weights MUST match exactly (20, 18, 15, 15, 12, 10, 10) or response is rejected
 * - Legacy labels = automatic hard rejection
 * - No fallback, no defaults, no fuzzy matching
 *
 * Result: Citation readiness audits are now deterministic and reproducible.
 */

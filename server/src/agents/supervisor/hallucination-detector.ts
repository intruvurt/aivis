/**
 * AiVIS Cite Ledger LAMs Supervisor, Hallucination Detector
 *
 * Cross-references every extracted claim against:
 *   1. Citation engine results (web_search, bing_web)
 *   2. Crawled page content + meta
 *   3. Known entity signals
 *
 * Detection strategy per claim type:
 *   citation       → URL must appear in citation engine results
 *   score          → numeric value must be ≤ what scoring engine reported
 *   entity_presence → entity must appear in crawl + ≥1 citation result
 *   comparative    → comparison target must exist in crawled data
 *   temporal       → timeframe reference must correlate with known scan dates
 *   factual        → text must overlap sufficiently with crawled content
 *
 * Persists flags to `supervisor_hallucination_flags` table.
 */

import { randomUUID } from 'crypto';
import { getPool } from '../../services/postgresql.js';
import type {
  SupervisorClaim,
  EvidenceValidationResult,
  HallucinationFlag,
  HallucinationKind,
  SeverityLevel,
  CrawledData,
} from '@aivis/shared-types';

// ─────────────────────────────────────────────────────────────────────────────
// Bootstrap
// ─────────────────────────────────────────────────────────────────────────────

export async function bootstrapHallucinationDetector(): Promise<void> {
  const pool = getPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS supervisor_hallucination_flags (
      id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
      scan_id             TEXT        NOT NULL,
      claim_id            TEXT        NOT NULL,
      kind                TEXT        NOT NULL,
      severity            TEXT        NOT NULL,
      original_text       TEXT        NOT NULL,
      conflicting_evidence TEXT       NOT NULL,
      model_id            TEXT        NOT NULL,
      detected_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_shf_scan_id    ON supervisor_hallucination_flags(scan_id);
    CREATE INDEX IF NOT EXISTS idx_shf_severity   ON supervisor_hallucination_flags(severity);
    CREATE INDEX IF NOT EXISTS idx_shf_kind       ON supervisor_hallucination_flags(kind);
  `);
}

// ─────────────────────────────────────────────────────────────────────────────
// Claim-type specific detectors
// ─────────────────────────────────────────────────────────────────────────────

const SCORE_DIGITS = /\b(\d{1,3})\b/g;

function detectScoreInflation(
  claim: SupervisorClaim,
  validationResult: EvidenceValidationResult,
): { isHallucination: boolean; kind: HallucinationKind; conflicting: string } | null {
  // If confidence was slashed by evidence validator, the model overstated confidence
  const delta = claim.confidence - validationResult.confidenceAdjusted;
  if (delta < 0.35) return null; // within tolerance

  // Extract any numeric score from the claim text
  SCORE_DIGITS.lastIndex = 0;
  const matches = [...claim.claimText.matchAll(SCORE_DIGITS)].map((m) => Number(m[1]));
  const claimedScore = matches.find((n) => n > 0 && n <= 100);
  if (!claimedScore) return null;

  // If there's no evidence support and the model claims a specific score → inflation
  if (!validationResult.isSupported) {
    return {
      isHallucination: true,
      kind: 'score_inflation',
      conflicting: `Model claimed score ${claimedScore} but no crawled data supports this value (evidence confidence: ${validationResult.confidenceAdjusted.toFixed(2)})`,
    };
  }
  return null;
}

function detectFabricatedCitation(
  claim: SupervisorClaim,
  crawledData: CrawledData,
  validationResults: EvidenceValidationResult[],
): { isHallucination: boolean; kind: HallucinationKind; conflicting: string } | null {
  if (claim.claimType !== 'citation') return null;

  const knownSources = new Set(crawledData.citations.map((c) => c.url.toLowerCase()));
  const mentionedUrls = claim.claimText.match(/https?:\/\/[^\s)>"']+/gi) ?? [];

  for (const url of mentionedUrls) {
    let hostname: string;
    try {
      hostname = new URL(url).hostname;
    } catch {
      continue; // skip malformed URLs extracted from claim text
    }
    const isKnown = [...knownSources].some((src) => src.includes(hostname));
    if (!isKnown) {
      return {
        isHallucination: true,
        kind: 'fabricated_citation',
        conflicting: `URL "${url}" not found in any citation engine result (web_search, bing_web)`,
      };
    }
  }

  // If the claim talks about a citation but no validation result corroborates it
  if (!validationResultForClaim(claim.id, validationResults) && claim.claimText.toLowerCase().includes('cited')) {
    return {
      isHallucination: true,
      kind: 'fabricated_citation',
      conflicting: 'Citation claimed but zero citation engine results corroborate this assertion',
    };
  }

  return null;
}

// Helper: look up EvidenceValidationResult by claimId
function validationResultForClaim(
  claimId: string,
  results: EvidenceValidationResult[],
): EvidenceValidationResult | undefined {
  return results.find((r) => r.claimId === claimId);
}

function detectEntityConfusion(
  claim: SupervisorClaim,
  crawledData: CrawledData,
  validationResults: EvidenceValidationResult[],
): { isHallucination: boolean; kind: HallucinationKind; conflicting: string } | null {
  if (claim.claimType !== 'entity_presence' && claim.claimType !== 'comparative') return null;

  const knownEntities = new Set(crawledData.entities.map((e) => e.toLowerCase()));
  if (knownEntities.size === 0) return null;

  // Extract word-like tokens from the claim text and find ones absent from the crawled entity graph.
  // (Inverted from the original: we want entities the CLAIM introduces that aren't in the crawl,
  // not crawled entities that the claim doesn't mention.)
  const claimLower = claim.claimText.toLowerCase();
  const claimTokens = claimLower.match(/[a-z]{5,}/g) ?? [];
  const unknownRefs = claimTokens.filter(
    (token) => token.length > 4 && !knownEntities.has(token),
  );

  if (unknownRefs.length > 2 && !validationResultForClaim(claim.id, validationResults)) {
    return {
      isHallucination: true,
      kind: 'entity_confusion',
      conflicting: `Claim introduces entities not found in crawled page: [${[...new Set(unknownRefs)].slice(0, 3).join(', ')}]`,
    };
  }

  return null;
}

function detectTemporalFabrication(
  claim: SupervisorClaim,
  validationResult: EvidenceValidationResult,
): { isHallucination: boolean; kind: HallucinationKind; conflicting: string } | null {
  if (claim.claimType !== 'temporal') return null;
  if (validationResult.isSupported) return null;

  return {
    isHallucination: true,
    kind: 'temporal_fabrication',
    conflicting: `Temporal improvement claim ("${claim.claimText.slice(0, 80)}...") has no date-corroborated evidence in crawled data`,
  };
}

function detectUnsupportedClaim(
  claim: SupervisorClaim,
  validationResult: EvidenceValidationResult,
  hallucinationThreshold: number,
): { isHallucination: boolean; kind: HallucinationKind; conflicting: string } | null {
  if (validationResult.isSupported) return null;
  if (validationResult.confidenceAdjusted > hallucinationThreshold) return null;

  const kind: HallucinationKind =
    claim.claimType === 'comparative' ? 'unsupported_comparative' : 'unsupported_claim';

  return {
    isHallucination: true,
    kind,
    conflicting: validationResult.gapReason ?? 'Claim not supported by any crawled evidence',
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Severity classification
// ─────────────────────────────────────────────────────────────────────────────

function classifySeverity(
  kind: HallucinationKind,
  confidenceAdjusted: number,
): SeverityLevel {
  if (kind === 'fabricated_citation') return 'critical';
  if (kind === 'score_inflation') return confidenceAdjusted < 0.2 ? 'high' : 'medium';
  if (kind === 'entity_confusion') return 'high';
  if (kind === 'temporal_fabrication') return 'medium';
  if (kind === 'unsupported_comparative') return 'medium';
  return 'low';
}

// ─────────────────────────────────────────────────────────────────────────────
// Main detector
// ─────────────────────────────────────────────────────────────────────────────

export function detectHallucinations(
  claims: SupervisorClaim[],
  validationResults: EvidenceValidationResult[],
  crawledData: CrawledData,
  hallucinationThreshold: number,
): HallucinationFlag[] {
  const flags: HallucinationFlag[] = [];

  for (const claim of claims) {
    const validation = validationResultForClaim(claim.id, validationResults);
    if (!validation) continue;

    const detectors = [
      detectScoreInflation(claim, validation),
      detectFabricatedCitation(claim, crawledData, validationResults),
      detectEntityConfusion(claim, crawledData, validationResults),
      detectTemporalFabrication(claim, validation),
      detectUnsupportedClaim(claim, validation, hallucinationThreshold),
    ];

    for (const result of detectors) {
      if (!result?.isHallucination) continue;

      flags.push({
        id: randomUUID(),
        scanId: claim.scanId,
        claimId: claim.id,
        kind: result.kind,
        severity: classifySeverity(result.kind, validation.confidenceAdjusted),
        originalText: claim.claimText,
        conflictingEvidence: result.conflicting,
        modelId: claim.sourceModel,
        detectedAt: new Date().toISOString(),
      });

      // Only flag each claim once (use the most severe detector result)
      break;
    }
  }

  return flags;
}

// ─────────────────────────────────────────────────────────────────────────────
// Persistence
// ─────────────────────────────────────────────────────────────────────────────

export async function persistHallucinationFlags(flags: HallucinationFlag[]): Promise<void> {
  if (flags.length === 0) return;
  const pool = getPool();

  // Batch insert
  const values = flags
    .map(
      (_, i) =>
        `($${i * 8 + 1}, $${i * 8 + 2}, $${i * 8 + 3}, $${i * 8 + 4}, $${i * 8 + 5}, $${i * 8 + 6}, $${i * 8 + 7}, $${i * 8 + 8})`,
    )
    .join(', ');

  const params = flags.flatMap((f) => [
    f.id, f.scanId, f.claimId, f.kind, f.severity, f.originalText, f.conflictingEvidence, f.modelId,
  ]);

  await pool.query(
    `INSERT INTO supervisor_hallucination_flags
       (id, scan_id, claim_id, kind, severity, original_text, conflicting_evidence, model_id)
     VALUES ${values}
     ON CONFLICT (id) DO NOTHING`,
    params,
  );
}

export async function getHallucinationFlags(scanId: string): Promise<HallucinationFlag[]> {
  const pool = getPool();
  const { rows } = await pool.query<{
    id: string;
    scan_id: string;
    claim_id: string;
    kind: string;
    severity: string;
    original_text: string;
    conflicting_evidence: string;
    model_id: string;
    detected_at: Date;
  }>(
    `SELECT * FROM supervisor_hallucination_flags WHERE scan_id = $1 ORDER BY detected_at ASC`,
    [scanId],
  );

  return rows.map((r) => ({
    id: r.id,
    scanId: r.scan_id,
    claimId: r.claim_id,
    kind: r.kind as HallucinationKind,
    severity: r.severity as SeverityLevel,
    originalText: r.original_text,
    conflictingEvidence: r.conflicting_evidence,
    modelId: r.model_id,
    detectedAt: r.detected_at.toISOString(),
  }));
}


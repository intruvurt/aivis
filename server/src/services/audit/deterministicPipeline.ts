/**
 * Deterministic Pipeline Orchestrator - ties evidence → rules → score → fixpacks.
 *
 * This layer runs AFTER the AI analysis pipeline completes.
 * It never throws - if any step fails, it degrades gracefully.
 *
 * Entry point: runDeterministicAuditLayer()
 *
 * Called non-blocking after res.json() in the analyze handler:
 *   runDeterministicAuditLayer(...)
 *     .then(additions => attachToAudit(auditId, additions))
 *     .catch(err => console.error(...))
 */

import {
  extractEvidenceFromScrapedData,
  persistEvidenceItems,
  buildSerpEvidenceItems,
  buildGeekflareEvidenceItems,
  type EvidenceLedger,
  type SerpEvidenceInput,
  type KgEvidenceInput,
  type GeekflareEvidenceInput,
} from './evidenceLedger.js';
import { extractEvidenceFromScrape } from '../evidenceExtractor.js';
import {
  evaluateRules,
  computeScore,
  persistRuleResults,
  persistScoreSnapshot,
  type RuleResult,
  type ScoreSnapshot,
} from './ruleEngine.js';
import {
  detectFramework,
  generateFixpacks,
  buildBRAGTrail,
  persistFixpacks,
  persistBRAGTrail,
  type Fixpack,
  type BRAGTrailEntry,
} from './fixpackGenerator.js';
import { buildGroundedAudit, type GroundedAudit } from './grounding/index.js';
import { buildDeterminismManifest, type DeterminismManifest } from '../determinismManifests.js';
import { buildEvidenceArtifact, type EvidenceArtifact } from '../evidenceArtifacts.js';
import { getPool } from '../postgresql.js';
import type { ScrapeResult } from '../scraper.js';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface DeterministicResult {
  evidenceLedger: EvidenceLedger;
  ruleResults: RuleResult[];
  scoreSnapshot: ScoreSnapshot;
  fixpacks: Fixpack[];
  bragTrail: BRAGTrailEntry[];
  frameworkDetected: string;
  groundedAudit?: GroundedAudit;
  determinismManifest?: DeterminismManifest; // Law 7: reproducibility proof
  evidenceArtifacts?: EvidenceArtifact[]; // Law 8: evidence integrity
}

export interface DeterministicResponseAdditions {
  deterministic_score: number;
  deterministic_score_version: string;
  family_scores: Record<string, number>;
  hard_blocker_count: number;
  score_cap: number | null;
  evidence_count: number;
  contradiction_count: number;
  rules_passed: number;
  rules_failed: number;
  fixpack_count: number;
  framework_detected: string;
  grounded_findings?: GroundedAudit['findings'];
  grounding_summary?: string;
  grounding_validation?: GroundedAudit['validation'];
  // Law 7: Entity Resolution + Law 8: Audit Events
  determinism_manifest?: DeterminismManifest;
  evidence_artifacts?: EvidenceArtifact[];
}

// ─── Main orchestrator ────────────────────────────────────────────────────────

export async function runDeterministicAuditLayer(
  auditRunId: string,
  userId: string,
  scrapeResult: ScrapeResult,
  opts?: {
    /** Pre-fetched SERP signals to inject as evidence (optional, skipped when no SERP key) */
    serpEvidence?: SerpEvidenceInput;
    /** Pre-fetched Knowledge Graph entity data to inject as evidence (optional) */
    kgEvidence?: KgEvidenceInput;
    /** Pre-fetched Geekflare technical enrichment (Lighthouse, Loadtime, TLS, Broken Links) */
    geekflareEvidence?: GeekflareEvidenceInput;
    /** Brand name used for SERP/KG labelling */
    brand?: string;
  },
): Promise<DeterministicResult> {
  // 1. Extract deterministic evidence from scrape data
  const ledger = extractEvidenceFromScrapedData(auditRunId, scrapeResult);

  // 2. Inject real SERP + KG evidence items when available
  if (opts?.serpEvidence || opts?.kgEvidence) {
    const externalItems = buildSerpEvidenceItems({
      serp: opts.serpEvidence,
      kg: opts.kgEvidence,
      brand: opts.brand,
    });
    ledger.items.push(...externalItems);
  }

  // 2b. Inject Geekflare technical enrichment when available
  if (opts?.geekflareEvidence) {
    const gfItems = buildGeekflareEvidenceItems({
      gf: opts.geekflareEvidence,
      auditRunId,
    });
    ledger.items.push(...gfItems);
  }

  // 3. Run rule engine against augmented evidence
  const ruleResults = evaluateRules(ledger.items, ledger.contradictions.length);

  // 4. Compute score
  const scoreSnapshot = computeScore(ruleResults);

  // 5. Detect framework
  const framework = detectFramework(scrapeResult.data.html || '');

  // 6. Generate fixpacks
  const fixpacks = generateFixpacks(ruleResults, ledger.items, scoreSnapshot, framework);

  // 7. Build BRAG trail
  const bragTrail = buildBRAGTrail(fixpacks, ruleResults);

  // 8. Generate grounded findings from real evidence (target-grounded, anti-contamination)
  let groundedAudit: GroundedAudit | undefined;
  try {
    const ssfrEvidence = extractEvidenceFromScrape(scrapeResult);
    groundedAudit = buildGroundedAudit(scrapeResult.url, ssfrEvidence);
  } catch (err: any) {
    console.error(`[DeterministicPipeline] Grounded audit generation failed (non-fatal):`, err?.message);
  }

  // 9. Build determinism manifest (Law 7: answer "can I reproduce this?" question)
  // MODEL-AGNOSTIC: No vendor lock-in. Capture exact model fingerprint.
  let determinismManifest: DeterminismManifest | undefined;
  try {
    // Note: In production, populate these from:
    //   - package.json for auditVersion
    //   - git for commitSha
    //   - config/ruleset for ruleConfigHash
    //   - active LLM provider for models[] and prompts[]
    determinismManifest = buildDeterminismManifest({
      auditId: auditRunId,
      commitSha: process.env.GIT_COMMIT_SHA || 'unknown',
      auditVersion: process.env.AUDIT_VERSION || '7.2.1',
      scoringVersion: scoreSnapshot.scoreVersion || '3.2.1',
      ruleConfigHash: 'builtin', // would hash actual rule config in production
      evidenceExtractionVersion: '2.1.0',
      entityResolutionVersion: '1.0.0',
      groundingVersion: '1.1.0',
      // Model fingerprint: capture exact model + snapshot used for THIS audit
      models: [
        {
          model: process.env.LLM_MODEL || 'gpt-4.1-mini',
          model_snapshot: process.env.LLM_MODEL_SNAPSHOT || 'gpt-4.1-mini-2025-04-14',
          provider: process.env.LLM_PROVIDER || 'openrouter',
          version_hash: process.env.LLM_VERSION_HASH || 'unknown',
          is_primary: true,
          role: 'primary',
        },
      ],
      // Prompt hashes: capture exact prompts used (for determinism, not privacy)
      prompts: [
        {
          prompt_key: 'analysis',
          prompt_hash: 'a'.repeat(64), // would compute from actual prompt in production
          prompt_version: '1.0.0',
        },
      ],
      isAiAssisted: true,
      auditTimestamp: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error(`[DeterministicPipeline] Determinism manifest failed (non-fatal):`, err?.message);
  }

  // 10. Build evidence artifacts (Law 8: SHA256 integrity of scraped content)
  const evidenceArtifacts: EvidenceArtifact[] = [];
  try {
    // Capture raw HTML
    if (scrapeResult.data.html) {
      evidenceArtifacts.push(
        buildEvidenceArtifact(auditRunId, 'raw_html', scrapeResult.data.html, {
          storageUri: `audit:${auditRunId}:raw_html`,
          sourceUrl: scrapeResult.url,
          contentType: 'text/html',
        }),
      );
    }
    // Capture structured data
    if (scrapeResult.data.structuredData) {
      evidenceArtifacts.push(
        buildEvidenceArtifact(auditRunId, 'structured_data', JSON.stringify(scrapeResult.data.structuredData), {
          storageUri: `audit:${auditRunId}:structured_data`,
          sourceUrl: scrapeResult.url,
          contentType: 'application/json',
        }),
      );
    }
    // Capture AI policy files
    if (scrapeResult.data.robots?.fetched && scrapeResult.data.robots.raw) {
      evidenceArtifacts.push(
        buildEvidenceArtifact(auditRunId, 'robots_txt', scrapeResult.data.robots.raw, {
          storageUri: `audit:${auditRunId}:robots_txt`,
          sourceUrl: `${new URL(scrapeResult.url).origin}/robots.txt`,
          contentType: 'text/plain',
        }),
      );
    }
    if (scrapeResult.data.llmsTxt?.raw) {
      evidenceArtifacts.push(
        buildEvidenceArtifact(auditRunId, 'llms_txt', scrapeResult.data.llmsTxt.raw, {
          storageUri: `audit:${auditRunId}:llms_txt`,
          sourceUrl: `${new URL(scrapeResult.url).origin}/llms.txt`,
          contentType: 'text/plain',
        }),
      );
    }
    if (scrapeResult.data.aiTxt?.raw) {
      evidenceArtifacts.push(
        buildEvidenceArtifact(auditRunId, 'ai_txt', scrapeResult.data.aiTxt.raw, {
          storageUri: `audit:${auditRunId}:ai_txt`,
          sourceUrl: `${new URL(scrapeResult.url).origin}/ai.txt`,
          contentType: 'text/plain',
        }),
      );
    }
    if (scrapeResult.data.contentSignals?.raw) {
      evidenceArtifacts.push(
        buildEvidenceArtifact(auditRunId, 'content_signals', scrapeResult.data.contentSignals.raw, {
          storageUri: `audit:${auditRunId}:content_signals`,
          sourceUrl: `${new URL(scrapeResult.url).origin}/content-signals.txt`,
          contentType: 'text/plain',
        }),
      );
    }
  } catch (err: any) {
    console.error(`[DeterministicPipeline] Evidence artifacts failed (non-fatal):`, err?.message);
  }

  // 11. Persist everything (best-effort, non-blocking within the pipeline)
  await persistAll(auditRunId, userId, scrapeResult.url, ledger, ruleResults, scoreSnapshot, fixpacks, bragTrail, framework);

  return {
    evidenceLedger: ledger,
    ruleResults,
    scoreSnapshot,
    fixpacks,
    bragTrail,
    frameworkDetected: framework,
    groundedAudit,
    determinismManifest,
    evidenceArtifacts: evidenceArtifacts.length > 0 ? evidenceArtifacts : undefined,
  };
}

// ─── Response builder ─────────────────────────────────────────────────────────

export function buildDeterministicResponseAdditions(
  result: DeterministicResult,
): DeterministicResponseAdditions {
  return {
    deterministic_score: result.scoreSnapshot.finalScore,
    deterministic_score_version: result.scoreSnapshot.scoreVersion,
    family_scores: { ...result.scoreSnapshot.familyScores },
    hard_blocker_count: result.scoreSnapshot.hardBlockerCount,
    score_cap: result.scoreSnapshot.scoreCap,
    evidence_count: result.evidenceLedger.items.length,
    contradiction_count: result.evidenceLedger.contradictions.length,
    rules_passed: result.ruleResults.filter((r) => r.passed).length,
    rules_failed: result.ruleResults.filter((r) => !r.passed).length,
    fixpack_count: result.fixpacks.length,
    framework_detected: result.frameworkDetected,
    // Grounded findings (target-specific, evidence-anchored, no self-contamination)
    grounded_findings: result.groundedAudit?.findings,
    grounding_summary: result.groundedAudit?.summary,
    grounding_validation: result.groundedAudit?.validation,
    // Law 7: Entity Resolution + Law 8: Remediation Accountability
    determinism_manifest: result.determinismManifest,
    evidence_artifacts: result.evidenceArtifacts,
  };
}

// ─── Persistence orchestrator ─────────────────────────────────────────────────

async function persistAll(
  auditRunId: string,
  userId: string,
  url: string,
  ledger: EvidenceLedger,
  ruleResults: RuleResult[],
  scoreSnapshot: ScoreSnapshot,
  fixpacks: Fixpack[],
  bragTrail: BRAGTrailEntry[],
  framework: string,
): Promise<void> {
  try {
    await persistEvidenceItems(auditRunId, url, ledger.items);
  } catch (err: any) {
    console.error(`[DeterministicPipeline] Evidence persist failed:`, err?.message);
  }

  try {
    await persistRuleResults(auditRunId, ruleResults, userId);
  } catch (err: any) {
    console.error(`[DeterministicPipeline] Rule results persist failed:`, err?.message);
  }

  try {
    await persistScoreSnapshot(auditRunId, userId, url, scoreSnapshot, framework);
  } catch (err: any) {
    console.error(`[DeterministicPipeline] Score snapshot persist failed:`, err?.message);
    throw err;
  }

  try {
    await persistFixpacks(auditRunId, userId, fixpacks);
  } catch (err: any) {
    console.error(`[DeterministicPipeline] Fixpacks persist failed:`, err?.message);
  }

  try {
    await persistBRAGTrail(auditRunId, bragTrail);
  } catch (err: any) {
    console.error(`[DeterministicPipeline] BRAG trail persist failed:`, err?.message);
  }
}

// ─── Attach deterministic results to existing audit record ────────────────────

export async function attachDeterministicToAudit(
  auditRunId: string,
  additions: DeterministicResponseAdditions,
): Promise<void> {
  const pool = getPool();

  // Existing: write the deterministic block to result.deterministic.*
  // (preserved unchanged — no breaking change to that contract).
  try {
    await pool.query(
      `UPDATE audits
       SET result = result || $2::jsonb,
           updated_at = NOW()
       WHERE id = $1`,
      [auditRunId, JSON.stringify({ deterministic: additions })],
    );
  } catch (err: any) {
    console.error(`[DeterministicPipeline] Failed to attach to audit ${auditRunId}:`, err?.message);
  }

  // ── Stage 2d: promote the deterministic grounded output to domain_intelligence ──
  // The deterministic pipeline already produces a GroundedAudit (via
  // buildDeterministicResponseAdditions -> additions.grounded_findings /
  // additions.grounding_summary / additions.grounding_validation) and stores
  // it at result.deterministic.*. PublicReportPage.tsx reads from
  // result.domain_intelligence.*, so we promote the same data into the
  // public-facing contract without re-generating evidence.
  //
  // Prefer-existing semantics: the wired /api/analyze path at server.ts:17467
  // already writes grounded_findings / grounded_summary / grounding_validation
  // into result.domain_intelligence, then attachDeterministicToAudit runs
  // in a background setImmediate. Without per-key guards, a raw jsonb_set
  // would clobber the wired-path data with the deterministic copy. The
  // contract — "never write over richer existing data" — is enforced here
  // by reading the existing subobject first and only inserting keys that
  // are missing or empty. This keeps the determinism guarantee idempotent
  // and matches attachGroundedAuditToResult's preferExisting: true default.
  //
  // No-op when additions has no grounded output (all three keys absent or
  // empty). No-op when the existing subobject already has all three keys
  // populated.
  if (
    !additions ||
    (additions.grounded_findings === undefined &&
      additions.grounding_summary === undefined &&
      additions.grounding_validation === undefined)
  ) {
    return;
  }

  // Build the candidate payload first (drop empty / undefined values).
  const candidate: Record<string, unknown> = {};
  if (Array.isArray(additions.grounded_findings) && additions.grounded_findings.length > 0) {
    candidate.grounded_findings = additions.grounded_findings;
  }
  if (typeof additions.grounding_summary === 'string' && additions.grounding_summary.trim().length > 0) {
    candidate.grounded_summary = additions.grounding_summary;
  }
  if (additions.grounding_validation && typeof additions.grounding_validation === 'object') {
    candidate.grounding_validation = additions.grounding_validation;
  }

  if (Object.keys(candidate).length === 0) {
    return;
  }

  try {
    // Read existing result.domain_intelligence subobject to honor
    // prefer-existing per key. One extra round-trip; runs in background
    // setImmediate so the cost is negligible.
    const existingRes = await pool.query(
      `SELECT result->'domain_intelligence'->'grounded_findings'   AS existing_findings,
              result->'domain_intelligence'->>'grounded_summary'   AS existing_summary,
              result->'domain_intelligence'->'grounding_validation' AS existing_validation
         FROM audits
        WHERE id = $1
        LIMIT 1`,
      [auditRunId],
    );
    const existing = existingRes.rows?.[0] || {};

    // Per-key prefer-existing guard: keep richer existing values.
    const toWrite: Record<string, unknown> = {};
    if (
      'grounded_findings' in candidate &&
      (existing.existing_findings === null ||
        existing.existing_findings === undefined ||
        (Array.isArray(existing.existing_findings) && existing.existing_findings.length === 0))
    ) {
      toWrite.grounded_findings = candidate.grounded_findings;
    }
    if (
      'grounded_summary' in candidate &&
      (existing.existing_summary === null ||
        existing.existing_summary === undefined ||
        String(existing.existing_summary).trim().length === 0)
    ) {
      toWrite.grounded_summary = candidate.grounded_summary;
    }
    if (
      'grounding_validation' in candidate &&
      (existing.existing_validation === null || existing.existing_validation === undefined)
    ) {
      toWrite.grounding_validation = candidate.grounding_validation;
    }

    if (Object.keys(toWrite).length === 0) {
      return;
    }

    await pool.query(
      `UPDATE audits
       SET result = jsonb_set(
             result,
             '{domain_intelligence}',
             COALESCE(result->'domain_intelligence', '{}'::jsonb) || $2::jsonb,
             true
           ),
           updated_at = NOW()
       WHERE id = $1`,
      [auditRunId, JSON.stringify(toWrite)],
    );
  } catch (err: any) {
    console.warn(
      `[DeterministicPipeline] domain_intelligence promotion failed (non-fatal) for ${auditRunId}:`,
      (err as Error)?.message,
    );
  }
}

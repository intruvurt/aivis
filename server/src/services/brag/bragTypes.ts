/**
 * BRAG Framework Types
 *
 * BRAG is an orchestration layer over AiVIS's canonical evidence, citation,
 * and scoring services. It does NOT duplicate them — it sequences them into
 * four named gates and produces an explainable, evidence-linked output.
 *
 * The four gates:
 *   BASED      — "Can AI verify this claim?"  (evidence grounding)
 *   RETRIEVAL  — "Can AI find and understand this?" (crawl/indexability)
 *   AUDITABLE  — "Can this be trusted over time?" (snapshot stability)
 *   GRADING    — "How valuable is fixing this?" (impact ranking)
 */

import type { BragFinding, CiteLedgerEntry } from '@aivis/shared-types';
import type { EvidenceItem } from '../audit/evidenceLedger.js';
import type { RuleResult } from '../audit/ruleEngine.js';

// ─── Gate identifiers ────────────────────────────────────────────────────────

export type BragGateName = 'BASED' | 'RETRIEVAL' | 'AUDITABLE' | 'GRADING';

// ─── Gate inputs ─────────────────────────────────────────────────────────────

/** Inputs shared by all gates — the raw material BRAG evaluates. */
export interface BragGateInput {
    auditId: string;
    url: string;
    entityName: string;
    /** Evidence items extracted from the crawl (EvidenceLedger). */
    evidenceItems: EvidenceItem[];
    /** Rule engine results (deterministic 30-rule evaluation). */
    ruleResults: RuleResult[];
    /** AI-generated recommendations to validate. */
    aiRecommendations: Array<{
        title: string;
        description?: string;
        priority?: string;
        evidence_ids?: string[];
        category?: string;
        implementation?: string;
    }>;
    /** Crawl summary for retrieval/extraction scoring. */
    scrapeSummary?: {
        word_count?: number;
        title?: string;
        meta_description?: string;
        json_ld_blocks?: unknown[];
        robots?: {
            aiCrawlersAllowed?: boolean;
            blockedPaths?: string[];
        };
        canonical?: string;
        headings?: { h1: string[]; h2: string[] };
        structuredDataScore?: number;
        extractionScore?: number;
    };
    /** Prior snapshot for the AUDITABLE gate (null on first run). */
    priorSnapshot?: BragSnapshot | null;
}

// ─── Gate outputs ────────────────────────────────────────────────────────────

/** A single piece of evidence backing a gate decision. */
export interface BragGateEvidence {
    source: string;
    claim: string;
    matchScore: number;
    detail?: string;
}

/** BASED gate output — is the claim grounded in real evidence? */
export interface BasedGateResult {
    gate: 'BASED';
    passed: boolean;
    confidence: number;
    evidence: BragGateEvidence[];
    /** Findings that passed the BASED gate. */
    findings: BragFinding[];
    /** Count of claims rejected for lacking evidence. */
    rejectedCount: number;
}

/** RETRIEVAL gate output — can AI systems discover this content? */
export interface RetrievalGateResult {
    gate: 'RETRIEVAL';
    crawlable: boolean;
    structuredDataScore: number;
    extractionScore: number;
    blockers: string[];
    passed: boolean;
    confidence: number;
    evidence: BragGateEvidence[];
}

/** AUDITABLE gate output — does the claim survive over time? */
export interface AuditableGateResult {
    gate: 'AUDITABLE';
    passed: boolean;
    confidence: number;
    /** True when a prior snapshot exists and was compared. */
    hasBaseline: boolean;
    /** Content drift between prior and current snapshot (0-1). */
    contentDrift: number;
    /** Evidence drift between prior and current snapshot (0-1). */
    evidenceDrift: number;
    /** Score delta between prior and current run. */
    scoreDelta: number;
    evidence: BragGateEvidence[];
}

/** GRADING gate output — how valuable is fixing this? */
export interface GradingGateResult {
    gate: 'GRADING';
    passed: boolean;
    confidence: number;
    /** Ranked findings by impact. */
    rankedFindings: Array<BragFinding & { impactScore: number; priority: 'HIGH' | 'MEDIUM' | 'LOW' }>;
    evidence: BragGateEvidence[];
}

// ─── Snapshot (AUDITABLE gate persistence) ───────────────────────────────────

/** A persisted snapshot used to compare findings across time. */
export interface BragSnapshot {
    id: string;
    entityId: string;
    scanId: string;
    contentHash: string;
    evidenceHash: string;
    score: number;
    createdAt: string;
    /** JSON-serialized findings for drift comparison. */
    findingsJson: string;
}

// ─── Orchestrator output ─────────────────────────────────────────────────────

/** The complete BRAG framework output for one audit. */
export interface BragResult {
    framework: 'BRAG';
    version: string;
    auditId: string;
    url: string;
    score: number;
    gates: {
        based: BasedGateResult;
        retrieval: RetrievalGateResult;
        auditable: AuditableGateResult;
        grading: GradingGateResult;
    };
    /** All validated findings across gates, deduplicated. */
    findings: BragFinding[];
    /** Cite ledger hash chain for tamper detection. */
    citeLedger: CiteLedgerEntry[];
    /** Root hash of the ledger chain. */
    rootHash: string;
    /** Human-readable recommendations. */
    recommendations: Array<{
        issue: string;
        evidence: string;
        fix: string;
        expectedImpact: string;
    }>;
    /** When the framework ran. */
    validatedAt: string;
}
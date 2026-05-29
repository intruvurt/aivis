import { createHash } from 'crypto';
import { z } from 'zod';

export const evidenceSignalCategories = [
  'schema',
  'meta',
  'content',
  'crawlability',
  'entity',
  'authority',
  'security',
  'readability',
] as const;

export const evidenceSourceTypes = [
  'html',
  'dom',
  'http',
  'api',
  'lighthouse',
  'structured_data',
  'crawler',
] as const;

export const evidenceExtractionMethods = ['direct', 'parser', 'derived'] as const;

export type EvidenceSignalCategory = (typeof evidenceSignalCategories)[number];
export type EvidenceSourceType = (typeof evidenceSourceTypes)[number];
export type EvidenceExtractionMethod = (typeof evidenceExtractionMethods)[number];

export interface EvidenceSignal {
  id: string;
  category: EvidenceSignalCategory;
  sourceType: EvidenceSourceType;
  confidence: number;
  verified: boolean;
  extractionMethod: EvidenceExtractionMethod;
  value: unknown;
  timestamp: string;
  checksum: string;
}

export interface EvidenceManifestV2 {
  schemaVersion: 'evidence_manifest_v2';
  crawlSessionId: string;
  auditRunId: string;
  tenantId: string;
  workspaceId: string;
  signals: EvidenceSignal[];
  manifestChecksum: string;
  generatedAt: string;
}

export type SemanticNodeType =
  | 'brand'
  | 'organization'
  | 'person'
  | 'topic'
  | 'claim'
  | 'citation'
  | 'schema_entity';

export interface SemanticNode {
  id: string;
  type: SemanticNodeType;
  canonicalName: string;
  aliases: string[];
  groundedBy: string[];
  confidence: number;
}

export interface SemanticEdge {
  id: string;
  sourceNodeId: string;
  targetNodeId: string;
  relationship: 'asserts' | 'cites' | 'aliases' | 'contradicts' | 'supports' | 'derived_from';
  groundedBy: string[];
  confidence: number;
}

export interface SemanticTelemetryGraph {
  schemaVersion: 'semantic_telemetry_graph_v2';
  auditRunId: string;
  nodes: SemanticNode[];
  edges: SemanticEdge[];
  contradictions: Contradiction[];
  graphChecksum: string;
  generatedAt: string;
}

export interface CoverageMap {
  requiredCategories: EvidenceSignalCategory[];
  observedCategories: EvidenceSignalCategory[];
  coverageRatio: number;
}

export interface Contradiction {
  id: string;
  signalIds: string[];
  category: EvidenceSignalCategory;
  explanation: string;
  severity: 'low' | 'medium' | 'high';
}

export interface DimensionScore {
  category: EvidenceSignalCategory;
  score: number;
  confidence: number;
  evidenceSignalIds: string[];
  blockers: string[];
}

export interface ScoreLedgerEntry {
  id: string;
  category: EvidenceSignalCategory;
  score: number;
  confidence: number;
  evidenceSignalIds: string[];
  checksum: string;
}

export interface SignalEvaluation {
  signal_id: string;
  category: EvidenceSignalCategory;
  classification: 'supports' | 'weakens' | 'contradicts' | 'irrelevant';
  severity: 'critical' | 'high' | 'medium' | 'low' | 'info';
  evidence_reference: string;
  explanation: string;
}

export interface AuditSnapshotV2 {
  checksum: string;
  evidenceHash: string;
  promptVersion: string;
  schemaVersion: string;
  modelVersion: string;
  scoreEngineVersion: string;
  timestamp: string;
}

export const evidenceSignalSchema = z.object({
  id: z.string().min(1),
  category: z.enum(evidenceSignalCategories),
  sourceType: z.enum(evidenceSourceTypes),
  confidence: z.number().min(0).max(1),
  verified: z.boolean(),
  extractionMethod: z.enum(evidenceExtractionMethods),
  value: z.unknown(),
  timestamp: z.string().datetime(),
  checksum: z.string().min(16),
}).strict();

export const signalEvaluationSchema = z.object({
  signal_id: z.string().min(1),
  category: z.enum(evidenceSignalCategories),
  classification: z.enum(['supports', 'weakens', 'contradicts', 'irrelevant']),
  severity: z.enum(['critical', 'high', 'medium', 'low', 'info']),
  evidence_reference: z.string().min(1),
  explanation: z.string().min(1).max(800),
}).strict();

export const auditV2AdjudicationSchema = z.object({
  schema_version: z.literal('aivis_audit_v2'),
  signal_evaluations: z.array(signalEvaluationSchema),
  citation_impact_summary: z.string().min(1).max(1200),
  remediation_context: z.array(z.object({
    issue_type: z.string().min(1),
    evidence_signal_ids: z.array(z.string().min(1)),
    contextual_summary: z.string().min(1).max(800),
  }).strict()),
}).strict();

export function buildOpenRouterAuditV2ResponseSchema(): Record<string, unknown> {
  return {
    name: 'aivis_audit_v2',
    strict: true,
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['schema_version', 'signal_evaluations', 'citation_impact_summary', 'remediation_context'],
      properties: {
        schema_version: { type: 'string', const: 'aivis_audit_v2' },
        signal_evaluations: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['signal_id', 'category', 'classification', 'severity', 'evidence_reference', 'explanation'],
            properties: {
              signal_id: { type: 'string', minLength: 1 },
              category: { type: 'string', enum: [...evidenceSignalCategories] },
              classification: { type: 'string', enum: ['supports', 'weakens', 'contradicts', 'irrelevant'] },
              severity: { type: 'string', enum: ['critical', 'high', 'medium', 'low', 'info'] },
              evidence_reference: { type: 'string', minLength: 1 },
              explanation: { type: 'string', minLength: 1, maxLength: 800 },
            },
          },
        },
        citation_impact_summary: { type: 'string', minLength: 1, maxLength: 1200 },
        remediation_context: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['issue_type', 'evidence_signal_ids', 'contextual_summary'],
            properties: {
              issue_type: { type: 'string', minLength: 1 },
              evidence_signal_ids: { type: 'array', items: { type: 'string', minLength: 1 } },
              contextual_summary: { type: 'string', minLength: 1, maxLength: 800 },
            },
          },
        },
      },
    },
  };
}

export function stableChecksum(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(sortForChecksum(value))).digest('hex');
}

function sortForChecksum(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortForChecksum);
  if (!value || typeof value !== 'object') return value;
  return Object.keys(value as Record<string, unknown>)
    .sort()
    .reduce<Record<string, unknown>>((acc, key) => {
      acc[key] = sortForChecksum((value as Record<string, unknown>)[key]);
      return acc;
    }, {});
}

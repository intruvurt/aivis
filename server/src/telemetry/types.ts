/**
 * telemetry/types.ts — Perplexity probe result schemas (BRAG-aligned)
 */

import { z } from 'zod';

export const BRAGChainSchema = z.object({
  based: z.object({
    source: z.record(z.string(), z.any()),
    fingerprint: z.string(),
  }),
  retrieval: z.object({
    query: z.record(z.string(), z.any()),
    model_response_raw: z.string(),
    parsed: z.record(z.string(), z.any()),
    telemetry_id: z.string(),
  }),
  auditable: z.object({
    timestamp: z.string(),
    provider: z.string(),
    prompt_version: z.string(),
    hash: z.string(),
  }),
  grading: z.object({
    presence_score: z.number().min(0).max(1),
    confidence: z.number().min(0).max(1),
    explanation: z.string(),
  }),
  remediation: z.array(z.string()).optional(),
});

export const ProbeResponseSchema = z.object({
  raw_content: z.string(),
  parsed: z.record(z.string(), z.any()),
  usage: z.record(z.string(), z.any()).optional(),
  finish_reason: z.string(),
  telemetry_id: z.string(),
});

export const ProbeResultSchema = z.object({
  telemetry_id: z.string(),
  model: z.string(),
  provider: z.literal('perplexity').or(z.literal('openrouter')),
  prompt_version: z.string(),
  input_hash: z.number(),
  response: ProbeResponseSchema,
  timestamp: z.date(),
  brag: BRAGChainSchema,
  probe_type: z.enum(['presence', 'persistence', 'combined']),
});

export type ProbeResult = z.infer<typeof ProbeResultSchema>;
export type ProbeResponse = z.infer<typeof ProbeResponseSchema>;
export type BRAGChain = z.infer<typeof BRAGChainSchema>;

export interface ProbePresenceInput {
  url: string;
  target_entities: string[];
  content_snippet?: string;
  timestamp?: string;
}

export interface ProbePersistenceInput {
  url: string;
  current: Record<string, unknown>;
  historical_brag?: Record<string, unknown>;
  timestamp?: string;
}

export interface ProbeQueueJob {
  id: string;
  type: 'presence' | 'persistence';
  input: ProbePresenceInput | ProbePersistenceInput;
  scanId?: string;
  auditId?: string;
  retries: number;
  maxRetries: number;
}

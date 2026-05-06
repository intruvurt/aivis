import { z } from 'zod';

export const rankedMentionSchema = z.object({
  name: z.string().min(1),
  position: z.number().int().positive(),
  context: z.string().min(1),
  evidence_strength: z.enum(['direct', 'partial', 'weak']),
});

export const extractionCitationSchema = z.object({
  brand: z.string().min(1),
  position: z.number().int().positive(),
  confidence: z.number().min(0).max(1),
  context: z.string().min(1),
  source_strength: z.enum(['high', 'medium', 'low']),
});

export const validCitationSchema = z.object({
  name: z.string().min(1),
  confidence: z.number().min(0).max(1),
  reason: z.string().min(1),
});

export const rejectedCitationSchema = z.object({
  name: z.string().min(1),
  reason: z.string().min(1),
});

export const extractionContractSchema = z.object({
  query_id: z.string().min(1),
  engine: z.string().min(1),
  timestamp: z.number().int().nonnegative(),
  entities: z.array(z.object({
    name: z.string().min(1),
    raw_text: z.string().min(1),
    raw_context: z.string().min(1),
  })),
  citations: z.array(extractionCitationSchema),
  ranked_mentions: z.array(rankedMentionSchema),
  missing_data_flags: z.array(z.string().min(1)),
  confidence: z.number().min(0).max(1),
  valid_citations: z.array(validCitationSchema),
  rejected: z.array(rejectedCitationSchema),
  visibility_score: z.number().min(0).max(1),
  coverage_density: z.number().min(0).max(1),
});

export type ExtractionContractPayload = z.infer<typeof extractionContractSchema>;

import { z } from 'zod';

export const platformSchema = z.enum([
    'chatgpt',
    'perplexity',
    'claude',
    'gemini',
    'google_ai_overviews',
]);

export const bragDimensionSchema = z.enum([
    'discoverability',
    'comprehension',
    'authority',
    'answerability',
    'entity',
    'freshness',
    'defensibility',
]);

export const benchmarkInitSchema = z.object({
    targetUrl: z.string().url(),
    competitors: z.array(z.string().url()).max(10).optional(),
    includeAutoDiscovery: z.boolean().default(true).optional(),
});

export const benchmarkScanParamsSchema = z.object({
    scanId: z.string().uuid(),
});

export type PlatformKey = z.infer<typeof platformSchema>;
export type BragDimensionKey = z.infer<typeof bragDimensionSchema>;
export type BenchmarkInitInput = z.infer<typeof benchmarkInitSchema>;

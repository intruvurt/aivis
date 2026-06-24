/**
 * Minimal slug arrays used by App.tsx to generate route paths.
 * Keep this file tiny — it lives in the main bundle.
 * The full rich data (signals, faq, directAnswer, etc.) stays in
 * sitemapExpansions.ts and is only loaded by the pages that need it.
 */

export const AUDIT_DIMENSION_SLUGS = [
  'entity-resolution',
  'indexation',
  'semantic-consistency',
  'citation-likelihood',
  'structured-data',
  'distributed-signals',
  'ai-parsability',
  'trust-vectors',
] as const;

export const AUDIT_USE_CASE_SLUGS = [
  'agencies',
  'saas-companies',
  'ecommerce',
  'content-creators',
  'brands',
] as const;

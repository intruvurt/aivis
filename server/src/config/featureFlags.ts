/**
 * Feature Flags
 * Control experimental and beta features without code changes
 */

import { meetsMinimumTier, uiTierFromCanonical } from '@aivis/shared-types/server';
import type { CanonicalTier, LegacyTier } from '@aivis/shared-types';

interface FeatureFlag {
  enabled: boolean;
  beta: boolean;
  experimental: boolean;
  description: string;
  launchDate: string | null;
  targetGADate: string | null;
  requiredTierOrBetter?: string;
}

export const FEATURE_FLAGS: Record<string, FeatureFlag> = {
  // Ecommerce dimension - BETA
  // Enable product schema validation for ecommerce audits
  // Status: Experimental, testing with select users
  // Target GA: Q3 2026
  ECOMMERCE_SCHEMA_VALIDATION: {
    enabled: false, // Set to true to enable in production
    beta: true,
    experimental: true,
    description: 'Product Schema & Ecommerce Structure validation dimension',
    launchDate: '2026-06-08',
    targetGADate: '2026-09-30',
    requiredTierOrBetter: 'starter', // Only available to paid tiers during beta
  },

  // Law 7 (Observability) - IN PROGRESS
  // Trace/span ID injection and audit observability
  LAW7_OBSERVABILITY: {
    enabled: true,
    beta: false,
    experimental: false,
    description: 'AsyncLocalStorage-based trace context propagation',
    launchDate: '2026-05-15',
    targetGADate: null, // Already GA
  },

  // Law 1/2 (Forensic Provenance) - IN PROGRESS
  // SYNTHETIC_LABELS and forensic provenance enforcement
  LAW1_LAW2_FORENSIC_PROVENANCE: {
    enabled: true,
    beta: false,
    experimental: false,
    description: 'AuditProvenance stamping and forensic lineage',
    launchDate: '2026-05-01',
    targetGADate: null, // Already GA
  },

  // GraphRAG Integration - COMING SOON
  GRAPHRAG_ENTITY_RESOLUTION: {
    enabled: false,
    beta: false,
    experimental: true,
    description: 'Entity resolution via GraphRAG for cross-platform consistency',
    launchDate: null,
    targetGADate: '2026-07-15',
    requiredTierOrBetter: 'alignment',
  },

  // Multi-model consensus (Triple-Check) - STABLE
  TRIPLE_CHECK_CONSENSUS: {
    enabled: true,
    beta: false,
    experimental: false,
    description: 'ChatGPT + Claude + Perplexity consensus scoring',
    launchDate: '2026-04-01',
    targetGADate: null,
    requiredTierOrBetter: 'signal',
  },
};

/**
 * Check if a feature is enabled
 */
export function isFeatureEnabled(flagKey: string): boolean {
  const flag = FEATURE_FLAGS[flagKey];
  return flag?.enabled ?? false;
}

/**
 * Check if user tier has access to feature (during beta)
 */
export function hasFeatureAccess(flagKey: string, userTier: string): boolean {
  if (!isFeatureEnabled(flagKey)) return false;

  const flag = FEATURE_FLAGS[flagKey];
  if (!flag?.requiredTierOrBetter) return true; // No tier restriction

  const normalizedUserTier = uiTierFromCanonical((String(userTier || 'observer').toLowerCase() as CanonicalTier | LegacyTier));
  const requiredTier = uiTierFromCanonical((String(flag.requiredTierOrBetter || 'observer').toLowerCase() as CanonicalTier | LegacyTier));

  return meetsMinimumTier(normalizedUserTier, requiredTier);
}

/**
 * Get feature metadata
 */
export function getFeatureMetadata(flagKey: string): FeatureFlag | undefined {
  return FEATURE_FLAGS[flagKey];
}

/**
 * List all beta features
 */
export function getBetaFeatures() {
  return Object.entries(FEATURE_FLAGS)
    .filter(([_, flag]) => flag.beta)
    .map(([key, flag]) => ({
      key,
      ...flag,
    }));
}

/**
 * List all experimental features
 */
export function getExperimentalFeatures() {
  return Object.entries(FEATURE_FLAGS)
    .filter(([_, flag]) => flag.experimental)
    .map(([key, flag]) => ({
      key,
      ...flag,
    }));
}

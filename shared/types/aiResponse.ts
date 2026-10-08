/**
 * AI Response types for LLM interactions
 */

export interface AIResponse {
  content: string;
  model: string;
  provider: string;
  usage?: AIUsage;
  finish_reason?: string;
  latency_ms?: number;
}

export interface AIUsage {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
}

export interface AIMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AICompletionRequest {
  messages: AIMessage[];
  model?: string;
  temperature?: number;
  max_tokens?: number;
}

export interface ParsedAIAnalysis {
  visibility_score: number;
  summary: string;
  key_takeaways: string[];
  recommendations: Array<{
    priority: string;
    category: string;
    title: string;
    description: string;
  }>;
}

/**
 * Model tier classification
 */
export type ModelTier = 'free' | 'paid';

/**
 * Model capability classification for model policy system
 */
export type ModelTaskType = 'extraction' | 'analysis' | 'citation_validation' | 'embedding';

/**
 * Alias for backward compatibility
 */
export type ModelCapability = ModelTaskType;

/**
 * Fallback reason classification
 */
export type FallbackReason =
  | 'paid_credits_exhausted'
  | 'quota_exhausted'
  | 'provider_unavailable'
  | 'policy_blocked'
  | 'rate_limited'
  | 'model_unavailable'
  | 'timeout'
  | 'unknown';

/**
 * Individual model attempt in the sequence
 */
export interface ModelAttempt {
  modelId: string;
  provider: string;
  tier: ModelTier;
  success: boolean;
  error?: string;
  errorCode?: string;
  httpStatus?: number;
  latencyMs?: number;
  timestamp: string;
}

/**
 * Model provenance record for audit trail
 */
export interface ModelProvenance {
  /** The model originally requested for this stage */
  requestedModel: string;
  /** The model that actually produced the result */
  actualModel: string;
  /** Provider used */
  provider: string;
  /** Whether the actual model is free or paid tier */
  tier: ModelTier;
  /** Whether a fallback occurred */
  fallbackUsed: boolean;
  /** Reason for fallback if applicable */
  fallbackReason?: FallbackReason;
  /** Sequence of models attempted */
  attemptSequence: ModelAttempt[];
  /** Timestamp of model selection */
  timestamp: string;
  /** Stage this provenance applies to */
  stage: ModelCapability;
}

/**
 * Complete model provenance for an audit
 */
export interface AuditModelProvenance {
  observer?: ModelProvenance;
  alignment?: ModelProvenance;
  signal?: ModelProvenance;
  citationValidation?: ModelProvenance;
  extraction?: ModelProvenance;
  analysis?: ModelProvenance;
  embedding?: ModelProvenance;
}
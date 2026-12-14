/**
 * Model Policy & Free Model Registry
 *
 * Centralized model policy for credit-aware fallback with provenance tracking.
 * This replaces scattered model lists and provides a single source of truth for
 * paid/free model routing per tier.
 */

/** Provider identifier (e.g. 'openrouter', 'anthropic'). Kept local: the shared root barrel does not resolve these types under NodeNext. */
type AiProviderName = string;

/**
 * Model tier classification
 */
export type ModelTier = 'free' | 'paid';

/**
 * Model capability classification
 */
export type ModelCapability = 'extraction' | 'analysis' | 'citation_validation' | 'embedding';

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
 * Model entry in the registry
 */
export interface ModelRegistryEntry {
    /** OpenRouter model identifier (e.g., 'openai/gpt-5-mini') */
    modelId: string;
    /** Human-readable display name */
    displayName: string;
    /** Provider name */
    provider: AiProviderName;
    /** Model tier */
    tier: ModelTier;
    /** Capabilities this model supports */
    capabilities: ModelCapability[];
    /** Priority within tier (lower = higher priority) */
    priority: number;
    /** Whether this model is currently healthy/available */
    healthy?: boolean;
    /** Last health check timestamp */
    lastHealthCheck?: string;
    /** Known rate limits (requests per minute) */
    rateLimitRpm?: number;
    /** Context window size */
    contextWindow?: number;
    /** Cost weight relative to baseline (1.0 = baseline) */
    costWeight?: number;
}

/**
 * Model policy per tier
 */
export interface TierModelPolicy {
    /** Tier name */
    tier: 'observer' | 'starter' | 'alignment' | 'signal' | 'agency' | 'scorefix';
    /** Paid models for this tier (in priority order) */
    paid: ModelRegistryEntry[];
    /** Free models for this tier (in priority order) */
    free: ModelRegistryEntry[];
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
    provider: AiProviderName;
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
 * Individual model attempt in the sequence
 */
export interface ModelAttempt {
    modelId: string;
    provider: AiProviderName;
    tier: ModelTier;
    success: boolean;
    error?: string;
    errorCode?: string;
    httpStatus?: number;
    latencyMs?: number;
    timestamp: string;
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

/**
 * Free model registry - centrally defined and ordered
 * These are OpenRouter :free models that can be used as fallbacks
 * when paid credits are exhausted.
 *
 * NOTE: This registry should be updated periodically as OpenRouter's
 * free catalog changes. The health/availability fields are updated
 * at runtime by the health monitoring system.
 */
export const FREE_MODEL_REGISTRY: ModelRegistryEntry[] = [
    // High-quality free models (as of 2026)
    {
        modelId: 'qwen/qwen-2.5-72b-instruct:free',
        displayName: 'Qwen 2.5 72B Instruct (Free)',
        provider: 'openrouter',
        tier: 'free',
        capabilities: ['extraction', 'analysis', 'citation_validation'],
        priority: 1,
        contextWindow: 32768,
        costWeight: 0,
    },
    {
        modelId: 'meta-llama/llama-3.1-70b-instruct:free',
        displayName: 'Llama 3.1 70B Instruct (Free)',
        provider: 'openrouter',
        tier: 'free',
        capabilities: ['extraction', 'analysis', 'citation_validation'],
        priority: 2,
        contextWindow: 131072,
        costWeight: 0,
    },
    {
        modelId: 'mistralai/mistral-nemo:free',
        displayName: 'Mistral Nemo (Free)',
        provider: 'openrouter',
        tier: 'free',
        capabilities: ['extraction', 'analysis'],
        priority: 3,
        contextWindow: 128000,
        costWeight: 0,
    },
    {
        modelId: 'google/gemma-2-27b-it:free',
        displayName: 'Gemma 2 27B IT (Free)',
        provider: 'openrouter',
        tier: 'free',
        capabilities: ['extraction', 'analysis'],
        priority: 4,
        contextWindow: 8192,
        costWeight: 0,
    },
    {
        modelId: 'microsoft/phi-3.5-mini-instruct:free',
        displayName: 'Phi 3.5 Mini Instruct (Free)',
        provider: 'openrouter',
        tier: 'free',
        capabilities: ['extraction'],
        priority: 5,
        contextWindow: 128000,
        costWeight: 0,
    },
    {
        modelId: 'nousresearch/hermes-3-llama-3.1-70b:free',
        displayName: 'Hermes 3 Llama 3.1 70B (Free)',
        provider: 'openrouter',
        tier: 'free',
        capabilities: ['extraction', 'analysis', 'citation_validation'],
        priority: 6,
        contextWindow: 131072,
        costWeight: 0,
    },
    {
        modelId: 'gryphe/mythomax-l2-13b:free',
        displayName: 'MythoMax L2 13B (Free)',
        provider: 'openrouter',
        tier: 'free',
        capabilities: ['extraction'],
        priority: 7,
        contextWindow: 4096,
        costWeight: 0,
    },
];

/**
 * Paid model registry - primary models per tier
 */
export const PAID_MODEL_REGISTRY: Record<string, ModelRegistryEntry[]> = {
    observer: [
        {
            modelId: 'openai/gpt-5-nano',
            displayName: 'GPT-5 Nano',
            provider: 'openrouter',
            tier: 'paid',
            capabilities: ['extraction'],
            priority: 1,
            contextWindow: 128000,
            costWeight: 0.1,
        },
    ],
    starter: [
        {
            modelId: 'openai/gpt-5-mini',
            displayName: 'GPT-5 Mini',
            provider: 'openrouter',
            tier: 'paid',
            capabilities: ['extraction', 'analysis'],
            priority: 1,
            contextWindow: 128000,
            costWeight: 0.5,
        },
        {
            modelId: 'anthropic/claude-3.5-haiku',
            displayName: 'Claude 3.5 Haiku',
            provider: 'openrouter',
            tier: 'paid',
            capabilities: ['extraction', 'analysis', 'citation_validation'],
            priority: 2,
            contextWindow: 200000,
            costWeight: 0.4,
        },
    ],
    alignment: [
        {
            modelId: 'openai/gpt-5-mini',
            displayName: 'GPT-5 Mini',
            provider: 'openrouter',
            tier: 'paid',
            capabilities: ['extraction', 'analysis', 'citation_validation'],
            priority: 1,
            contextWindow: 128000,
            costWeight: 0.5,
        },
        {
            modelId: 'anthropic/claude-sonnet-4.5',
            displayName: 'Claude Sonnet 4.5',
            provider: 'openrouter',
            tier: 'paid',
            capabilities: ['extraction', 'analysis', 'citation_validation'],
            priority: 2,
            contextWindow: 200000,
            costWeight: 1.0,
        },
    ],
    signal: [
        {
            modelId: 'anthropic/claude-sonnet-4.5',
            displayName: 'Claude Sonnet 4.5',
            provider: 'openrouter',
            tier: 'paid',
            capabilities: ['extraction', 'analysis', 'citation_validation'],
            priority: 1,
            contextWindow: 200000,
            costWeight: 1.0,
        },
        {
            modelId: 'x-ai/grok-4',
            displayName: 'Grok 4',
            provider: 'openrouter',
            tier: 'paid',
            capabilities: ['extraction', 'analysis', 'citation_validation'],
            priority: 2,
            contextWindow: 131072,
            costWeight: 0.75,
        },
        {
            modelId: 'z-ai/glm-4.5',
            displayName: 'GLM 4.5',
            provider: 'openrouter',
            tier: 'paid',
            capabilities: ['extraction', 'analysis', 'citation_validation'],
            priority: 3,
            contextWindow: 128000,
            costWeight: 0.8,
        },
    ],
    agency: [
        {
            modelId: 'anthropic/claude-sonnet-4.5',
            displayName: 'Claude Sonnet 4.5',
            provider: 'openrouter',
            tier: 'paid',
            capabilities: ['extraction', 'analysis', 'citation_validation'],
            priority: 1,
            contextWindow: 200000,
            costWeight: 1.0,
        },
        {
            modelId: 'openai/gpt-5',
            displayName: 'GPT-5',
            provider: 'openrouter',
            tier: 'paid',
            capabilities: ['extraction', 'analysis', 'citation_validation'],
            priority: 2,
            contextWindow: 128000,
            costWeight: 2.0,
        },
    ],
    scorefix: [
        {
            modelId: 'anthropic/claude-sonnet-4.5',
            displayName: 'Claude Sonnet 4.5',
            provider: 'openrouter',
            tier: 'paid',
            capabilities: ['extraction', 'analysis', 'citation_validation'],
            priority: 1,
            contextWindow: 200000,
            costWeight: 1.0,
        },
    ],
};

/**
 * Tier model policy - combines paid and free models per tier
 */
export const TIER_MODEL_POLICY: TierModelPolicy[] = [
    {
        tier: 'observer',
        paid: PAID_MODEL_REGISTRY.observer,
        free: FREE_MODEL_REGISTRY.filter(m => m.capabilities.includes('extraction')),
    },
    {
        tier: 'starter',
        paid: PAID_MODEL_REGISTRY.starter,
        free: FREE_MODEL_REGISTRY.filter(m => m.capabilities.includes('extraction') || m.capabilities.includes('analysis')),
    },
    {
        tier: 'alignment',
        paid: PAID_MODEL_REGISTRY.alignment,
        free: FREE_MODEL_REGISTRY.filter(m => m.capabilities.includes('extraction') || m.capabilities.includes('analysis') || m.capabilities.includes('citation_validation')),
    },
    {
        tier: 'signal',
        paid: PAID_MODEL_REGISTRY.signal,
        free: FREE_MODEL_REGISTRY.filter(m => m.capabilities.includes('extraction') || m.capabilities.includes('analysis') || m.capabilities.includes('citation_validation')),
    },
    {
        tier: 'agency',
        paid: PAID_MODEL_REGISTRY.agency,
        free: FREE_MODEL_REGISTRY.filter(m => m.capabilities.includes('extraction') || m.capabilities.includes('analysis') || m.capabilities.includes('citation_validation')),
    },
    {
        tier: 'scorefix',
        paid: PAID_MODEL_REGISTRY.scorefix,
        free: FREE_MODEL_REGISTRY.filter(m => m.capabilities.includes('extraction') || m.capabilities.includes('analysis') || m.capabilities.includes('citation_validation')),
    },
];

/**
 * Get model policy for a specific tier
 */
export function getTierModelPolicy(tier: TierModelPolicy['tier']): TierModelPolicy {
    const policy = TIER_MODEL_POLICY.find(p => p.tier === tier);
    if (!policy) {
        throw new Error(`No model policy found for tier: ${tier}`);
    }
    return policy;
}

/**
 * Get all models (paid + free) for a tier in priority order
 */
export function getModelsForTier(tier: TierModelPolicy['tier']): ModelRegistryEntry[] {
    const policy = getTierModelPolicy(tier);
    return [...policy.paid, ...policy.free].sort((a, b) => a.priority - b.priority);
}

/**
 * Get free models for a tier in priority order
 */
export function getFreeModelsForTier(tier: TierModelPolicy['tier']): ModelRegistryEntry[] {
    const policy = getTierModelPolicy(tier);
    return [...policy.free].sort((a, b) => a.priority - b.priority);
}

/**
 * Get paid models for a tier in priority order
 */
export function getPaidModelsForTier(tier: TierModelPolicy['tier']): ModelRegistryEntry[] {
    const policy = getTierModelPolicy(tier);
    return [...policy.paid].sort((a, b) => a.priority - b.priority);
}

/**
 * Check if an error indicates credit/quota exhaustion
 */
export function isCreditExhaustionError(error: unknown): boolean {
    const message = String((error as any)?.message || error || '').toLowerCase();
    const status = (error as any)?.response?.status || (error as any)?.status;

    // HTTP 402 - Payment Required
    if (status === 402) return true;

    // OpenRouter-specific credit/quota errors
    const creditPatterns = [
        'insufficient credits',
        'credit balance',
        'quota exceeded',
        'quota exhausted',
        'billing limit',
        'payment required',
        'no credits',
        'out of credits',
        'credit limit',
        'insufficient balance',
        'account balance',
        'free tier limit',
        'rate limit exceeded',
        'too many requests',
    ];

    return creditPatterns.some(pattern => message.includes(pattern));
}

/**
 * Check if an error indicates provider/model unavailability (not credit-related)
 */
export function isProviderUnavailableError(error: unknown): boolean {
    const message = String((error as any)?.message || error || '').toLowerCase();
    const status = (error as any)?.response?.status || (error as any)?.status;

    // HTTP 503, 502, 504 - Service unavailable
    if ([502, 503, 504].includes(status)) return true;

    // Model/provider unavailable patterns
    const unavailablePatterns = [
        'model not found',
        'model unavailable',
        'no endpoints available',
        'no allowed providers',
        'provider unavailable',
        'service unavailable',
        'upstream error',
        'no matching endpoint',
        'guardrail restrictions',
        'data policy',
        'privacy settings',
    ];

    return unavailablePatterns.some(pattern => message.includes(pattern));
}

/**
 * Check if an error indicates rate limiting
 */
export function isRateLimitError(error: unknown): boolean {
    const message = String((error as any)?.message || error || '').toLowerCase();
    const status = (error as any)?.response?.status || (error as any)?.status;

    if (status === 429) return true;

    const rateLimitPatterns = [
        'rate limit',
        'too many requests',
        'requests per minute',
        'rpm exceeded',
    ];

    return rateLimitPatterns.some(pattern => message.includes(pattern));
}

/**
 * Classify fallback reason from error
 */
export function classifyFallbackReason(error: unknown): FallbackReason {
    if (isCreditExhaustionError(error)) return 'paid_credits_exhausted';
    if (isRateLimitError(error)) return 'rate_limited';
    if (isProviderUnavailableError(error)) return 'provider_unavailable';

    const message = String((error as any)?.message || error || '').toLowerCase();
    if (message.includes('policy') || message.includes('guardrail') || message.includes('privacy')) {
        return 'policy_blocked';
    }
    if (message.includes('timeout') || message.includes('timed out')) {
        return 'timeout';
    }
    if (message.includes('model') && (message.includes('not found') || message.includes('unavailable'))) {
        return 'model_unavailable';
    }

    return 'unknown';
}

/**
 * Select best available free model for a tier and capability
 */
export function selectBestFreeModel(
    tier: TierModelPolicy['tier'],
    capability: ModelCapability,
    excludeModels: string[] = []
): ModelRegistryEntry | null {
    const freeModels = getFreeModelsForTier(tier)
        .filter(m => m.capabilities.includes(capability))
        .filter(m => !excludeModels.includes(m.modelId))
        .filter(m => m.healthy !== false); // Only healthy models (unknown = assumed healthy)

    if (freeModels.length === 0) return null;
    return freeModels[0]; // Already sorted by priority
}

/**
 * Build model attempt sequence for provenance tracking
 */
export function buildAttemptSequence(
    requestedModel: string,
    requestedProvider: AiProviderName,
    requestedTier: ModelTier,
    attempts: Array<{
        modelId: string;
        provider: AiProviderName;
        tier: ModelTier;
        success: boolean;
        error?: Error;
        httpStatus?: number;
        latencyMs?: number;
    }>
): ModelAttempt[] {
    return attempts.map((attempt, index) => ({
        modelId: attempt.modelId,
        provider: attempt.provider,
        tier: attempt.tier,
        success: attempt.success,
        error: attempt.error?.message,
        errorCode: (attempt.error as any)?.code,
        httpStatus: attempt.httpStatus,
        latencyMs: attempt.latencyMs,
        timestamp: new Date(Date.now() - (attempts.length - index) * 1000).toISOString(), // Approximate
    }));
}

/**
 * Create model provenance record
 */
export function createModelProvenance(
    stage: ModelCapability,
    requestedModel: string,
    requestedProvider: AiProviderName,
    requestedTier: ModelTier,
    actualModel: string,
    actualProvider: AiProviderName,
    actualTier: ModelTier,
    fallbackUsed: boolean,
    fallbackReason: FallbackReason | undefined,
    attemptSequence: ModelAttempt[]
): ModelProvenance {
    return {
        requestedModel,
        actualModel,
        provider: actualProvider,
        tier: actualTier,
        fallbackUsed,
        fallbackReason,
        attemptSequence,
        timestamp: new Date().toISOString(),
        stage,
    };
}
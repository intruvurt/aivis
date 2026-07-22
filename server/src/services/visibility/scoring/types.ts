export type AttributionReason =
    | 'semantic_match'
    | 'entity_authority'
    | 'unique_data'
    | 'fresh_content'
    | 'third_party_validation'
    | 'schema_signal'
    | 'unclear'
    | 'other'

export type MentionType =
    | 'primary'
    | 'secondary'
    | 'incidental'
    | 'negative'
    | 'absent'

export interface CitationEvaluation {
    entityDetected: boolean;
    mentionType: MentionType;
    position?: number; // 1-based position in an answer (1 = first)
    attributionReasons: AttributionReason[];
    confidence: number; // 0..1 confidence coming from model extraction step
    // Model provenance: who produced the signal
    model?: { provider: string; model: string };
    // Prompt version used to generate the model signal (e.g. 'v1', 'commercial-intent-v2')
    promptVersion?: string;
    timestamp?: string; // ISO
    // Optional flags for higher-level detection
    misconception?: boolean;
    unsupportedClaim?: boolean;
}

export interface CitationScoreResult {
    score: number; // 0..100
    breakdown: Record<string, number>;
    verdict: 'citation_confirmed' | 'entity_mentioned_only' | 'uncited_gap' | 'misconception' | 'unsupported_claim';
}

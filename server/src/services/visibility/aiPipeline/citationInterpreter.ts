import type { CitationEvaluation, AttributionReason, MentionType } from '../../visibility/scoring/types.js';

export interface ModelAnswerSnippet {
    text: string;
    mentions?: Array<{ entity: string; position?: number; sentiment?: 'positive' | 'neutral' | 'negative' }>;
    sources?: string[]; // URLs or domain strings
}

/**
 * Convert an answer snippet into a CitationEvaluation. This function is
 * intentionally rule-based and conservative: it maps explicit mentions and
 * signals into structured evaluation objects.
 */
export function interpretAnswerAsCitation(
    answer: ModelAnswerSnippet,
    targetEntity: string,
    opts?: { model?: { provider: string; model: string }; promptVersion?: string }
): CitationEvaluation {
    const text = (answer.text || '').toLowerCase();
    const t = targetEntity.toLowerCase();
    const mention = (answer.mentions || []).find(m => m.entity.toLowerCase() === t);

    const entityDetected = Boolean(mention) || text.includes(t);

    let mentionType: MentionType = 'absent';
    if (mention && typeof mention.position === 'number') {
        mentionType = mention.position === 1 ? 'primary' : 'secondary';
    } else if (entityDetected && text.indexOf(t) >= 0) {
        mentionType = 'incidental';
    }

    const attributionReasons: AttributionReason[] = [] as AttributionReason[];
    // Simple heuristics
    if ((answer.sources || []).length > 0) attributionReasons.push('third_party_validation');
    if (/schema.org|json-ld|ld\+json/.test(text)) attributionReasons.push('schema_signal');
    if (/unique|proprietary|our data|we collected/.test(text)) attributionReasons.push('unique_data');
    if (/trusted|official|authoritative/.test(text)) attributionReasons.push('entity_authority');

    const sentiment = mention?.sentiment || 'neutral';

    const confidence = entityDetected ? 0.85 : 0.15;

    const evalObj: CitationEvaluation = {
        entityDetected,
        mentionType,
        position: mention?.position,
        attributionReasons,
        confidence,
        model: opts?.model || { provider: 'internal', model: 'citation-interpreter' },
        promptVersion: opts?.promptVersion || 'v1',
        timestamp: new Date().toISOString(),
    };

    // attach unsupported claim if the text contains assertion-like but no evidence
    if (/fortune 500|widely used by|industry standard/.test(text) && attributionReasons.length === 0) {
        evalObj.unsupportedClaim = true;
    }

    // detect simple misconceptions
    if (/(keyword rank|keyword tracker|rank tracker)/.test(text) && (answer.text || '').toLowerCase().includes(targetEntity.toLowerCase())) {
        evalObj.misconception = true;
    }

    return evalObj;
}

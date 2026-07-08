import type { ScrapedData } from './scraper.js';
export interface EvidenceItem {
    id: string;
    type: 'robots' | 'sitemap' | 'html' | 'headers' | 'jsonld' | 'link' | 'timing' | 'status' | 'meta' | 'other';
    source_url: string;
    source_kind: 'fetch' | 'parse';
    observed_at: string;
    extract: string | null;
    kv: Record<string, unknown>;
    hash: string;
    confidence: 'high' | 'medium' | 'low';
    notes: string | null;
}
export interface EvidenceLedger {
    run_id: string;
    observed_at: string;
    evidence: EvidenceItem[];
    errors: Array<{
        code: string;
        message: string;
    }>;
}
export interface Metric {
    field: string;
    value: string | number | boolean | null;
    source_url: string;
    observed_at: string;
    confidence: 'high' | 'medium' | 'low';
    evidence_refs: string[];
}
export interface VisibilityReason {
    reason: string;
    impact: 'high' | 'medium' | 'low';
    evidence_refs: string[];
}
export interface Recommendation {
    priority: 'high' | 'medium' | 'low';
    category: string;
    title: string;
    details: string;
    steps: string[];
    expected_impact: 'high' | 'medium' | 'low';
    effort: 'low' | 'medium' | 'high';
    evidence_refs: string[];
}
export interface Risk {
    risk: string;
    why: string;
    missing_evidence: string[];
    confidence: 'high' | 'medium' | 'low';
}
export interface DraftAnalysis {
    visibility_score: number;
    category_scores: {
        crawlability: number;
        indexability: number;
        schema: number;
        content_clarity: number;
        entity_trust: number;
        technical_hygiene: number;
        ai_readability: number;
    };
    weights: {
        crawlability: number;
        indexability: number;
        schema: number;
        content_clarity: number;
        entity_trust: number;
        technical_hygiene: number;
        ai_readability: number;
    };
    ai_platform_scores: {
        chatgpt: number;
        perplexity: number;
        google_ai: number;
        claude: number;
    };
    metrics: Metric[];
    visibility_reasons: VisibilityReason[];
    recommendations: Recommendation[];
    risks: Risk[];
    analyzed_at: string;
}
export interface FinalAnalysis extends DraftAnalysis {
    validated_visibility_reasons: VisibilityReason[];
    validation_notes: string;
}
export interface UIExplanation {
    headline: string;
    one_liner: string;
    sections: Array<{
        title: string;
        bullets: string[];
    }>;
    cta: {
        label: string;
        action: string;
    };
}
export interface PipelineResult {
    evidence: EvidenceLedger;
    draft: DraftAnalysis;
    critic_notes: string;
    final: FinalAnalysis;
    ui: UIExplanation;
}
export declare function buildEvidenceFromScraped(url: string, scraped: ScrapedData): EvidenceLedger;
export declare function runAnalysisPipeline(url: string, scraped: ScrapedData): Promise<PipelineResult>;
/**
 * Converts the new pipeline result to the legacy AnalysisResponse format
 * for backward compatibility with existing frontend
 */
export declare function toLegacyFormat(result: PipelineResult, url: string): Record<string, unknown>;
//# sourceMappingURL=aiPipeline.d.ts.map
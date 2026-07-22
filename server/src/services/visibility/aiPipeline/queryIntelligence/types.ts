import type { PromptSpec } from '../types.js';

export interface EntityContext {
    name: string;
    domain?: string;
    category?: string;
    audience?: string;
    useCases?: string[];
}

export type QueryIntent = 'discovery' | 'comparison' | 'problem' | 'buyer_intent' | 'authority' | 'technical' | 'other';

export interface QuerySpec extends PromptSpec {
    intentType: QueryIntent;
}

export interface PromptGenerationContext {
    entity: EntityContext;
    tenantId?: string;
    promptVersion?: string;
    model?: string;
}

export default {};

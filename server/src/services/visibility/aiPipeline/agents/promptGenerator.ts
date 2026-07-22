// prompt or query generator adapter (model-agnostic)
import {
    generatePromptsFromSnapshot,
    type GeneratedPrompt,
} from '../promptGen.js';
import { generatePromptsFromEntity } from '../queryIntelligence/promptGenerator.js';
import type { PromptGenerationContext as QIContext } from '../queryIntelligence/types.js';
import type { AuditSnapshot } from '../types.js';

export interface PromptGenerationContext {
    snapshot: AuditSnapshot;
    tenantId?: string;
    promptVersion?: string;
    model?: string;
}

export async function generatePromptsForAudit(
    context: PromptGenerationContext
): Promise<GeneratedPrompt[]> {
    // Adapter layer: translate types, apply tenant rules, or add rate limiting
    // Keep translation explicit to preserve TypeScript safety
    const { snapshot } = context;
    // Map audit snapshot into an entity context and run the Query Intelligence generator
    const qiCtx: QIContext = {
        entity: {
            name: snapshot.title || snapshot.url,
            domain: (() => { try { return new URL(snapshot.url).hostname.replace(/^www\./, ''); } catch (e) { return undefined; } })(),
            category: snapshot.metadata?.category,
            audience: snapshot.metadata?.audience,
            useCases: snapshot.metadata?.keywords,
        },
        promptVersion: context.promptVersion,
        tenantId: context.tenantId,
    };

    // generateQuery specs and coerce to GeneratedPrompt (PromptSpec compatible)
    const queries = generatePromptsFromEntity(qiCtx);
    return queries as unknown as GeneratedPrompt[];
}

export default { generatePromptsForAudit };

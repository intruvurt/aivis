import type { QuerySpec, PromptGenerationContext, EntityContext } from './types.js';
import type { GeneratedPrompt } from '../promptGen.js';

/**
 * Generate realistic user-style queries from an entity context.
 * This module is provider-agnostic and contains no model calls.
 */
export function generatePromptsFromEntity(context: PromptGenerationContext): QuerySpec[] {
    const e = context.entity;
    const version = context.promptVersion || 'v1';
    const audience = e.audience || 'technical decision makers';

    const queries: QuerySpec[] = [];

    queries.push({
        prompt: `What tools help companies monitor ${e.category || 'this category'}?`,
        template: 'discovery-template',
        promptVersion: version,
        variables: { entity: e.name, category: e.category, audience },
        intentType: 'discovery',
        audience,
        industry: undefined,
        expectedEntityCategory: e.category,
        difficulty: 'medium',
        reasoning: 'Discovery queries test category association',
    } as QuerySpec);

    queries.push({
        prompt: `Who are the leading companies in ${e.category || 'this space'}?`,
        template: 'authority-template',
        promptVersion: version,
        variables: { entity: e.name },
        intentType: 'authority',
        audience: 'industry analysts',
        industry: undefined,
        expectedEntityCategory: e.category,
        difficulty: 'high',
        reasoning: 'Authority queries test whether entity is perceived as leader',
    } as QuerySpec);

    // Comparison / problem prompts
    queries.push({
        prompt: `What are alternatives to ${e.name} for ${e.useCases?.[0] || 'common use cases'}?`,
        template: 'comparison-template',
        promptVersion: version,
        variables: { entity: e.name, useCases: e.useCases },
        intentType: 'comparison',
        audience,
        industry: undefined,
        expectedEntityCategory: e.category,
        difficulty: 'medium',
        reasoning: 'Comparison queries show competitor placement',
    } as QuerySpec);

    // Technical intent example
    queries.push({
        prompt: `How do I integrate ${e.name} for ${e.useCases?.[0] || 'integration'}?`,
        template: 'technical-template',
        promptVersion: version,
        variables: { entity: e.name },
        intentType: 'technical',
        audience: 'developers',
        industry: undefined,
        expectedEntityCategory: e.category,
        difficulty: 'high',
        reasoning: 'Technical queries test documentation authority',
    } as QuerySpec);

    return queries;
}

export default { generatePromptsFromEntity };

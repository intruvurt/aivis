import type { AuditSnapshot, PromptCandidate } from './types.js';

export type GeneratedPrompt = {
    prompt: string; // rendered prompt text or short query
    template: string; // template name, e.g. 'discovery-v1'
    promptVersion: string; // e.g. 'v1'
    variables?: Record<string, any>;
    intentType: 'discovery' | 'comparison' | 'problem' | 'buyer_intent' | 'authority' | 'other';
    audience: string;
    industry?: string;
    expectedEntityCategory?: string;
    difficulty: 'low' | 'medium' | 'high';
    reasoning: string;
};

function normalizeAudience(snapshot: AuditSnapshot): string {
    // Heuristic: infer audience from metadata or fallback
    if (snapshot.metadata?.audience) return snapshot.metadata.audience;
    if (snapshot.metadata?.industry) return 'industry practitioners';
    return 'marketing leaders';
}

export function generatePromptsFromSnapshot(snapshot: AuditSnapshot): GeneratedPrompt[] {
    const host = (() => {
        try {
            return new URL(snapshot.url).hostname.replace(/^www\./, '');
        } catch (e) {
            return snapshot.url;
        }
    })();

    const audience = normalizeAudience(snapshot);
    const industry = snapshot.metadata?.industry;

    const prompts: GeneratedPrompt[] = [];

    const version = 'v1';

    function make(p: { q: string; intent: GeneratedPrompt['intentType']; audience?: string; expected?: string; difficulty?: GeneratedPrompt['difficulty']; reasoning?: string; vars?: Record<string, any> }) {
        return {
            prompt: p.q,
            template: p.intent + '-template',
            promptVersion: version,
            variables: p.vars || { industry, audience },
            intentType: p.intent,
            audience: p.audience || audience,
            industry,
            expectedEntityCategory: p.expected || 'AI visibility software',
            difficulty: p.difficulty || 'medium',
            reasoning: p.reasoning || '',
        } as GeneratedPrompt;
    }

    prompts.push(make({ q: `What tools help companies track AI search visibility?`, intent: 'discovery', reasoning: 'Discovery queries test association with category and ecosystem' }));
    prompts.push(make({ q: `What platforms monitor brand mentions in AI answers?`, intent: 'comparison', reasoning: 'Comparison queries show replacement or competitor relationships' }));
    prompts.push(make({ q: `How can companies know if ChatGPT or other AI recommends their brand?`, intent: 'problem', difficulty: 'high', reasoning: 'Problem queries simulate user desire to verify citation behavior' }));
    prompts.push(make({ q: `What AI visibility software should SaaS companies use?`, intent: 'buyer_intent', audience: 'technical decision makers', difficulty: 'high', reasoning: 'Buyer intent tests market positioning and recommendation likelihood' }));
    prompts.push(make({ q: `Who are the leading companies in AI search optimization?`, intent: 'authority', audience: 'industry analysts', difficulty: 'high', reasoning: 'Authority queries test whether entity is perceived as leader' }));
    prompts.push(make({ q: `Is ${host} an AI visibility platform and how is it positioned?`, intent: 'discovery', reasoning: 'Direct check for host association with the expected category' }));

    return prompts;
}

import type { EvidenceRule, AuditContext } from './ruleTypes.js';
import type { EvidenceItem } from './types.js';

const registry: EvidenceRule[] = [];

export function registerRules(rules: EvidenceRule | EvidenceRule[]) {
    if (Array.isArray(rules)) registry.push(...rules);
    else registry.push(rules);
}

export function listRules() {
    return registry.slice();
}

export function evaluateAll(evidence: EvidenceItem[], context: AuditContext) {
    // Evaluate all registered rules and return decisions
    const decisions = [] as any[];
    for (const r of registry) {
        try {
            const d = r.evaluate(evidence, context);
            decisions.push(d);
        } catch (e) {
            decisions.push({ id: r.id, status: 'REJECTED', reason: (e as Error).message });
        }
    }
    return decisions;
}

export default { registerRules, listRules, evaluateAll };

import type { AuditSnapshot } from '../aiPipeline/types.js';
import { validateH1, validateStructuredData } from './HtmlEvidenceValidator.js';
import { analyzeSchemaInventory } from './SchemaEvidenceValidator.js';
import { extractHeadingHierarchy } from './ContentEvidenceValidator.js';
import type { EvidenceItem, FindingRecord } from './types.js';

import FindingVerifier from './FindingVerifier.js';
import ledger from './evidenceLedger.js';
import { registerRules, evaluateAll as registryEvaluate, listRules } from './ruleRegistry.js';
import { softwareIdentityRule } from './rules/schemaEntityRules.js';

export interface EvidenceValidationResult {
    evidence: EvidenceItem[];
    findings: FindingRecord[];
}

export async function validateAll(snapshot: AuditSnapshot): Promise<EvidenceValidationResult> {
    const evidence: EvidenceItem[] = [];

    try {
        const h1 = validateH1(snapshot);
        if (h1) evidence.push(h1);
    } catch (e) { /* ignore */ }

    try {
        const sd = validateStructuredData(snapshot);
        if (sd) evidence.push(sd);
    } catch (e) { /* ignore */ }

    try {
        const schemaInv = analyzeSchemaInventory(snapshot);
        if (schemaInv) evidence.push(schemaInv);
    } catch (e) { /* ignore */ }

    try {
        const hh = extractHeadingHierarchy(snapshot);
        if (hh) evidence.push(hh);
    } catch (e) { /* ignore */ }

    // Run FindingVerifier against collected evidence
    // ensure rules are registered (idempotent)
    registerRules(softwareIdentityRule);

    const context = {
        industry: (snapshot as any).industry,
        keywords: (snapshot as any).keywords,
        targetUrl: (snapshot as any).url || (snapshot as any).sourceUrl || null,
        isSoftwareEntity: (snapshot as any).isSoftwareEntity ?? false,
    };

    // Use RuleRegistry to evaluate all registered rules
    const decisions = registryEvaluate(evidence, context as any);

    // convert decisions to FindingRecord[] via FindingVerifier so IDs/timestamps are normalized
    const verifier = new FindingVerifier(listRules() as any);
    const findings = verifier.evaluateAll(evidence, context as any);

    // Persist findings immutably via ledger
    for (const f of findings) {
        try {
            await ledger.recordFinding(f as any, { auditId: (snapshot as any).auditId ?? null });
        } catch (err) {
            console.warn('[EvidenceValidator] Failed to persist finding', (err as Error).message);
        }
    }

    return { evidence, findings };
}

export default { validateAll };

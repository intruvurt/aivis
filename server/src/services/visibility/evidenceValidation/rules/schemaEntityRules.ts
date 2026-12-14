import type { EvidenceItem } from '../types.js';
import type { EvidenceRule, AuditContext, FindingRecord } from '../ruleTypes.js';
import { FindingStatus } from '../types.js';

const SOFTWARE_KEYWORDS = ['platform', 'api', 'dashboard', 'software', 'app', 'saas', 'service', 'tool'];

function keywordsSuggestsSoftware(keywords?: string[]): boolean {
    if (!keywords || !keywords.length) return false;
    const lower = keywords.map(k => k.toLowerCase());
    return SOFTWARE_KEYWORDS.some(s => lower.includes(s));
}

export const softwareIdentityRule: EvidenceRule = {
    id: 'software_identity_missing',
    evaluate(evidence: EvidenceItem[], context: AuditContext): FindingRecord[] {
        const now = new Date().toISOString();
        const isSoftware = Boolean(context.isSoftwareEntity) || Boolean(context.industry && context.industry.toLowerCase() === 'saas') || keywordsSuggestsSoftware(context.keywords);

        if (!isSoftware) {
            return [{ id: `${this.id}:NA:${now}`, key: this.id, status: FindingStatus.CONFIRMED, evidence: [], confidence: 1, createdAt: now, updatedAt: now }];
        }

        // find schema parser evidence
        const schema = evidence.find(e => e.source === 'schema_parser');
        if (!schema || !schema.result) {
            return [{ id: `${this.id}:NO_EVIDENCE:${now}`, key: this.id, status: FindingStatus.NEEDS_REVIEW, evidence: [], confidence: 0, reason: 'No schema parser evidence collected for this page.', createdAt: now, updatedAt: now }];
        }

        // inventory entities may live at result.inventory.entities or result.entities
        const entities: string[] = (schema.result && (schema.result as any).inventory && Array.isArray((schema.result as any).inventory.entities))
            ? (schema.result as any).inventory.entities
            : (Array.isArray((schema.result as any).entities) ? (schema.result as any).entities : []);

        const detectedEntities = entities.slice();

        const expected = ['SoftwareApplication', 'WebApplication', 'Product'];
        const missingExpected = expected.filter(x => !entities.includes(x));

        if (missingExpected.length === 0) {
            return [{ id: `${this.id}:OK:${now}`, key: this.id, status: FindingStatus.CONFIRMED, evidence: [schema], confidence: 0.98, createdAt: now, updatedAt: now }];
        }

        const record: FindingRecord = {
            id: `${this.id}:MISSING:${now}`,
            key: this.id,
            status: FindingStatus.CONFIRMED,
            severity: 'medium',
            evidence: [schema],
            confidence: 0.92,
            reason: 'Website identifies the organization but does not provide structured software/product identity signals.',
            details: { detectedEntities, missingExpectedEntities: missingExpected },
            createdAt: now,
            updatedAt: now,
        };

        return [record];
    }
};

export default { softwareIdentityRule };
export const softwareIdentityRuleInfo = {
    id: 'software_identity_missing',
    category: 'schema',
    severity: 'medium',
    version: '1.0.0',
    description: 'Detects missing software/product identity structured data when organization is present and site appears to be software-related.',
    deterministic: true,
    tags: ['schema', 'software', 'saas']
};

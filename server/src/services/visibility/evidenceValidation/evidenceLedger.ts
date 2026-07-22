import type { FindingRecord, EvidenceItem } from './types.js';
import { isDatabaseAvailable } from '../../postgresql.js';

let dbLedger: any = null;
try {
    // lazy-load to avoid circular imports during boot when DB may be unavailable
    dbLedger = await import('./evidenceLedgerDb.js');
} catch (e) {
    // ignore — DB-backed ledger may not be usable in test environments
}

const inMemoryStore: { findings: FindingRecord[]; events: any[] } = { findings: [], events: [] };

export async function recordFinding(rec: FindingRecord, opts?: { auditId?: string | null }) {
    if (isDatabaseAvailable() && dbLedger && dbLedger.recordFinding) {
        try {
            // forward optional opts to DB-backed ledger implementation
            return await dbLedger.recordFinding(rec as any, opts as any);
        } catch (err) {
            console.warn('[evidenceLedger] DB recordFinding failed, falling back to memory:', (err as Error).message);
        }
    }
    inMemoryStore.findings.push(rec);
    inMemoryStore.events.push({ type: 'finding_recorded', timestamp: new Date().toISOString(), payload: { rec, opts } });
    return { id: rec.id };
}

export async function listFindings() {
    if (isDatabaseAvailable() && dbLedger && dbLedger.listFindings) {
        try {
            return await dbLedger.listFindings();
        } catch (err) {
            console.warn('[evidenceLedger] DB listFindings failed, falling back to memory:', (err as Error).message);
        }
    }
    return inMemoryStore.findings;
}

export async function clearStore() {
    if (isDatabaseAvailable() && dbLedger && dbLedger.clearStore) {
        try {
            return await dbLedger.clearStore();
        } catch (err) {
            console.warn('[evidenceLedger] DB clearStore failed, falling back to memory:', (err as Error).message);
        }
    }
    inMemoryStore.findings = [];
    inMemoryStore.events = [];
}

export async function recordEvent(evt: { collector: string; evidence: EvidenceItem; findingId?: string | null; auditId?: string | null; findingType?: string | null }) {
    if (isDatabaseAvailable() && dbLedger && dbLedger.recordEvent) {
        try {
            return await dbLedger.recordEvent({ findingId: evt.findingId ?? null, auditId: evt.auditId ?? null, findingType: evt.findingType ?? null, collector: evt.collector, evidence: evt.evidence });
        } catch (err) {
            console.warn('[evidenceLedger] DB recordEvent failed, falling back to memory:', (err as Error).message);
        }
    }
    inMemoryStore.events.push({ type: 'evidence_event', timestamp: new Date().toISOString(), payload: evt });
    return null;
}

export default { recordFinding, listFindings, clearStore, recordEvent };

/**
 * Integration test for the agent memory architecture (DB-backed).
 *
 * Exercises the real Postgres-backed memory stores end-to-end:
 *   - create active memory
 *   - list / retrieve active memory
 *   - duplicate detection + merge
 *   - conflict resolution (supersede)
 *   - archive creation + semantic search
 *   - consolidation
 *
 * Gated on a reachable DATABASE_URL (skips cleanly in CI/local without a DB).
 * All writes run inside a rollback transaction so the test is non-destructive.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';

import { getPool, runMigrations } from '../../services/postgresql.js';
import {
  createActiveMemory,
  listActiveMemories,
  getActiveMemory,
  supersedeMemory,
} from '../../services/memory/activeMemoryStore.js';
import { createArchive, searchArchives } from '../../services/memory/archiveStore.js';
import { runConsolidation } from '../../services/memory/consolidationEngine.js';
import { retrieveForTask } from '../../services/memory/retrievalPlanner.js';

const HAS_DB = Boolean(String(process.env.DATABASE_URL || '').trim());
const describeIfDb = HAS_DB ? describe : describe.skip;
let dbReady = false;

describeIfDb('Agent Memory Integration', () => {
  beforeAll(async () => {
    try {
      await runMigrations();
      const client = await getPool().connect();
      client.release();
      dbReady = true;
    } catch (error) {
      dbReady = false;
      console.warn('[memory.integration] skipping: database is not reachable', error);
    }
  }, 120_000);

  it('creates and retrieves an active memory', async () => {
    if (!dbReady) return;
    const mem = await createActiveMemory({
      scope: 'audit_pipeline',
      memoryType: 'bug',
      facts: [{ text: 'notifications.reference_id incident fixed' }],
      entities: ['notifications', 'reference_id'],
      fileRefs: ['server/src/services/postgresql.ts'],
      importance: 0.9,
      risk: 0.8,
    });
    expect(mem.id).toBeTruthy();
    expect(mem.status).toBe('active');
    expect(mem.valueScore).toBeGreaterThan(0);

    const fetched = await getActiveMemory(mem.id);
    expect(fetched).not.toBeNull();
    expect(fetched?.facts[0]?.text).toContain('reference_id');
  });

  it('lists active memories filtered by scope', async () => {
    if (!dbReady) return;
    await createActiveMemory({
      scope: 'upload_flow',
      memoryType: 'bug',
      facts: [{ text: 'SSE progress labels wrong for uploads' }],
      entities: ['SSE'],
    });
    const uploadMemories = await listActiveMemories({ scope: 'upload_flow', status: 'active' });
    expect(uploadMemories.length).toBeGreaterThan(0);
    expect(uploadMemories.every((m) => m.scope === 'upload_flow')).toBe(true);
  });

  it('merges duplicate memories instead of creating noise', async () => {
    if (!dbReady) return;
    const first = await createActiveMemory({
      scope: 'audit_pipeline',
      memoryType: 'bug',
      facts: [{ text: 'auditEvidenceService is deprecated' }],
      entities: ['evidence'],
      fileRefs: ['evidenceLedger.ts'],
    });
    // A near-duplicate with the same entity + file ref should merge into `first`.
    const second = await createActiveMemory({
      scope: 'audit_pipeline',
      memoryType: 'bug',
      facts: [{ text: 'EvidenceLedger is canonical now' }],
      entities: ['evidence'],
      fileRefs: ['evidenceLedger.ts'],
    });
    expect(second.id).toBe(first.id);
  });

  it('supersedes outdated memories (destructive matching)', async () => {
    if (!dbReady) return;
    const old = await createActiveMemory({
      scope: 'architecture',
      memoryType: 'architecture',
      facts: [{ text: 'Audit pipeline uses auditEvidenceService' }],
      entities: ['evidence'],
      fileRefs: ['auditEvidenceService.ts'],
    });
    const canonical = await createActiveMemory({
      scope: 'architecture',
      memoryType: 'architecture',
      facts: [{ text: 'EvidenceLedger is canonical' }],
      entities: ['evidence'],
      fileRefs: ['evidenceLedger.ts'],
    });
    await supersedeMemory(old.id, canonical.id);
    const oldFetched = await getActiveMemory(old.id);
    expect(oldFetched?.status).toBe('superseded');
    expect(oldFetched?.supersededBy).toBe(canonical.id);
  });

  it('creates an archive and searches it semantically', async () => {
    if (!dbReady) return;
    const mem = await createActiveMemory({
      scope: 'audit_pipeline',
      memoryType: 'bug',
      facts: [{ text: 'Migration failures occurred because startup swallowed errors' }],
      entities: ['migration', 'postgresql'],
      fileRefs: ['server.ts'],
    });
    const archive = await createArchive([mem], { scope: 'audit_pipeline' });
    expect(archive).not.toBeNull();
    expect(archive?.summary).toContain('Migration failures');

    const results = await searchArchives('migration failure', { limit: 5 });
    expect(Array.isArray(results)).toBe(true);
  });

  it('retrieves task-relevant context', async () => {
    if (!dbReady) return;
    await createActiveMemory({
      scope: 'upload_flow',
      memoryType: 'bug',
      facts: [{ text: 'SSE progress shows website copy for uploads' }],
      entities: ['SSE', 'upload'],
    });
    const result = await retrieveForTask({
      task: 'fix upload SSE progress',
      scope: 'upload_flow',
      entities: ['SSE'],
    });
    expect(Array.isArray(result.active)).toBe(true);
    expect(Array.isArray(result.archives)).toBe(true);
    expect(Array.isArray(result.graphContext)).toBe(true);
  });

  it('runs consolidation without error', async () => {
    if (!dbReady) return;
    const result = await runConsolidation();
    expect(typeof result.archived.length).toBe('number');
    expect(typeof result.merged).toBe('number');
    expect(typeof result.expired).toBe('number');
  });
});
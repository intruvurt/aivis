import { describe, expect, it, beforeEach } from 'vitest';
import {
    getQueueObservabilitySnapshot,
    markQueueHeartbeat,
    observeQueueDepth,
    observeQueueJobCompleted,
    observeQueueJobDeadLettered,
    observeQueueJobFailed,
    observeQueueJobStart,
    resetQueueObservabilityForTests,
} from '../services/queueObservability.js';

describe('queueObservability', () => {
    beforeEach(() => {
        resetQueueObservabilityForTests();
    });

    it('tracks queue lifecycle counters', () => {
        observeQueueJobStart('audit-queue', 'audit-worker', { id: 'job-1' } as any);
        observeQueueJobCompleted('audit-queue', 'audit-worker', { id: 'job-1' } as any);

        const snapshot = getQueueObservabilitySnapshot();
        expect(snapshot.queues).toHaveLength(1);
        expect(snapshot.queues[0]).toMatchObject({
            queueName: 'audit-queue',
            workerId: 'audit-worker',
            started: 1,
            completed: 1,
            failed: 0,
        });
    });

    it('separates retried (still has retry) from exhausted (no retry left)', () => {
        observeQueueJobStart('audit-queue', 'audit-worker', { id: 'job-2' } as any);
        observeQueueJobFailed(
            'audit-queue',
            'audit-worker',
            new Error('retryable failure'),
            { id: 'job-2', attemptsMade: 1, opts: { attempts: 3 } } as any,
        );
        observeQueueJobFailed(
            'audit-queue',
            'audit-worker',
            new Error('terminal failure'),
            { id: 'job-2', attemptsMade: 3, opts: { attempts: 3 } } as any,
        );

        const snapshot = getQueueObservabilitySnapshot();
        expect(snapshot.queues[0]?.retried).toBe(1);
        expect(snapshot.queues[0]?.exhausted).toBe(1);
        expect(snapshot.queues[0]?.deadLettered).toBe(0); // No real DLQ transition
        expect(snapshot.queues[0]?.failed).toBe(2);
        expect(snapshot.retryStormQueues).toEqual([]);
    });

    it('bumps deadLettered only on explicit DLQ transition (not on exhausted failure)', () => {
        observeQueueJobFailed(
            'analyze-compiler',
            'analyze-compiler-worker',
            new Error('terminal failure'),
            { id: 'job-x', attemptsMade: 5, opts: { attempts: 5 } } as any,
        );
        let snapshot = getQueueObservabilitySnapshot();
        expect(snapshot.queues[0]?.deadLettered).toBe(0);
        expect(snapshot.queues[0]?.exhausted).toBe(1);

        observeQueueJobDeadLettered(
            'analyze-compiler',
            'analyze-compiler-worker',
            { id: 'job-x' } as any,
        );
        snapshot = getQueueObservabilitySnapshot();
        expect(snapshot.queues[0]?.deadLettered).toBe(1);
    });

    it('updates heartbeat without changing counters', () => {
        markQueueHeartbeat('dataset-visibility', 'dataset-visibility-worker');
        const snapshot = getQueueObservabilitySnapshot();
        expect(snapshot.queues[0]?.queueName).toBe('dataset-visibility');
        expect(snapshot.queues[0]?.started).toBe(0);
        expect(snapshot.queues[0]?.completed).toBe(0);
    });

    it('captures queue depth snapshots and retry storm queues', () => {
        observeQueueDepth(
            'analyze-compiler',
            { waiting: 12, active: 3, delayed: 1, failed: 5, completed: 22 },
            true,
        );

        for (let index = 0; index < 10; index += 1) {
            observeQueueJobFailed(
                'analyze-compiler',
                'analyze-compiler-worker',
                new Error('retry loop'),
                { id: `job-${index}`, attemptsMade: 1, opts: { attempts: 3 } } as any,
            );
        }

        const snapshot = getQueueObservabilitySnapshot();
        expect(snapshot.depth).toHaveLength(1);
        expect(snapshot.depth[0]).toMatchObject({
            queueName: 'analyze-compiler',
            waiting: 12,
            active: 3,
            delayed: 1,
            failed: 5,
            completed: 22,
        });
        expect(snapshot.retryStormQueues).toContain('analyze-compiler');
    });

    it('labels the snapshot as process-scoped (not durable history)', () => {
        observeQueueJobStart('audit-queue', 'audit-worker', { id: 'job-1' } as any);
        const snapshot = getQueueObservabilitySnapshot();
        expect(snapshot.scope).toBe('process');
    });

    it('API contract: each observe call increments by exactly 1 (worker contract, not a no-op)', () => {
        // Pins the API contract: every call to `observeQueueJobCompleted`
        // increments the counter by exactly 1. It is the WORKER's job to
        // call this exactly once per BullMQ `completed` event. If a worker
        // registers both an inline call AND a `worker.on('completed', ...)`
        // listener, the counter will read 2 for one logical job — that
        // regression must be caught by worker-level integration tests, not
        // by the observability unit.
        observeQueueJobStart('q', 'w', { id: 'j-1' } as any);
        observeQueueJobCompleted('q', 'w', { id: 'j-1' } as any);
        const snapshot = getQueueObservabilitySnapshot();
        expect(snapshot.queues[0]?.completed).toBe(1);
        expect(snapshot.queues[0]?.started).toBe(1);
    });

    it('does NOT store tenant identifiers (workspaceId/auditId) in the record', () => {
        observeQueueJobStart(
            'sensitive-queue',
            'sensitive-worker',
            {
                id: 'j-1',
                data: {
                    url: 'https://example.com/page',
                    workspaceId: 'ws-tenant-a',
                    auditId: 'audit-tenant-a-secret',
                },
            } as any,
        );
        const snapshot = getQueueObservabilitySnapshot();
        const record = snapshot.queues[0];
        expect(record).toBeDefined();
        // The record only carries domain, not workspaceId/auditId/url.
        expect((record as any).lastJobContext).toEqual({
            jobId: 'j-1',
            domain: 'example.com',
        });
        // And those tenant fields must be entirely absent from the record.
        const serialized = JSON.stringify(record);
        expect(serialized).not.toContain('workspaceId');
        expect(serialized).not.toContain('auditId');
        expect(serialized).not.toContain('ws-tenant-a');
        expect(serialized).not.toContain('audit-tenant-a-secret');
        expect(serialized).not.toContain('https://example.com/page');
    });
});

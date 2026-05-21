import { describe, expect, it, beforeEach } from 'vitest';
import {
    getQueueObservabilitySnapshot,
    markQueueHeartbeat,
    observeQueueDepth,
    observeQueueJobCompleted,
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

    it('tracks retries and dead-letter transitions', () => {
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
        expect(snapshot.queues[0]?.deadLettered).toBe(1);
        expect(snapshot.queues[0]?.failed).toBe(2);
        expect(snapshot.retryStormQueues).toEqual([]);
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
});

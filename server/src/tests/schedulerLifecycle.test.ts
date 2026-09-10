/**
 * Scheduler Lifecycle Tests
 *
 * Verifies the dedicated-client advisory-lock contract:
 *  - startScheduler() acquires the lock on a retained Client
 *  - The same Client is used to release the lock on stop
 *  - stopScheduler() halts cron tasks, drains callbacks, unlocks, closes client
 *  - Duplicate startScheduler() calls are no-ops
 *  - DISABLE_BACKGROUND_JOBS short-circuits startup
 *  - Standby path is taken when another replica holds the lock
 *  - Connection error/end guards trigger leadership loss
 *
 * These tests mock the database client and node-cron so they exercise the
 * real lifecycle logic in scheduler.ts without requiring a live Postgres
 * instance or real cron timers.
 */

import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { EventEmitter } from 'node:events';

// ── Hoisted mock state (vi.mock factories run before module-level lets) ──
const mocks = vi.hoisted(() => {
    const mockStop = vi.fn();
    const mockDestroy = vi.fn();
    const mockSchedule = vi.fn(() => ({ stop: mockStop, destroy: mockDestroy }));
    return { mockStop, mockDestroy, mockSchedule };
});

// ── Mock node-cron ──
vi.mock('node-cron', () => ({
    default: { schedule: mocks.mockSchedule },
}));

// ── Mock audit queue + backbone event ──
vi.mock('../infra/queues/auditQueue.js', () => ({
    enqueueAuditJob: vi.fn(async () => undefined),
}));

vi.mock('./eventBackbone.js', () => ({
    emitBackboneEvent: vi.fn(),
}));

// ── Mock postgresql: createDatabaseClient + getPool ──
type FakeClient = EventEmitter & {
    connect: ReturnType<typeof vi.fn>;
    query: ReturnType<typeof vi.fn>;
    end: ReturnType<typeof vi.fn>;
};

function makeFakeClient(): FakeClient {
    const client = new EventEmitter() as FakeClient;
    client.connect = vi.fn(async () => undefined);
    client.query = vi.fn();
    client.end = vi.fn(async () => undefined);
    return client;
}

const dbMocks = vi.hoisted(() => {
    const poolQuery = vi.fn(async () => ({ rows: [] }));
    return { poolQuery };
});

let nextClient: FakeClient = makeFakeClient();

vi.mock('../services/postgresql.js', () => ({
    createDatabaseClient: vi.fn(() => nextClient),
    getPool: vi.fn(() => ({ query: dbMocks.poolQuery })),
}));

// ── Mock runtime config so cron schedules are deterministic ──
vi.mock('../config/runtime.system.config.js', () => ({
    SCHEDULER_CONFIG: { jitterMs: 1 },
    SYSTEM_CONFIG: { bix: { enabled: true, maxConcurrentScans: 5 } },
}));

// Import after mocks so the module under test sees the mocked deps.
import { startScheduler, stopScheduler } from '../services/scheduler.js';

describe('Scheduler lifecycle', () => {
    beforeEach(() => {
        mocks.mockStop.mockClear();
        mocks.mockDestroy.mockClear();
        mocks.mockSchedule.mockClear();
        dbMocks.poolQuery.mockClear();
        dbMocks.poolQuery.mockImplementation(async () => ({ rows: [] }));
        nextClient = makeFakeClient();
        delete process.env.DISABLE_BACKGROUND_JOBS;
    });

    afterEach(async () => {
        // Best-effort cleanup so a failing test does not leak state into the next.
        try {
            await stopScheduler();
        } catch {
            /* ignore */
        }
    });

    it('acquires the advisory lock on a dedicated client and registers cron tasks', async () => {
        nextClient.query.mockImplementation(async (sql: string) => {
            if (sql.includes('pg_try_advisory_lock')) {
                return { rows: [{ acquired: true }] };
            }
            return { rows: [] };
        });

        await startScheduler();

        // Dedicated client was created and connected.
        expect(nextClient.connect).toHaveBeenCalledTimes(1);
        // Lock acquire query ran on the dedicated client (not the pool).
        const acquireCall = nextClient.query.mock.calls.find(
            ([sql]: [string]) => typeof sql === 'string' && sql.includes('pg_try_advisory_lock'),
        );
        expect(acquireCall).toBeDefined();
        // Two cron tasks registered (6h sweep + 1h cleanup).
        expect(mocks.mockSchedule).toHaveBeenCalledTimes(2);
    });

    it('releases the lock and closes the same client on stopScheduler()', async () => {
        const releaseCalls: Array<{ sql: string; args: unknown[] }> = [];
        nextClient.query.mockImplementation(async (sql: string, args?: unknown[]) => {
            if (sql.includes('pg_try_advisory_lock')) {
                return { rows: [{ acquired: true }] };
            }
            if (sql.includes('pg_advisory_unlock')) {
                releaseCalls.push({ sql, args: args ?? [] });
                return { rows: [{ released: true }] };
            }
            return { rows: [] };
        });

        await startScheduler();
        await stopScheduler();

        // Unlock ran on the same dedicated client.
        expect(releaseCalls.length).toBe(1);
        expect(releaseCalls[0].args).toEqual([0x41495649, 1]);
        // Client was closed.
        expect(nextClient.end).toHaveBeenCalledTimes(1);
        // Cron tasks were stopped and destroyed.
        expect(mocks.mockStop).toHaveBeenCalled();
        expect(mocks.mockDestroy).toHaveBeenCalled();
    });

    it('enters standby when another replica holds the lock', async () => {
        nextClient.query.mockImplementation(async (sql: string) => {
            if (sql.includes('pg_try_advisory_lock')) {
                return { rows: [{ acquired: false }] };
            }
            return { rows: [] };
        });

        await startScheduler();

        // No cron tasks registered in standby.
        expect(mocks.mockSchedule).not.toHaveBeenCalled();
        // Client was closed (we did not acquire leadership).
        expect(nextClient.end).toHaveBeenCalledTimes(1);
    });

    it('ignores duplicate startScheduler() calls while leader', async () => {
        nextClient.query.mockImplementation(async (sql: string) => {
            if (sql.includes('pg_try_advisory_lock')) {
                return { rows: [{ acquired: true }] };
            }
            return { rows: [] };
        });

        await startScheduler();
        const connectCountAfterFirst = nextClient.connect.mock.calls.length;

        await startScheduler(); // duplicate
        await startScheduler(); // duplicate

        // No additional connect calls from duplicate starts.
        expect(nextClient.connect.mock.calls.length).toBe(connectCountAfterFirst);
        // Cron registration only happened once.
        expect(mocks.mockSchedule).toHaveBeenCalledTimes(2);
    });

    it('short-circuits when DISABLE_BACKGROUND_JOBS=1', async () => {
        process.env.DISABLE_BACKGROUND_JOBS = '1';

        await startScheduler();

        // No client created, no cron registered.
        expect(nextClient.connect).not.toHaveBeenCalled();
        expect(mocks.mockSchedule).not.toHaveBeenCalled();
    });

    it('loses leadership when the dedicated client emits an error', async () => {
        nextClient.query.mockImplementation(async (sql: string) => {
            if (sql.includes('pg_try_advisory_lock')) {
                return { rows: [{ acquired: true }] };
            }
            if (sql.includes('pg_advisory_unlock')) {
                return { rows: [{ released: true }] };
            }
            return { rows: [] };
        });

        await startScheduler();

        // Simulate a connection error on the dedicated client.
        nextClient.emit('error', new Error('connection reset'));

        // Give the async loseLeadership handler a tick to run.
        await new Promise((resolve) => setImmediate(resolve));

        // Client was closed as part of leadership loss.
        expect(nextClient.end).toHaveBeenCalled();
        // Cron tasks were halted.
        expect(mocks.mockStop).toHaveBeenCalled();
    });

    it('stopScheduler() is a no-op when not leader', async () => {
        // Never started — should not throw and should not touch any client.
        await expect(stopScheduler()).resolves.toBeUndefined();
        expect(nextClient.end).not.toHaveBeenCalled();
    });
});
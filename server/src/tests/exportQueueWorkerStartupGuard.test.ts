import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
    class MockWorker {
        static instances: MockWorker[] = [];
        on = vi.fn().mockReturnThis();
        close = vi.fn().mockResolvedValue(undefined);

        constructor() {
            MockWorker.instances.push(this);
        }
    }

    return {
        Worker: MockWorker,
        instances: MockWorker.instances,
        getConnection: vi.fn(),
        isDatabaseAvailable: vi.fn(),
    };
});

vi.mock('bullmq', () => ({
    Worker: mocks.Worker,
}));

vi.mock('../infra/queues/connection.js', () => ({
    getBullMQConnection: mocks.getConnection,
    registerQueueReset: vi.fn(),
}));

vi.mock('../services/postgresql.js', () => ({
    isDatabaseAvailable: mocks.isDatabaseAvailable,
    getPool: vi.fn(() => ({ query: vi.fn() })),
}));

describe('export queue worker startup guard', () => {
    beforeEach(() => {
        vi.resetModules();
        mocks.instances.length = 0;
        mocks.getConnection.mockReset();
        mocks.isDatabaseAvailable.mockReset();
    });

    it('does not create a BullMQ worker while PostgreSQL is unavailable', async () => {
        mocks.getConnection.mockReturnValue({});
        mocks.isDatabaseAvailable.mockReturnValue(false);

        const { startExportQueueWorker } = await import('../workers/exportQueueWorker.js');
        startExportQueueWorker();

        expect(mocks.instances).toHaveLength(0);
    });

    it('creates a BullMQ worker when PostgreSQL is available', async () => {
        mocks.getConnection.mockReturnValue({});
        mocks.isDatabaseAvailable.mockReturnValue(true);

        const { startExportQueueWorker } = await import('../workers/exportQueueWorker.js');
        startExportQueueWorker();

        expect(mocks.instances).toHaveLength(1);
    });
});

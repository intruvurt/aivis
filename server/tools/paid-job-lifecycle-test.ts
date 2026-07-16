import crypto from 'crypto';
import { recordPayment, createPaidJob, claimNextPaidJob, finalizePaidJob, getPaidJob } from '../src/services/paidJobsService.js';
import { randomUUID } from 'crypto';

async function run() {
    try {
        console.log('Starting paid-job lifecycle test');

        // 1) Create a payment record
        const paymentId = await recordPayment({
            network: 'testnet',
            asset: 'TEST',
            amount: 1,
            payerWallet: 'test-wallet',
            payeeWallet: 'platform-wallet',
            transactionHash: crypto.createHash('sha256').update(String(Date.now())).digest('hex'),
            toolName: 'test-tool',
            rawHeader: null,
        });

        console.log('Payment recorded:', paymentId);

        // 2) Create a paid job
        const idemp = `test-${randomUUID()}`;
        const jobId = await createPaidJob({
            workspaceId: 'test-ws',
            userId: 'test-user',
            paymentId,
            jobType: 'paid-audit',
            input: { url: 'https://example.com' },
            creditsCharged: 1,
            limits: { maxPages: 10, maxRuntimeMs: 60000 },
            idempotencyKey: idemp,
        });

        console.log('Paid job created:', jobId);

        // 3) Claim the job
        const claimed = await claimNextPaidJob('test-worker');
        if (!claimed) {
            console.error('No job claimed — failing test');
            process.exit(2);
        }
        console.log('Job claimed:', claimed.id, 'status:', claimed.status);

        // 4) Finalize as success
        await finalizePaidJob({ jobId: claimed.id, status: 'complete', resultPayload: { ok: true, detail: 'test-result' } });
        console.log('Job finalized as complete');

        // 5) Fetch and assert result persisted
        const fetched = await getPaidJob(claimed.id);
        console.log('Fetched job:', fetched?.id, 'status:', fetched?.status);
        if (!fetched) {
            console.error('Failed to fetch job after finalize');
            process.exit(3);
        }
        if (!fetched.resultPayload) {
            console.error('Result payload missing after finalize:', fetched);
            process.exit(4);
        }
        console.log('Result payload persisted:', fetched.resultPayload);

        // 6) Create another payment + job to test failure path
        const paymentId2 = await recordPayment({
            network: 'testnet',
            asset: 'TEST',
            amount: 1,
            payerWallet: 'test-wallet-2',
            payeeWallet: 'platform-wallet',
            transactionHash: crypto.createHash('sha256').update(String(Date.now() + 1)).digest('hex'),
            toolName: 'test-tool',
        });
        const jobId2 = await createPaidJob({
            workspaceId: 'test-ws',
            userId: 'test-user',
            paymentId: paymentId2,
            jobType: 'paid-audit',
            input: { url: 'https://example.org' },
            creditsCharged: 1,
            idempotencyKey: `test-${randomUUID()}`,
        });
        console.log('Created job for failure path:', jobId2);

        const claimed2 = await claimNextPaidJob('test-worker-2');
        if (!claimed2) {
            console.error('No job claimed for failure path — failing test');
            process.exit(5);
        }
        console.log('Claimed job for failure path:', claimed2.id);

        await finalizePaidJob({ jobId: claimed2.id, status: 'failed', errorMessage: 'simulated error' });
        console.log('Finalized job as failed');

        const fetched2 = await getPaidJob(claimed2.id);
        console.log('Fetched failed job:', fetched2?.id, 'status:', fetched2?.status, 'errorMessage:', fetched2?.errorMessage || fetched2?.error);
        if (!fetched2?.errorMessage && !fetched2?.error) {
            console.error('Error not persisted on failed job:', fetched2);
            process.exit(6);
        }
        // On first failure attempt the job requeues (attempts < maxAttempts).
        // Both 'queued' (requeued-for-retry) and 'failed' (exhausted) are valid terminal outcomes here.
        const validFailureStatuses = ['queued', 'failed'];
        if (!validFailureStatuses.includes(fetched2?.status as string)) {
            console.error('Expected status queued or failed on failure path, got:', fetched2?.status);
            process.exit(7);
        }
        console.log(`Failure path status confirmed: ${fetched2?.status} (error preserved)`);

        console.log('Paid-job lifecycle test completed OK');
        process.exit(0);
    } catch (err: any) {
        console.error('Paid-job lifecycle test error:', err?.message || err);
        process.exit(10);
    }
}

run();

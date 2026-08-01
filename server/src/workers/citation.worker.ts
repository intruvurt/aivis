import '../config/bootstrapEnv.js'; // loads dotenv + normalizes env aliases (must be first)
import { pathToFileURL } from 'url';
import { bootstrapScheduler } from '../services/citationScheduler.js';
import { startCitationRevalidationLoop } from '../services/citationRevalidationService.js';
import { startCitationWorker, stopCitationWorker } from './citationWorker.js';
import { startCitationVerificationWorker, stopCitationVerificationWorker } from './citationVerificationWorker.js';

const isMainModule = (() => {
    const entry = process.argv[1];
    return Boolean(entry) && import.meta.url === pathToFileURL(entry).href;
})();

if (isMainModule) {
    console.log('[citation-worker] starting citation scheduler + citation queue worker + revalidation loop + verification worker');
    void bootstrapScheduler();
    startCitationWorker();
    startCitationRevalidationLoop();
    startCitationVerificationWorker();

    const shutdown = async (signal: string) => {
        console.log(`[citation-worker] ${signal} — draining citation workers...`);
        await stopCitationWorker();
        await stopCitationVerificationWorker(30_000);
        process.exit(0);
    };
    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
}

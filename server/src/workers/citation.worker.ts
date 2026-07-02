import '../config/bootstrapEnv.js'; // loads dotenv + normalizes env aliases (must be first)
import { pathToFileURL } from 'url';
import { bootstrapScheduler } from '../services/citationScheduler.js';
import { startCitationRevalidationLoop } from '../services/citationRevalidationService.js';
import { startCitationVerificationWorker, stopCitationVerificationWorker } from './citationVerificationWorker.js';

const isMainModule = (() => {
    const entry = process.argv[1];
    return Boolean(entry) && import.meta.url === pathToFileURL(entry).href;
})();

if (isMainModule) {
    console.log('[citation-worker] starting citation scheduler + revalidation loop + verification worker');
    void bootstrapScheduler();
    startCitationRevalidationLoop();
    startCitationVerificationWorker();

    const shutdown = async (signal: string) => {
        console.log(`[citation-worker] ${signal} — draining verification worker...`);
        await stopCitationVerificationWorker(30_000);
        process.exit(0);
    };
    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
}

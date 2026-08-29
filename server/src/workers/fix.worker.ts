import '../config/bootstrapEnv.js'; // loads dotenv + normalizes env aliases (must be first)
import { pathToFileURL } from 'url';
import { startFixWorker } from './fixWorker.js';
import { startPRWorker } from './prWorker.js';

const isMainModule = (() => {
    const entry = process.argv[1];
    return Boolean(entry) && import.meta.url === pathToFileURL(entry).href;
})();

if (isMainModule) {
    console.log('[fix-worker] starting dedicated fix + Repository Pull Request workers');
    startFixWorker();
    startPRWorker();

    process.on('SIGINT', () => { console.log('[fix-worker] SIGINT, exiting'); process.exit(0); });
    process.on('SIGTERM', () => { console.log('[fix-worker] SIGTERM, exiting'); process.exit(0); });
}

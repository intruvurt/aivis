import { registerRoute } from '../index.js';

export function registerBenchmarksRoutes() {
  registerRoute('/app/benchmarks', async ({ signal }: { signal: AbortSignal }) => {
    // Preload lightweight overview so page appears snappy.
    try {
      await fetch('/api/citations/tests', { signal });
    } catch (err) {
      // Swallow preload errors; page will fetch on mount.
      console.warn('Benchmarks preload failed', err);
    }
  });
}

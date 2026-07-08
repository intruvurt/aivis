/**
 * Abort-Aware Data Loaders
 *
 * Navigation-aware data loading with automatic cancellation
 *
 * CRITICAL for AI systems:
 * - AI generation cancels on navigation
 * - Evidence hydration cancels on navigation
 * - Citation scoring cancels on navigation
 * - Chunk retrieval cancels on navigation
 * - Streaming stops safely
 *
 * Prevents:
 * - Memory leaks
 * - Stale evidence injection
 * - Race conditions
 * - "Ghost state"
 * - Invalid UI commits
 */

import { trackNavigationEvent } from '../navigation/navigationTelemetry.js';

export interface LoaderOptions {
  signal: AbortSignal;
  timeout?: number;
  retries?: number;
  onProgress?: (progress: number) => void;
}

export interface LoaderResult<T> {
  data: T | null;
  error: Error | null;
  aborted: boolean;
  duration: number;
}

/**
 * Base abort-aware loader
 * Wraps fetch with automatic cancellation on navigation
 */
export async function createAbortAwareLoader<T>(
  loaderFn: (signal: AbortSignal) => Promise<T>,
  options: LoaderOptions
): Promise<LoaderResult<T>> {
  const startTime = Date.now();
  const { signal, timeout = 30000, retries = 0 } = options;

  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      // Check if already aborted
      if (signal.aborted) {
        trackNavigationEvent('loader_aborted', {
          duration: Date.now() - startTime,
          attempt,
        });

        return {
          data: null,
          error: new Error('Loader aborted before execution'),
          aborted: true,
          duration: Date.now() - startTime,
        };
      }

      // Create timeout signal
      const timeoutController = new AbortController();
      const timeoutId = setTimeout(() => timeoutController.abort(), timeout);

      // Combine signals
      const combinedSignal = createCombinedSignal([signal, timeoutController.signal]);

      trackNavigationEvent('loader_start', { attempt });

      // Execute loader
      const data = await loaderFn(combinedSignal);

      clearTimeout(timeoutId);

      trackNavigationEvent('loader_success', {
        duration: Date.now() - startTime,
        attempt,
      });

      return {
        data,
        error: null,
        aborted: false,
        duration: Date.now() - startTime,
      };
    } catch (error: any) {
      if (signal.aborted || error.name === 'AbortError') {
        trackNavigationEvent('loader_aborted', {
          duration: Date.now() - startTime,
          attempt,
        });

        return {
          data: null,
          error: new Error('Loader aborted'),
          aborted: true,
          duration: Date.now() - startTime,
        };
      }

      lastError = error;

      // Don't retry on last attempt
      if (attempt === retries) {
        trackNavigationEvent('loader_error', {
          duration: Date.now() - startTime,
          attempt,
          error: error.message,
        });

        return {
          data: null,
          error,
          aborted: false,
          duration: Date.now() - startTime,
        };
      }

      // Exponential backoff
      const backoff = Math.min(1000 * Math.pow(2, attempt), 5000);
      await sleep(backoff, signal);
    }
  }

  return {
    data: null,
    error: lastError || new Error('Loader failed after retries'),
    aborted: false,
    duration: Date.now() - startTime,
  };
}

/**
 * Create abort-aware API fetcher
 */
export function createAbortAwareFetch<T>(
  url: string,
  init?: RequestInit
): (signal: AbortSignal) => Promise<T> {
  return async (signal: AbortSignal): Promise<T> => {
    const response = await fetch(url, {
      ...init,
      signal,
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    return response.json();
  };
}

/**
 * Evidence hydration loader
 */
export async function loadEvidence(
  testId: string,
  options: LoaderOptions
): Promise<LoaderResult<any>> {
  const loader = createAbortAwareFetch(`/api/citations/test/${testId}/evidence`);

  return createAbortAwareLoader(loader, options);
}

/**
 * Audit data loader
 */
export async function loadAudit(
  auditId: string,
  options: LoaderOptions
): Promise<LoaderResult<any>> {
  const loader = createAbortAwareFetch(`/api/audits/${auditId}`);

  return createAbortAwareLoader(loader, options);
}

/**
 * Citation test loader
 */
export async function loadCitationTest(
  testId: string,
  options: LoaderOptions
): Promise<LoaderResult<any>> {
  const loader = createAbortAwareFetch(`/api/citations/test/${testId}`);

  return createAbortAwareLoader(loader, options);
}

/**
 * Site crawl loader
 */
export async function loadSiteCrawl(
  crawlId: string,
  options: LoaderOptions
): Promise<LoaderResult<any>> {
  const loader = createAbortAwareFetch(`/api/seo/crawl/${crawlId}`);

  return createAbortAwareLoader(loader, options);
}

/**
 * Streaming AI response loader
 * Handles SSE or streaming JSON with abort support
 */
export async function createStreamingLoader<T>(
  url: string,
  options: LoaderOptions & {
    onChunk?: (chunk: any) => void;
  }
): Promise<LoaderResult<T>> {
  const { signal, onChunk } = options;
  const startTime = Date.now();

  try {
    const response = await fetch(url, { signal });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    if (!response.body) {
      throw new Error('Response body is null');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const chunks: any[] = [];

    // Read stream
    while (true) {
      // Check abort signal
      if (signal.aborted) {
        reader.cancel();
        trackNavigationEvent('loader_aborted', {
          duration: Date.now() - startTime,
          chunksReceived: chunks.length,
        });

        return {
          data: null,
          error: new Error('Stream aborted'),
          aborted: true,
          duration: Date.now() - startTime,
        };
      }

      const { done, value } = await reader.read();

      if (done) break;

      buffer += decoder.decode(value, { stream: true });

      // Process complete JSON chunks
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (!line.trim()) continue;

        try {
          const chunk = JSON.parse(line);
          chunks.push(chunk);

          if (onChunk) {
            onChunk(chunk);
          }
        } catch {
          // Skip malformed chunks
        }
      }
    }

    trackNavigationEvent('loader_success', {
      duration: Date.now() - startTime,
      chunksReceived: chunks.length,
    });

    return {
      data: chunks as T,
      error: null,
      aborted: false,
      duration: Date.now() - startTime,
    };
  } catch (error: any) {
    if (signal.aborted || error.name === 'AbortError') {
      trackNavigationEvent('loader_aborted', {
        duration: Date.now() - startTime,
      });

      return {
        data: null,
        error: new Error('Stream aborted'),
        aborted: true,
        duration: Date.now() - startTime,
      };
    }

    trackNavigationEvent('loader_error', {
      duration: Date.now() - startTime,
      error: error.message,
    });

    return {
      data: null,
      error,
      aborted: false,
      duration: Date.now() - startTime,
    };
  }
}

/**
 * Parallel loader with automatic cancellation
 * Loads multiple resources in parallel, cancels all on navigation
 */
export async function loadParallel<T extends Record<string, any>>(
  loaders: {
    [K in keyof T]: (signal: AbortSignal) => Promise<T[K]>;
  },
  options: LoaderOptions
): Promise<LoaderResult<T>> {
  const startTime = Date.now();
  const { signal } = options;

  try {
    const entries = Object.entries(loaders) as Array<
      [keyof T, (signal: AbortSignal) => Promise<any>]
    >;

    const promises = entries.map(async ([key, loader]) => {
      const data = await loader(signal);
      return [key, data] as const;
    });

    const results = await Promise.all(promises);

    const data = Object.fromEntries(results) as T;

    trackNavigationEvent('loader_success', {
      duration: Date.now() - startTime,
      loadersCount: entries.length,
    });

    return {
      data,
      error: null,
      aborted: false,
      duration: Date.now() - startTime,
    };
  } catch (error: any) {
    if (signal.aborted || error.name === 'AbortError') {
      trackNavigationEvent('loader_aborted', {
        duration: Date.now() - startTime,
      });

      return {
        data: null,
        error: new Error('Parallel load aborted'),
        aborted: true,
        duration: Date.now() - startTime,
      };
    }

    trackNavigationEvent('loader_error', {
      duration: Date.now() - startTime,
      error: error.message,
    });

    return {
      data: null,
      error,
      aborted: false,
      duration: Date.now() - startTime,
    };
  }
}

// Utility functions

function createCombinedSignal(signals: AbortSignal[]): AbortSignal {
  const controller = new AbortController();

  for (const signal of signals) {
    if (signal.aborted) {
      controller.abort();
      break;
    }

    signal.addEventListener('abort', () => {
      controller.abort();
    });
  }

  return controller.signal;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(resolve, ms);

    signal?.addEventListener('abort', () => {
      clearTimeout(timeout);
      reject(new Error('Sleep aborted'));
    });
  });
}

/**
 * useAbortAwareLoader Hook
 *
 * React hook for abort-aware data loading
 * Automatically cancels on component unmount or navigation
 */

import { useEffect, useRef, useState, useCallback } from 'react';
import {
  createAbortAwareLoader,
  type LoaderOptions,
  type LoaderResult,
} from '../loaders/abortAwareLoaders.js';

export interface UseLoaderState<T> {
  data: T | null;
  error: Error | null;
  loading: boolean;
  aborted: boolean;
  reload: () => void;
}

export function useAbortAwareLoader<T>(
  loaderFn: (signal: AbortSignal) => Promise<T>,
  options?: Partial<LoaderOptions>
): UseLoaderState<T> {
  const [state, setState] = useState<Omit<UseLoaderState<T>, 'reload'>>({
    data: null,
    error: null,
    loading: true,
    aborted: false,
  });

  const abortControllerRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  const load = useCallback(async () => {
    // Cancel previous request
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }

    // Create new abort controller
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setState({
      data: null,
      error: null,
      loading: true,
      aborted: false,
    });

    const result = await createAbortAwareLoader(loaderFn, {
      signal: controller.signal,
      ...options,
    });

    // Only update state if still mounted
    if (mountedRef.current && !controller.signal.aborted) {
      setState({
        data: result.data,
        error: result.error,
        loading: false,
        aborted: result.aborted,
      });
    }
  }, [loaderFn, options]);

  // Load on mount
  useEffect(() => {
    void load();

    return () => {
      mountedRef.current = false;
      // Abort on unmount or navigation
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, [load]);

  return {
    ...state,
    reload: load,
  };
}

/**
 * Hook for streaming data with abort support
 */
export function useStreamingLoader<T>(
  url: string,
  options?: {
    onChunk?: (chunk: any) => void;
    enabled?: boolean;
  }
): UseLoaderState<T[]> {
  const [state, setState] = useState<Omit<UseLoaderState<T[]>, 'reload'>>({
    data: null,
    error: null,
    loading: true,
    aborted: false,
  });

  const [chunks, setChunks] = useState<T[]>([]);
  const abortControllerRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  const load = useCallback(async () => {
    if (options?.enabled === false) return;

    // Cancel previous request
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }

    // Create new abort controller
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setState({
      data: null,
      error: null,
      loading: true,
      aborted: false,
    });

    setChunks([]);

    try {
      const response = await fetch(url, { signal: controller.signal });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      if (!response.body) {
        throw new Error('Response body is null');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        if (controller.signal.aborted) {
          reader.cancel();
          break;
        }

        const { done, value } = await reader.read();

        if (done) break;

        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (!line.trim()) continue;

          try {
            const chunk = JSON.parse(line) as T;

            if (mountedRef.current) {
              setChunks((prev) => [...prev, chunk]);
              options?.onChunk?.(chunk);
            }
          } catch {
            // Skip malformed chunks
          }
        }
      }

      if (mountedRef.current && !controller.signal.aborted) {
        setState({
          data: chunks,
          error: null,
          loading: false,
          aborted: false,
        });
      }
    } catch (error: any) {
      if (mountedRef.current && !controller.signal.aborted) {
        setState({
          data: null,
          error,
          loading: false,
          aborted: error.name === 'AbortError',
        });
      }
    }
  }, [url, options?.enabled, options?.onChunk]);

  useEffect(() => {
    void load();

    return () => {
      mountedRef.current = false;
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, [load]);

  return {
    data: chunks.length > 0 ? chunks : state.data,
    error: state.error,
    loading: state.loading,
    aborted: state.aborted,
    reload: load,
  };
}

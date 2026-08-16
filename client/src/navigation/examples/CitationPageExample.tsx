/**
 * Example: Citation Test Page with Navigation API
 *
 * Demonstrates:
 * - Abort-aware data loading
 * - Navigation state management
 * - Streaming AI responses with cancellation
 * - View transitions
 */

import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useAbortAwareLoader, useStreamingLoader } from '../../hooks/useAbortAwareLoader.js';
import { useNavigation } from '../../hooks/useNavigation.js';
import { updateNavigationState } from '../index.js';

export function CitationTestPage() {
  const { testId } = useParams<{ testId: string }>();
  const { navigate, state: navState } = useNavigation();

  // Load citation test with automatic abort on navigation
  const {
    data: citationTest,
    loading: testLoading,
    error: testError,
    reload: reloadTest,
  } = useAbortAwareLoader(
    async (signal) => {
      const response = await fetch(`/api/citations/test/${testId}`, { signal });
      if (!response.ok) throw new Error('Failed to load citation test');
      return response.json();
    }
  );

  // Load evidence with automatic abort
  const {
    data: evidence,
    loading: evidenceLoading,
    error: evidenceError,
  } = useAbortAwareLoader(
    async (signal) => {
      const response = await fetch(`/api/citations/test/${testId}/evidence`, {
        signal,
      });
      if (!response.ok) throw new Error('Failed to load evidence');
      return response.json();
    }
  );

  // Stream AI analysis with automatic abort
  const [aiChunks, setAiChunks] = useState<any[]>([]);
  const { data: streamData, loading: streamLoading } = useStreamingLoader(
    `/api/citations/test/${testId}/ai-stream`,
    {
      enabled: !!citationTest,
      onChunk: (chunk) => {
        setAiChunks((prev) => [...prev, chunk]);
      },
    }
  );

  // Store citation context in navigation state
  useEffect(() => {
    if (citationTest) {
      updateNavigationState({
        citationTestId: testId,
        citationUrl: citationTest.url,
        evidenceSession: `session-${Date.now()}`,
      });
    }
  }, [citationTest, testId]);

  // Handle navigation
  const handleViewEvidence = (evidenceId: string) => {
    navigate(`/citations/evidence/${evidenceId}`, {
      state: {
        fromTest: testId,
        timestamp: Date.now(),
      },
    });
  };

  if (testLoading) {
    return (
      <div className="loading-state">
        <div className="spinner" />
        <p>Loading citation test...</p>
      </div>
    );
  }

  if (testError) {
    return (
      <div className="error-state">
        <h2>Failed to load citation test</h2>
        <p>{testError.message}</p>
        <button onClick={reloadTest}>Retry</button>
      </div>
    );
  }

  return (
    <div className="citation-test-page">
      <header>
        <h1>Citation Test: {citationTest?.url}</h1>
        <div className="metadata">
          <span>Test ID: {testId}</span>
          <span>Queries: {citationTest?.queries?.length || 0}</span>
        </div>
      </header>

      {/* AI Analysis Stream */}
      <section className="ai-analysis">
        <h2>AI Analysis</h2>
        {streamLoading && <div className="spinner-inline" />}
        <div className="ai-chunks">
          {aiChunks.map((chunk, i) => (
            <div key={i} className="ai-chunk">
              {chunk.text}
            </div>
          ))}
        </div>
      </section>

      {/* Evidence List */}
      <section className="evidence-list">
        <h2>Evidence</h2>
        {evidenceLoading && <div className="spinner-inline" />}
        {evidenceError && <div className="error">{evidenceError.message}</div>}
        {evidence?.map((item: any) => (
          <div key={item.id} className="evidence-item">
            <h3>{item.query}</h3>
            <p>Cited: {item.cited ? 'Yes' : 'No'}</p>
            <button onClick={() => handleViewEvidence(item.id)}>
              View Details
            </button>
          </div>
        ))}
      </section>

      {/* Navigation State Debug (dev only) */}
      {import.meta.env.DEV && (
        <details className="dev-debug">
          <summary>Navigation State</summary>
          <pre>{JSON.stringify(navState, null, 2)}</pre>
        </details>
      )}
    </div>
  );
}

/**
 * Register route handler (in app initialization)
 */
import { registerRoute } from '../index.js';
import { loadCitationTest, loadEvidence } from '../../loaders/index.js';

export function registerCitationRoutes() {
  // Register route handler with abort support
  registerRoute('/citations/test/:id', async ({ url, signal }: { url: URL; signal: AbortSignal }) => {
    const testId = url.pathname.split('/').pop();
    if (!testId) return;

    // Preload citation test and evidence in parallel
    const [testResult, evidenceResult] = await Promise.all([
      loadCitationTest(testId, { signal }),
      loadEvidence(testId, { signal }),
    ]);

    if (testResult.aborted || evidenceResult.aborted) {
      console.log('Citation route aborted - user navigated away');
      return;
    }

    // Both resources loaded - React will render the component
    console.log('Citation data preloaded successfully');
  });
}

/**
 * Real-time Analysis Service , NO-OP shim (Supabase Realtime removed).
 *
 * Live pipeline/audit progress is delivered through the server-sent-events
 * timeline stream (useCiteLedgerStream / AnalyzePage's openTimelineStream) and
 * the queue progress SSE , not Supabase Realtime. This module keeps its public
 * types and the `realtimeAnalysis.subscribeToRun(...)` contract so existing
 * hooks compile and run, but it no longer opens any Supabase channel.
 */

export interface PipelineStage {
  name: 'fetch' | 'parse' | 'entities' | 'score' | 'cache';
  status: 'pending' | 'running' | 'complete' | 'failed';
  duration?: number;
  startedAt?: string;
  completedAt?: string;
  error?: string;
}

export interface PartialAnalysis {
  entities?: Array<{
    id: string;
    value: string;
    type: string;
    confidence: number;
    context?: string;
  }>;
  citations?: Array<{
    source: string;
    mention: string;
    frequency: number;
  }>;
  score?: number;
  visibility?: number;
}

export interface PipelineState {
  runId: string;
  url: string;
  status: 'queued' | 'analyzing' | 'complete' | 'failed';
  stages: Record<string, PipelineStage>;
  partial: PartialAnalysis;
  timestamp: string;
  executionClass?: 'observer' | 'starter' | 'alignment' | 'signal';
  modelCount?: number;
  tripleCheck?: boolean;
}

export interface PipelineEvent {
  type: 'stage' | 'partial' | 'complete' | 'error';
  stage?: PipelineStage;
  data?: unknown;
  timestamp: string;
}

type PipelineListener = (event: PipelineEvent, state: PipelineState) => void;

class RealtimeAnalysisService {
  /**
   * No-op. Returns an unsubscribe function so callers' cleanup logic is safe.
   * Real progress is consumed via the SSE timeline stream.
   */
  subscribeToRun(
    _runId: string,
    _onUpdate: PipelineListener,
    _tier?: 'free' | 'starter' | 'alignment' | 'signal',
  ): () => void {
    return () => {
      /* no-op unsubscribe */
    };
  }

  getState(_runId: string): PipelineState | null {
    return null;
  }

  unsubscribeRun(_runId: string): void {
    /* no-op */
  }
}

export const realtimeAnalysis = new RealtimeAnalysisService();

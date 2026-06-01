/**
 * Pipeline state broadcaster — NO-OP (Supabase Realtime removed).
 *
 * This used to broadcast analysis stage updates to a Supabase Realtime channel.
 * The platform no longer uses Supabase. Live audit progress is delivered to the
 * client via the server-sent-events timeline stream
 * (/api/analyze/timeline/:id/stream) and the queue progress SSE, so this second
 * realtime channel is redundant. The functions are kept as no-ops to preserve the
 * existing auditWorker call sites without pulling in any realtime dependency.
 */

export async function broadcastStageUpdate(
  _runId: string,
  _jobStatus: string,
  _duration?: number,
  _error?: string,
): Promise<void> {
  /* no-op — progress is delivered via the SSE timeline stream */
}

export async function broadcastPartialResults(
  _runId: string,
  _partial: Record<string, unknown>,
): Promise<void> {
  /* no-op */
}

export async function broadcastAnalysisComplete(_runId: string, _final: unknown): Promise<void> {
  /* no-op */
}

export async function broadcastAnalysisError(_runId: string, _error: string): Promise<void> {
  /* no-op */
}

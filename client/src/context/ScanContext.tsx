/**
 * ScanContext.tsx
 *
 * Single source of truth for the scan surface.
 * Provides state + dispatch to every component in the scan tree.
 *
 * SSE events are never committed directly to the reducer.
 * All ingestion routes through ScanEngine:
 *   SSE → engine.ingest() → EventBus → Sequencer → commitToReducer → reducer
 *
 * This eliminates:
 *   - race conditions from out-of-order network events
 *   - duplicate commits during burst SSE delivery
 *   - UI desync from concurrent async writes
 */

import { createContext, useContext, useReducer, useRef, useCallback } from 'react';
import type { ReactNode } from 'react';
import { scanReducer } from '../machines/scanMachine.js';
import type {
  AppState,
  Action,
  ScanResult,
  LayerScores,
  ScanStage,
  DiscoveryAnswers,
} from '../machines/scanMachine.js';
import { ScanEngine } from '../services/scanEngine.js';
import { API_URL } from '../config.js';
import { isLikelyPublicUrl, normalizePublicUrlInput } from '../utils/targetKey.js';
import type {
  CiteEntry,
  EntityRef,
  ScanSummary,
  PipelineScanStage,
  ScanEvent,
  CausalityGraph,
} from '@aivis/shared-types';
import { useDebugStore } from '../stores/debugStore.js';

const PIPELINE_STAGE_MAP: Record<PipelineScanStage, ScanStage | null> = {
  ingesting: 'ingesting',
  chunking: 'chunking',
  chunked: 'chunking',
  embedding: 'embedding',
  entity_resolving: 'entity_resolving',
  entity_resolved: 'entity_resolving',
  claim_writing: 'entity_resolving',
  edge_building: 'edge_building',
  edge_generation: 'edge_building',
  scoring: 'scoring',
  complete: null,
  ingestion_complete: null,
  ingestion_failed: null,
  error: null,
};

function mapLegacyEventToStage(type: string): ScanStage | null {
  switch (type) {
    case 'SCAN_STARTED':
    case 'HTML_FETCHED':
      return 'ingesting';
    case 'DOM_PARSED':
      return 'chunking';
    case 'CITE_FOUND':
    case 'cite:add':
      return 'embedding';
    case 'ENTITY_EXTRACTED':
      return 'entity_resolving';
    case 'INTERPRETATION':
    case 'issue:add':
    case 'fix:add':
      return 'edge_building';
    case 'SCORE_UPDATED':
    case 'score:update':
      return 'scoring';
    default:
      return null;
  }
}

// ── Context shape ─────────────────────────────────────────────────────────────

interface ScanContextValue {
  state: AppState;
  dispatch: React.Dispatch<Action>;
  /** Validates the URL and enters the DISCOVERY phase (pre-scan questions). */
  beginDiscovery: (rawUrl: string) => void;
  startScan: (rawUrl: string, discovery?: DiscoveryAnswers) => void;
  reset: () => void;
}

const ScanContext = createContext<ScanContextValue | null>(null);

// ── Provider ──────────────────────────────────────────────────────────────────

export function ScanProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(scanReducer, { phase: 'IDLE' });

  // Lazy-init the engine once; dispatch is stable across renders
  const engineRef = useRef<ScanEngine | null>(null);
  function getEngine(): ScanEngine {
    if (!engineRef.current) engineRef.current = new ScanEngine(dispatch);
    return engineRef.current;
  }

  // EventSource handle
  const esRef = useRef<EventSource | null>(null);
  const pendingFramesRef = useRef<string[]>([]);
  const drainScheduledRef = useRef(false);

  // Per-scan UUID, isolates multi-scan sessions in the engine
  const scanIdRef = useRef<string>('');

  /**
   * Synchronous accumulation ref, updated directly in the SSE handler
   * before ingest, so the final ScanResult always reflects complete state
   * regardless of React's batched render cycle.
   */
  const accumulatedRef = useRef<{
    cites: CiteEntry[];
    entities: EntityRef[];
    scores: Partial<LayerScores>;
    scoreRefs: Partial<Record<keyof LayerScores, string[]>>;
    timeline: Array<{
      stage: ScanStage;
      timestamp: number;
      progress?: number;
      sourceType?: string;
    }>;
  }>({ cites: [], entities: [], scores: {}, scoreRefs: {}, timeline: [] });

  /**
   * Schedule a non-blocking flush via requestIdleCallback (with setTimeout
   * fallback for environments that don't support rIC, e.g. older Safari).
   * Natural micro-batching: the first idle tick drains everything accumulated
   * since the last flush; subsequent ticks for the same burst are no-ops.
   */
  const scheduleFlush = useCallback((scanId: string) => {
    const flush = () => getEngine().flush(scanId);
    if (typeof requestIdleCallback !== 'undefined') {
      requestIdleCallback(flush);
    } else {
      setTimeout(flush, 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const beginDiscovery = useCallback((rawUrl: string) => {
    const url = normalizePublicUrlInput(rawUrl.trim());
    if (!url || !isLikelyPublicUrl(url)) {
      dispatch({
        type: 'SET_ERROR',
        message: 'Enter a valid public website URL (for example: https://example.com).',
      });
      return;
    }
    dispatch({ type: 'BEGIN_DISCOVERY', url });
  }, []);

  const startScan = useCallback(
    (rawUrl: string, discovery?: DiscoveryAnswers) => {
      const url = normalizePublicUrlInput(rawUrl.trim());
      if (!url || !isLikelyPublicUrl(url)) {
        dispatch({
          type: 'SET_ERROR',
          message: 'Enter a valid public website URL (for example: https://example.com).',
        });
        return;
      }

      // Tear down any in-flight stream
      if (esRef.current) {
        esRef.current.close();
        esRef.current = null;
      }
      pendingFramesRef.current = [];
      drainScheduledRef.current = false;

      // New scan session, assign fresh UUID and reset engine + accumulator
      const scanId = crypto.randomUUID();
      scanIdRef.current = scanId;
      const sid = scanId;
      getEngine().reset(scanId);
      accumulatedRef.current = { cites: [], entities: [], scores: {}, scoreRefs: {}, timeline: [] };

      // Shadow-projection: tell the debug store which scan is active
      const debugTap = useDebugStore.getState();
      debugTap.setScanId(scanId);

      dispatch({ type: 'START_SCAN', url });

      // Discovery answers travel with the scan request so the server can
      // record them as verification context (intent + competitor hint).
      const discoveryParams = (() => {
        if (!discovery) return '';
        const parts: string[] = [];
        if (discovery.intent && discovery.intent !== 'not_sure') {
          parts.push(`intent=${encodeURIComponent(discovery.intent)}`);
        }
        const competitor = discovery.competitor.trim().slice(0, 120);
        if (competitor) parts.push(`competitor=${encodeURIComponent(competitor)}`);
        return parts.length > 0 ? `&${parts.join('&')}` : '';
      })();

      const source = new EventSource(
        `${API_URL}/api/analyze/stream?url=${encodeURIComponent(url)}&scanId=${encodeURIComponent(scanId)}${discoveryParams}`
      );
      esRef.current = source;
      let terminalEventReceived = false;
      let receivedServerEvent = false;

      const closeStream = () => {
        source.close();
        if (esRef.current === source) {
          esRef.current = null;
        }
        pendingFramesRef.current = [];
        drainScheduledRef.current = false;
      };

      let sseSeq = 0;

      const processFrame = (frame: string) => {
        try {
          if (esRef.current !== source) return;

          const raw = JSON.parse(frame) as ScanEvent & { [key: string]: unknown };
          const engine = getEngine();
          const tap = useDebugStore.getState();
          const currentSeq = ++sseSeq;

          if (raw.type === 'scan:progress') {
            const mapped = PIPELINE_STAGE_MAP[raw.stage];
            if (mapped) {
              accumulatedRef.current.timeline.push({
                stage: mapped,
                timestamp: new Date().getTime(),
                progress: Math.max(0, Math.min(1, Number(raw.percent || 0) / 100)),
                sourceType: raw.type,
              });
              engine.ingest(sid, {
                type: 'STAGE_UPDATE',
                stage: mapped,
                progress: Math.max(0, Math.min(1, Number(raw.percent || 0) / 100)),
                data: { step: raw.step, percent: raw.percent },
                sourceType: raw.type,
              });
              tap.tapEvent(raw, sid, currentSeq);
              scheduleFlush(sid);
            }
            return;
          }

          if (raw.type === 'PIPELINE_STAGE') {
            const mapped = PIPELINE_STAGE_MAP[raw.stage];
            if (mapped) {
              accumulatedRef.current.timeline.push({
                stage: mapped,
                timestamp: new Date().getTime(),
                progress: raw.progress,
                sourceType: raw.type,
              });
              engine.ingest(sid, {
                type: 'STAGE_UPDATE',
                stage: mapped,
                progress: raw.progress,
                data: raw.payload,
                sourceType: raw.type,
              });
              tap.tapEvent(raw, sid, currentSeq);
              scheduleFlush(sid);
            }
            return;
          }

          const legacyStage = mapLegacyEventToStage(raw.type);
          if (legacyStage) {
            const progressByType: Record<string, number> = {
              SCAN_STARTED: 0.1,
              HTML_FETCHED: 1,
              DOM_PARSED: 1,
              CITE_FOUND: 0.65,
              'cite:add': 0.65,
              ENTITY_EXTRACTED: 0.75,
              INTERPRETATION: 0.9,
              'issue:add': 0.9,
              'fix:add': 0.9,
              SCORE_UPDATED: 1,
              'score:update': 1,
            };
            accumulatedRef.current.timeline.push({
              stage: legacyStage,
              timestamp: new Date().getTime(),
              progress: progressByType[raw.type],
              sourceType: raw.type,
            });
            engine.ingest(sid, {
              type: 'STAGE_UPDATE',
              stage: legacyStage,
              progress: progressByType[raw.type],
              sourceType: raw.type,
            });
          }

          switch (raw.type) {
            case 'SCAN_STARTED':
            case 'HTML_FETCHED':
            case 'DOM_PARSED':
              tap.tapEvent(raw, sid, currentSeq);
              break;

            // ── Cite accumulation ───────────────────────────────────────────────
            case 'CITE_FOUND': {
              const cite = raw.cite as CiteEntry;
              accumulatedRef.current.cites.push(cite); // sync, always accurate
              engine.ingest(sid, { type: 'CITE_FOUND', cite });
              tap.tapEvent(raw, sid, currentSeq);
              break;
            }

            case 'cite:add': {
              const cite = raw.cite as CiteEntry;
              accumulatedRef.current.cites.push(cite); // sync, always accurate
              engine.ingest(sid, { type: 'CITE_FOUND', cite });
              tap.tapEvent(raw, sid, currentSeq);
              break;
            }

            // ── Entity accumulation ─────────────────────────────────────────────
            case 'ENTITY_EXTRACTED': {
              const entity = raw.entity as EntityRef;
              accumulatedRef.current.entities.push(entity); // sync, always accurate
              engine.ingest(sid, { type: 'ENTITY_FOUND', entity });
              tap.tapEvent(raw, sid, currentSeq);
              break;
            }

            case 'INTERPRETATION':
              tap.tapEvent(raw, sid, currentSeq);
              break;

            // ── Score accumulation ──────────────────────────────────────────────
            case 'SCORE_UPDATED': {
              const layer = raw.layer as keyof LayerScores;
              const value = raw.value as number;
              accumulatedRef.current.scores[layer] = value; // sync, always accurate
              const fallbackRefs = accumulatedRef.current.cites
                .map((cite) => cite.id)
                .filter(Boolean);
              if (fallbackRefs.length > 0) {
                accumulatedRef.current.scoreRefs[layer] = fallbackRefs;
              }
              engine.ingest(sid, { type: 'SCORE_UPDATE', layer, value });
              tap.tapEvent(raw, sid, currentSeq);
              break;
            }

            case 'score:update': {
              const layer = raw.layer as keyof LayerScores;
              const value = raw.value as number;
              accumulatedRef.current.scores[layer] = value;

              const refsPayload = raw.refs as
                | { crawl?: string[]; semantic?: string[]; authority?: string[] }
                | undefined;
              const directRefs = Array.isArray(raw.citeRefs)
                ? raw.citeRefs.filter((ref) => typeof ref === 'string')
                : [];
              const layeredRefs =
                refsPayload && Array.isArray(refsPayload[layer])
                  ? (refsPayload[layer] as string[]).filter((ref) => typeof ref === 'string')
                  : [];
              const resolvedRefs = layeredRefs.length > 0 ? layeredRefs : directRefs;

              if (resolvedRefs.length > 0) {
                accumulatedRef.current.scoreRefs[layer] = resolvedRefs;
              }

              engine.ingest(sid, { type: 'SCORE_UPDATE', layer, value });
              tap.tapEvent(raw, sid, currentSeq);
              break;
            }

            case 'issue:add':
            case 'fix:add':
              tap.tapEvent(raw, sid, currentSeq);
              break;

            // ── Completion ──────────────────────────────────────────────────────
            case 'SCAN_COMPLETED': {
              terminalEventReceived = true;
              const s = raw.summary as ScanSummary & {
                cite_count: number;
                entity_count: number;
                processing_ms: number;
              };
              const acc = accumulatedRef.current;

              // If score events arrived without refs, recover lineage from streamed cites.
              const fallbackRefs = acc.cites
                .map((cite) => cite.id)
                .filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
              if (fallbackRefs.length > 0) {
                (['crawl', 'semantic', 'authority'] as const).forEach((layer) => {
                  const refs = acc.scoreRefs[layer];
                  if (!Array.isArray(refs) || refs.length === 0) {
                    acc.scoreRefs[layer] = fallbackRefs;
                  }
                });
              }

              const summaryLayerScores =
                s.layer_scores && typeof s.layer_scores === 'object'
                  ? {
                      crawl:
                        typeof s.layer_scores.crawl === 'number' &&
                        Number.isFinite(s.layer_scores.crawl)
                          ? s.layer_scores.crawl
                          : undefined,
                      semantic:
                        typeof s.layer_scores.semantic === 'number' &&
                        Number.isFinite(s.layer_scores.semantic)
                          ? s.layer_scores.semantic
                          : undefined,
                      authority:
                        typeof s.layer_scores.authority === 'number' &&
                        Number.isFinite(s.layer_scores.authority)
                          ? s.layer_scores.authority
                          : undefined,
                    }
                  : undefined;

              const summaryFallbackScore =
                typeof s.score === 'number' && Number.isFinite(s.score) ? s.score : 50;
              (['crawl', 'semantic', 'authority'] as const).forEach((layer) => {
                if (typeof acc.scores[layer] !== 'number') {
                  const layerScore = summaryLayerScores?.[layer];
                  acc.scores[layer] =
                    typeof layerScore === 'number' ? layerScore : summaryFallbackScore;
                }
              });

              // Build final result from server summary + synchronously-accumulated data
              const result: ScanResult = {
                url: s.url,
                score: s.score,
                status_line: s.status_line,
                findings: s.findings,
                recommendation: s.recommendation,
                hard_blockers: s.hard_blockers,
                scanned_at: s.scanned_at,
                cite_count: s.cite_count,
                entity_count: s.entity_count,
                processing_ms: s.processing_ms,
                cites: [...acc.cites],
                entities: [...acc.entities],
                scores: {
                  crawl: acc.scores.crawl as number,
                  semantic: acc.scores.semantic as number,
                  authority: acc.scores.authority as number,
                },
                timeline: acc.timeline,
                causality_graph: s.causality_graph as CausalityGraph | undefined,
                grounded_summary: s.grounded_summary,
                grounded_findings: s.grounded_findings,
                grounding_validation: s.grounding_validation,
              };
              engine.ingest(sid, {
                type: 'STAGE_UPDATE',
                stage: 'scoring',
                progress: 1,
                sourceType: raw.type,
              });
              engine.flush(sid);
              tap.tapEvent(raw, sid, currentSeq);
              closeStream();
              engine.ingest(sid, { type: 'SCAN_COMPLETE', result });
              engine.flush(sid);
              return; // skip scheduleFlush below, already flushed
            }

            // ── Error ───────────────────────────────────────────────────────────
            case 'ERROR': {
              terminalEventReceived = true;
              const rawMessage = (raw.message as string) || 'Scan failed.';
              const friendlyMessage =
                rawMessage.toLowerCase().includes('provider-incomplete') ||
                rawMessage
                  .toLowerCase()
                  .includes(
                    'strict production mode rejected provider-incomplete deterministic output'
                  )
                  ? 'Provider-backed scoring did not return a complete result. We saved the crawl evidence and deterministic checks. You can retry scoring or view the partial audit.'
                  : rawMessage;
              engine.ingest(sid, {
                type: 'SCAN_ERROR',
                message: friendlyMessage,
              });
              tap.tapEvent(raw, sid, currentSeq);
              engine.flush(sid);
              closeStream();
              return; // skip scheduleFlush below, already flushed
            }
          }

          // Batch-flush via idle scheduling for all non-terminal events
          scheduleFlush(sid);
        } catch {
          // ignore malformed SSE frames
        }
      };

      const scheduleDrain = () => {
        if (drainScheduledRef.current) return;
        drainScheduledRef.current = true;
        setTimeout(drainFrames, 0);
      };

      const drainFrames = () => {
        drainScheduledRef.current = false;
        if (esRef.current !== source) return;

        const queue = pendingFramesRef.current;
        const start = performance.now();

        while (queue.length > 0) {
          const frame = queue.shift();
          if (!frame) continue;
          processFrame(frame);
          // Keep each drain short to avoid long main-thread tasks.
          if (performance.now() - start > 8) break;
        }

        if (queue.length > 0) {
          scheduleDrain();
        }
      };

      source.onmessage = (evt) => {
        if (esRef.current !== source) return;
        receivedServerEvent = true;

        // Peek synchronously for terminal events BEFORE queuing for async drain.
        // Without this, onerror (which fires synchronously when the server closes
        // the stream) races against the rAF drain and incorrectly triggers
        // "Connection lost" even on a clean SCAN_COMPLETED / ERROR close.
        try {
          const peeked = JSON.parse(evt.data) as { type?: string };
          if (peeked?.type === 'SCAN_COMPLETED' || peeked?.type === 'ERROR') {
            terminalEventReceived = true;
            processFrame(evt.data);
            return;
          }
        } catch {
          /* ignore malformed frames */
        }

        pendingFramesRef.current.push(evt.data);
        scheduleDrain();
      };

      source.onerror = () => {
        // EventSource fires onerror when the server closes the stream.
        // If a terminal event has already been processed, this is expected.
        if (terminalEventReceived) {
          closeStream();
          return;
        }

        if (esRef.current === source) {
          const engine = getEngine();
          const startupFailureMessage =
            'Scan could not start. Verify a public URL (for example: https://example.com) and try again.';
          engine.ingest(sid, {
            type: 'SCAN_ERROR',
            message: receivedServerEvent
              ? 'Connection lost. Check your network and try again.'
              : startupFailureMessage,
          });
          engine.flush(sid);
          closeStream();
        }
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    },
    [scheduleFlush]
  );

  const reset = useCallback(() => {
    if (esRef.current) {
      esRef.current.close();
      esRef.current = null;
    }
    const sid = scanIdRef.current;
    if (sid) getEngine().reset(sid);
    dispatch({ type: 'RESET' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <ScanContext.Provider value={{ state, dispatch, beginDiscovery, startScan, reset }}>
      {children}
    </ScanContext.Provider>
  );
}

// ── Hook ──────────────────────────────────────────────────────────────────────

export function useScan(): ScanContextValue {
  const ctx = useContext(ScanContext);
  if (!ctx) throw new Error('useScan must be used within ScanProvider');
  return ctx;
}

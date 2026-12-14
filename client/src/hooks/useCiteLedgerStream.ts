/**
 * useCiteLedgerStream - SSE hook for real-time streaming
 *
 * Connects to backend timeline SSE endpoint and populates store.
 * Enforces ledger-first contract: validates all messages before store update.
 */

import { useEffect, useRef, useCallback } from 'react';
import { useCiteLedgerStore } from '../store/citeLedgerStore.js';
import { API_URL } from '../config.js';
import type { CiteEntry, ScanEvent } from '@aivis/shared-types';

type StreamMessage =
  | ScanEvent
  | {
      type:
        | 'cite:add'
        | 'score:update'
        | 'issue:add'
        | 'fix:add'
        | 'scan:progress'
        | 'error'
        | 'complete';
      payload?: unknown;
    };

interface TimelineEventFrame {
  seq: number;
  event: StreamMessage;
  createdAt?: string;
}

interface TimelineFrame {
  success: boolean;
  scanId: string;
  count: number;
  events: TimelineEventFrame[];
}

export function useCiteLedgerStream(auditId: string | null) {
  const sourceRef = useRef<EventSource | null>(null);
  const reconnectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectAttemptsRef = useRef(0);
  const MAX_RECONNECT_ATTEMPTS = 5;
  const RECONNECT_DELAY = 3000;

  // Store actions
  const addCite = useCiteLedgerStore((s) => s.addCite);
  const setScoreRefs = useCiteLedgerStore((s) => s.setScoreRefs);
  const setScores = useCiteLedgerStore((s) => s.setScores);
  const addIssue = useCiteLedgerStore((s) => s.addIssue);
  const addFix = useCiteLedgerStore((s) => s.addFix);
  const setStreaming = useCiteLedgerStore((s) => s.setStreaming);
  const recordTimelineEvent = useCiteLedgerStore((s) => s.recordTimelineEvent);

  /**
   * Validate cite entry structure
   */
  const validateCite = useCallback((cite: unknown): cite is CiteEntry => {
    const value = cite as Partial<CiteEntry> | null;
    const confidence =
      typeof value?.confidence_score === 'number'
        ? value.confidence_score
        : value?.reliability_score;
    return (
      !!value &&
      typeof value.id === 'string' &&
      typeof value.raw_evidence === 'string' &&
      typeof value.extracted_signal === 'string' &&
      typeof value.evidence_key === 'string' &&
      typeof value.source_html_hash === 'string' &&
      typeof confidence === 'number' &&
      confidence >= 0 &&
      confidence <= 1
    );
  }, []);

  /**
   * Handle incoming stream message
   */
  const processMessage = useCallback(
    (message: StreamMessage) => {
      if (!message.type) {
        console.warn('[CiteLedgerStream] Invalid message structure', message);
        return;
      }

      switch (message.type) {
        case 'cite:add': {
          const payload = 'cite' in message ? message.cite : message.payload;
          if (!validateCite(payload)) {
            console.warn('[CiteLedgerStream] Invalid cite entry', payload);
            return;
          }
          const normalizedCite: CiteEntry = {
            ...payload,
            source_type: payload.source_type || 'semantic',
            confidence_score: payload.confidence_score ?? payload.reliability_score,
            confidence: payload.confidence ?? payload.confidence_score ?? payload.reliability_score,
          };
          addCite(normalizedCite);
          recordTimelineEvent({
            timestamp: new Date().getTime(),
            event: 'cite:add',
            citeHash: normalizedCite.id,
          });
          break;
        }

        case 'score:update': {
          const scorePayload = (
            'payload' in message && message.payload ? message.payload : message
          ) as {
            layer?: 'crawl' | 'semantic' | 'authority';
            value?: number;
            refs?: { crawl?: string[]; semantic?: string[]; authority?: string[] };
            citeRefs?: string[];
          };

          const sharedRefs = Array.isArray(scorePayload.citeRefs) ? scorePayload.citeRefs : [];
          const refs = {
            crawl: Array.isArray(scorePayload.refs?.crawl) ? scorePayload.refs!.crawl : sharedRefs,
            semantic: Array.isArray(scorePayload.refs?.semantic)
              ? scorePayload.refs!.semantic
              : sharedRefs,
            authority: Array.isArray(scorePayload.refs?.authority)
              ? scorePayload.refs!.authority
              : sharedRefs,
          };

          if (
            refs.crawl.length === 0 ||
            refs.semantic.length === 0 ||
            refs.authority.length === 0
          ) {
            console.warn('[CiteLedgerStream] Rejected score:update without full cite refs', refs);
            return;
          }

          setScoreRefs('crawl', refs.crawl);
          setScoreRefs('semantic', refs.semantic);
          setScoreRefs('authority', refs.authority);

          const layer = scorePayload.layer;
          const value = typeof scorePayload.value === 'number' ? scorePayload.value : 0;
          const currentScores = useCiteLedgerStore.getState().scoresComputed;
          const nextScores = {
            ...currentScores,
            ...(layer === 'crawl' ? { crawl: value } : {}),
            ...(layer === 'semantic' ? { semantic: value } : {}),
            ...(layer === 'authority' ? { authority: value } : {}),
          };
          nextScores.visibility = Math.round(
            (nextScores.crawl + nextScores.semantic + nextScores.authority) / 3
          );
          setScores(nextScores);

          recordTimelineEvent({
            timestamp: new Date().getTime(),
            event: 'score:update',
            layer: layer || 'crawl',
          });
          break;
        }

        case 'issue:add': {
          const issue = ('issue' in message ? message.issue : message.payload) as any;
          if (!Array.isArray(issue?.citeRefs) || issue.citeRefs.length === 0) {
            console.warn('[CiteLedgerStream] Rejected issue without cite refs', issue?.id);
            return;
          }

          addIssue({
            id: String(issue.id),
            fingerprint: String(issue.fingerprint || issue.id || ''),
            citeRefs: issue.citeRefs,
            severity: issue.severity || 'medium',
            category: issue.category || 'unknown',
          });

          recordTimelineEvent({
            timestamp: new Date().getTime(),
            event: 'issue:add',
          });
          break;
        }

        case 'fix:add': {
          const fix = ('fix' in message ? message.fix : message.payload) as any;
          if (!Array.isArray(fix?.citeRefs) || fix.citeRefs.length === 0) {
            console.warn('[CiteLedgerStream] Rejected fix without cite refs', fix?.id);
            return;
          }

          addFix({
            id: String(fix.id),
            fixArtifactId: typeof fix.fixArtifactId === 'string' ? fix.fixArtifactId : undefined,
            issueFingerprint:
              typeof fix.issueFingerprint === 'string' ? fix.issueFingerprint : undefined,
            citeRefs: fix.citeRefs,
            patchType: typeof fix.patchType === 'string' ? fix.patchType : undefined,
            patch: String(fix.patchContent || fix.patch || ''),
            patchContent: typeof fix.patchContent === 'string' ? fix.patchContent : undefined,
            targetPath: String(fix.targetPath || fix.targetUrl || ''),
            targetUrl: typeof fix.targetUrl === 'string' ? fix.targetUrl : undefined,
            prUrl: typeof fix.prUrl === 'string' ? fix.prUrl : undefined,
          });

          recordTimelineEvent({
            timestamp: new Date().getTime(),
            event: 'fix:add',
          });
          break;
        }

        case 'complete': {
          setStreaming(false);
          break;
        }

        case 'scan:progress': {
          break;
        }

        case 'error': {
          console.error('[CiteLedgerStream] Backend error:', message.payload);
          break;
        }

        default:
          console.warn('[CiteLedgerStream] Unknown message type', message.type);
      }
    },
    [
      addCite,
      setScoreRefs,
      setScores,
      addIssue,
      addFix,
      recordTimelineEvent,
      setStreaming,
      validateCite,
    ]
  );

  const handleTimelineFrame = useCallback(
    (event: MessageEvent) => {
      try {
        const frame = JSON.parse(event.data) as TimelineFrame;
        if (!Array.isArray(frame.events)) {
          console.warn('[CiteLedgerStream] Invalid timeline frame', frame);
          return;
        }

        for (const frameEvent of frame.events) {
          processMessage(frameEvent.event);
        }
      } catch (err) {
        console.error('[CiteLedgerStream] Parse error:', err);
      }
    },
    [processMessage]
  );

  /**
   * Reconnect with exponential backoff
   */
  const reconnect = useCallback(
    function reconnectInternal() {
      if (reconnectAttemptsRef.current >= MAX_RECONNECT_ATTEMPTS) {
        console.error('[CiteLedgerStream] Max reconnection attempts reached');
        setStreaming(false);
        return;
      }

      reconnectAttemptsRef.current++;
      const delay = RECONNECT_DELAY * Math.pow(2, reconnectAttemptsRef.current - 1);

      console.log(
        `[CiteLedgerStream] Reconnecting in ${delay}ms (attempt ${reconnectAttemptsRef.current}/${MAX_RECONNECT_ATTEMPTS})`
      );

      reconnectTimeoutRef.current = setTimeout(() => {
        if (!auditId) return;
        const sseUrl = `${API_URL}/api/analyze/timeline/${encodeURIComponent(auditId)}/stream`;

        sourceRef.current = new EventSource(sseUrl, { withCredentials: true });
        sourceRef.current.addEventListener('connected', () => {
          reconnectAttemptsRef.current = 0;
          setStreaming(true);
        });
        sourceRef.current.addEventListener('timeline', handleTimelineFrame as EventListener);
        sourceRef.current.addEventListener('complete', () => {
          setStreaming(false);
          sourceRef.current?.close();
          sourceRef.current = null;
        });
        sourceRef.current.onerror = reconnectInternal;
      }, delay);
    },
    [auditId, setStreaming, handleTimelineFrame]
  );

  /**
   * Setup SSE connection
   */
  useEffect(() => {
    if (!auditId) {
      if (sourceRef.current) {
        sourceRef.current.close();
        sourceRef.current = null;
      }
      return;
    }

    setStreaming(true);
    reconnectAttemptsRef.current = 0;

    const sseUrl = `${API_URL}/api/analyze/timeline/${encodeURIComponent(auditId)}/stream`;

    console.log('[CiteLedgerStream] Connecting to', sseUrl);

    sourceRef.current = new EventSource(sseUrl, { withCredentials: true });

    sourceRef.current.addEventListener('connected', () => {
      console.log('[CiteLedgerStream] Connected');
      reconnectAttemptsRef.current = 0;
    });

    sourceRef.current.addEventListener('timeline', handleTimelineFrame as EventListener);
    sourceRef.current.addEventListener('complete', () => {
      console.log('[CiteLedgerStream] Stream complete');
      setStreaming(false);
      sourceRef.current?.close();
      sourceRef.current = null;
    });

    sourceRef.current.onerror = (event) => {
      console.error('[CiteLedgerStream] SSE error:', event);
      reconnect();
    };

    return () => {
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
      if (sourceRef.current) {
        sourceRef.current.close();
        sourceRef.current = null;
      }
      setStreaming(false);
    };
  }, [auditId, handleTimelineFrame, setStreaming, reconnect]);

  return {
    isConnected: sourceRef.current?.readyState === EventSource.OPEN,
    reconnect,
  };
}

export default useCiteLedgerStream;

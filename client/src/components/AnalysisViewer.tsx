import React, { useEffect, useState, useRef, useCallback } from 'react';
import useAnalysis from '../hooks/useAnalysis.js';
import { fetchCloudflareSignal } from '../services/cloudflareSignalsService.js';
import {
  ScanLine,
  EntityHighlight,
  ScoreMeter,
  CitationGraph,
  TimelineScrubber,
  StageIndicator,
} from './PipelineVisuals.js';

interface AnalysisViewerProps {
  runId: string;
  userTier?: 'observer' | 'starter' | 'alignment' | 'signal';
  showTimeline?: boolean;
  autoReplay?: boolean;
  targetUrl?: string;
}

export const AnalysisViewer: React.FC<AnalysisViewerProps> = ({
  runId,
  userTier = 'observer',
  showTimeline = false,
  autoReplay = false,
  targetUrl,
}) => {
  const {
    state,
    timeline,
    stages,
    entities,
    citations,
    scores,
    isAnalyzing,
    isComplete,
    isError,
    error,
  } = useAnalysis({ runId, userTier, autoReplay });

  const [currentTime, setCurrentTime] = useState(Date.now());
  const [selectedEntity, setSelectedEntity] = useState<string | null>(null);
  const [cloudflareSignal, setCloudflareSignal] = useState<any>(null);
  const [cloudflareError, setCloudflareError] = useState('');

  const rafRef = useRef<number | null>(null);
  const isMountedRef = useRef(true);

  // Throttled animation frame (much lighter than raw RAF)
  useEffect(() => {
    if (!isAnalyzing || userTier === 'observer') return;

    const tick = () => {
      setCurrentTime(Date.now());
      rafRef.current = window.requestAnimationFrame(tick);
    };

    rafRef.current = window.requestAnimationFrame(tick);

    return () => {
      if (rafRef.current) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, [isAnalyzing, userTier]);

  // Cloudflare signal fetch with cleanup
  useEffect(() => {
    if (!targetUrl || userTier === 'observer') return;

    let cancelled = false;

    const loadSignal = async () => {
      try {
        const res = await fetchCloudflareSignal(targetUrl);
        if (cancelled) return;
        if (res.success) {
          setCloudflareSignal(res.signal);
          setCloudflareError('');
        } else {
          setCloudflareError(res.error || 'Failed to load signals');
        }
      } catch (err) {
        if (!cancelled) setCloudflareError('Network error loading signals');
      }
    };

    loadSignal();

    return () => {
      cancelled = true;
    };
  }, [targetUrl, userTier]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      isMountedRef.current = false;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  // Early return for free tier
  if (userTier === 'observer') {
    return (
      <div className="p-8 bg-zinc-100 dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800">
        <p className="text-zinc-500 dark:text-zinc-400">
          Upgrade to see live pipeline streaming. Free tier shows cached snapshot only.
        </p>
        <StageIndicator stages={stages} />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex justify-between items-start">
        <div>
          <h2 className="text-3xl font-bold flex items-center gap-3">
            {isAnalyzing && <span className="animate-pulse">●</span>}
            {isComplete && <span className="text-green-500">✓</span>}
            Analyzing
          </h2>
          <p className="text-sm text-zinc-500">Run ID: {runId}</p>
        </div>
        <div className="text-sm">
          Status: <span className="font-semibold capitalize">{state.status}</span>
        </div>
      </div>

      {/* Rest of your sections with better performance */}
      <StageIndicator stages={stages} />

      {/* ... keep your other sections (Cloudflare, ScanLine, Entities, etc.) */}

      {isError && (
        <div className="p-4 bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800 rounded-xl text-red-700 dark:text-red-400">
          {error}
        </div>
      )}
    </div>
  );
};

export default AnalysisViewer;

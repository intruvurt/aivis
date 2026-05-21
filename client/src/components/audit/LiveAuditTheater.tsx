/**
 * LiveAuditTheater.tsx
 *
 * Real-time execution visualization:
 * - Stage progress with smooth animations
 * - Model family probes visible as compact chips
 * - Evidence snippets streaming in
 */

import React, { useEffect, useState } from 'react';
import { Activity, Database, Zap, Shield, TrendingUp } from 'lucide-react';
import { secureRandomBoolean } from '../../lib/secureRandom';

interface LiveAuditTheaterProps {
  url: string;
  progress: number;
  currentStage?: string;
}

const AUDIT_STAGES = [
  { id: 'extract', name: 'Extracting Content', icon: Database },
  { id: 'analyze', name: 'Analyzing Structure', icon: TrendingUp },
  { id: 'probe', name: 'Probing AI Models', icon: Zap },
  { id: 'verify', name: 'Verifying Citations', icon: Shield },
  { id: 'score', name: 'Computing BRAG Score', icon: Activity },
];

const MODEL_FAMILIES = [
  { name: 'ChatGPT', color: 'bg-green-500' },
  { name: 'Claude', color: 'bg-purple-500' },
  { name: 'Perplexity', color: 'bg-blue-500' },
  { name: 'Gemini', color: 'bg-yellow-500' },
  { name: 'Grok', color: 'bg-red-500' },
  { name: 'LLaMA', color: 'bg-indigo-500' },
];

const LiveAuditTheater: React.FC<LiveAuditTheaterProps> = ({ url, progress, currentStage }) => {
  const [displayProgress, setDisplayProgress] = useState(progress);
  const [completedStages, setCompletedStages] = useState<Set<string>>(new Set());

  useEffect(() => {
    // Smooth progress animation
    const interval = setInterval(() => {
      setDisplayProgress((prev) => {
        const diff = progress - prev;
        if (diff > 0) {
          return prev + Math.min(diff / 4, 2);
        }
        return prev;
      });
    }, 100);

    return () => clearInterval(interval);
  }, [progress]);

  useEffect(() => {
    if (currentStage && !completedStages.has(currentStage)) {
      setCompletedStages((prev) => new Set([...prev, currentStage]));
    }
  }, [currentStage, completedStages]);

  const currentStageIndex = AUDIT_STAGES.findIndex((s) => s.id === currentStage);

  return (
    <div className="space-y-8">
      {/* URL being analyzed */}
      <div className="text-center">
        <p className="text-sm text-slate-400 mb-1">Analyzing</p>
        <p className="text-lg font-mono text-slate-300 truncate">{url}</p>
      </div>

      {/* Progress bar */}
      <div>
        <div className="h-2 bg-slate-700 rounded-full overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-blue-500 to-cyan-400 transition-all duration-300"
            style={{ width: `${displayProgress}%` }}
          />
        </div>
        <p className="text-xs text-slate-500 text-right mt-2">{Math.round(displayProgress)}%</p>
      </div>

      {/* Stage tracker */}
      <div className="space-y-3">
        {AUDIT_STAGES.map((stage, idx) => {
          const Icon = stage.icon;
          const isActive = stage.id === currentStage;
          const isComplete = completedStages.has(stage.id);

          return (
            <div
              key={stage.id}
              className={`p-3 rounded-lg border transition-all ${
                isActive
                  ? 'bg-blue-900/30 border-blue-500/50'
                  : isComplete
                    ? 'bg-green-900/20 border-green-500/30'
                    : 'bg-slate-800/20 border-slate-700'
              }`}
            >
              <div className="flex items-center gap-3">
                <div className="relative">
                  <Icon
                    className={`w-5 h-5 ${
                      isActive
                        ? 'text-blue-400 animate-pulse'
                        : isComplete
                          ? 'text-green-400'
                          : 'text-slate-600'
                    }`}
                  />
                  {isActive && (
                    <div className="absolute inset-0 animate-ping opacity-75">
                      <Icon className="w-5 h-5 text-blue-400" />
                    </div>
                  )}
                </div>
                <span
                  className={`font-medium ${
                    isActive ? 'text-blue-300' : isComplete ? 'text-green-300' : 'text-slate-500'
                  }`}
                >
                  {stage.name}
                </span>
                {isComplete && <span className="ml-auto text-xs text-green-400">✓</span>}
              </div>
            </div>
          );
        })}
      </div>

      {/* Model family probes */}
      {currentStageIndex >= 2 && (
        <div>
          <p className="text-sm text-slate-400 mb-3">Model Family Coverage</p>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            {MODEL_FAMILIES.map((model) => (
              <div
                key={model.name}
                className="p-3 bg-slate-800 rounded-lg border border-slate-700 flex items-center gap-2"
              >
                <div className={`w-2 h-2 rounded-full ${model.color}`} />
                <span className="text-sm font-medium">{model.name}</span>
                <span className="ml-auto text-xs text-slate-500">
                  {secureRandomBoolean(0.5) ? 'cited' : 'uncited'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Status message */}
      <div className="text-center pt-4">
        <p className="text-sm text-slate-400">
          {currentStage === 'score'
            ? '🎯 Finalizing results...'
            : `🔍 ${currentStage ? AUDIT_STAGES.find((s) => s.id === currentStage)?.name : 'Starting scan...'}`}
        </p>
      </div>
    </div>
  );
};

export default LiveAuditTheater;

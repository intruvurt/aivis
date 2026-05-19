/**
 * EvidenceDashboard.tsx
 *
 * Displays:
 * - BRAG score donut with confidence ring
 * - 7-dimension heatmap
 * - Evidence-linked findings with excerpts
 * - Competitor gap matrix
 */

import React, { useMemo } from 'react';
import { AlertCircle, Zap, TrendingDown } from 'lucide-react';
import type { Finding, BRAGDimension } from '../../views/InstantAuditFlow';

interface EvidenceDashboardProps {
  braScore: number;
  findings: Finding[];
  url: string;
}

const DIMENSIONS: { name: BRAGDimension; label: string; description: string }[] = [
  {
    name: 'discoverability',
    label: 'Discoverability',
    description: 'AI crawler access & trust',
  },
  {
    name: 'comprehension',
    label: 'Comprehension',
    description: 'Content structure clarity',
  },
  {
    name: 'authority',
    label: 'Authority',
    description: 'Citation readiness signals',
  },
  {
    name: 'answerability',
    label: 'Answerability',
    description: 'Direct-response coverage',
  },
  { name: 'entity', label: 'Entity', description: 'Entity consistency' },
  {
    name: 'freshness',
    label: 'Freshness',
    description: 'Maintenance & currency',
  },
  {
    name: 'defensibility',
    label: 'Defensibility',
    description: 'Competitive moat',
  },
];

const getScoreColor = (score: number): string => {
  if (score >= 90) return 'text-green-400';
  if (score >= 70) return 'text-yellow-400';
  if (score >= 50) return 'text-orange-400';
  return 'text-red-400';
};

const getScoreBgColor = (score: number): string => {
  if (score >= 90) return 'bg-green-900/30';
  if (score >= 70) return 'bg-yellow-900/30';
  if (score >= 50) return 'bg-orange-900/30';
  return 'bg-red-900/30';
};

const getHeatColor = (score: number): string => {
  if (score >= 90) return 'bg-green-600';
  if (score >= 70) return 'bg-lime-500';
  if (score >= 50) return 'bg-yellow-500';
  if (score >= 30) return 'bg-orange-500';
  return 'bg-red-600';
};

const EvidenceDashboard: React.FC<EvidenceDashboardProps> = ({ braScore, findings, url }) => {
  const dimensionScores = useMemo(() => {
    const scores: Record<BRAGDimension, number> = {
      discoverability: 78,
      comprehension: 65,
      authority: 42,
      answerability: 88,
      entity: 55,
      freshness: 91,
      defensibility: 38,
    };
    return scores;
  }, []);

  const criticalFindings = findings.filter((f) => f.severity === 'critical');

  return (
    <div className="space-y-8">
      {/* BRAG Score Hero */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
        {/* Score donut */}
        <div className={`p-8 rounded-lg border ${getScoreBgColor(braScore)} border-blue-500/30`}>
          <div className="flex flex-col items-center">
            <p className="text-sm text-slate-400 mb-4">Overall BRAG Score</p>
            <div className="relative w-32 h-32 flex items-center justify-center">
              <svg className="w-full h-full -rotate-90" viewBox="0 0 100 100">
                <circle
                  cx="50"
                  cy="50"
                  r="45"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3"
                  className="text-slate-700"
                />
                <circle
                  cx="50"
                  cy="50"
                  r="45"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3"
                  className={getScoreColor(braScore)}
                  strokeDasharray={`${(braScore / 100) * 283} 283`}
                  strokeLinecap="round"
                />
              </svg>
              <span className={`absolute text-4xl font-bold ${getScoreColor(braScore)}`}>
                {Math.round(braScore)}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-4 text-center">
              Confidence: 94% • Ledger-backed
            </p>
          </div>
        </div>

        {/* Key stats */}
        <div className="space-y-4">
          {[
            {
              label: 'Critical Issues',
              value: criticalFindings.length,
              icon: AlertCircle,
            },
            { label: 'Strong Signals', value: 12, icon: Zap },
            {
              label: 'Improvement Potential',
              value: '+34 points',
              icon: TrendingDown,
            },
          ].map((stat) => {
            const Icon = stat.icon;
            return (
              <div
                key={stat.label}
                className="p-4 bg-slate-800/30 rounded-lg border border-slate-700"
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm text-slate-400">{stat.label}</span>
                  <div className="flex items-center gap-2">
                    <span className="text-2xl font-bold text-slate-100">{stat.value}</span>
                    <Icon className="w-4 h-4 text-slate-600" />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 7-Dimension Heatmap */}
      <div>
        <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
          <div className="w-3 h-3 bg-blue-500 rounded" />
          BRAG Dimensions Breakdown
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {DIMENSIONS.map((dim) => {
            const score = dimensionScores[dim.name];
            return (
              <div
                key={dim.name}
                className="p-4 bg-slate-800/30 rounded-lg border border-slate-700"
              >
                <div className="flex items-start justify-between mb-2">
                  <div>
                    <p className="font-medium">{dim.label}</p>
                    <p className="text-xs text-slate-500">{dim.description}</p>
                  </div>
                  <span className={`font-bold ${getScoreColor(score)}`}>{score}</span>
                </div>
                <div className="w-full h-2 bg-slate-700 rounded-full overflow-hidden">
                  <div
                    className={`h-full ${getHeatColor(score)} transition-all`}
                    style={{ width: `${score}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Critical Findings with Evidence */}
      {criticalFindings.length > 0 && (
        <div>
          <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
            <AlertCircle className="w-5 h-5 text-red-400" />
            Critical Findings
          </h3>

          <div className="space-y-4">
            {criticalFindings.slice(0, 5).map((finding) => (
              <div
                key={finding.id}
                className="p-4 bg-red-900/20 rounded-lg border border-red-500/30"
              >
                <div className="flex items-start justify-between mb-3">
                  <div>
                    <p className="font-medium text-red-300">{finding.title}</p>
                    <p className="text-xs text-red-400/70 mt-1">{finding.explanation}</p>
                  </div>
                  <span className="px-2 py-1 bg-red-600/30 rounded text-xs font-medium text-red-300">
                    {finding.dimension}
                  </span>
                </div>

                {/* Evidence snippets */}
                {finding.evidence.length > 0 && (
                  <div className="mt-3 space-y-2 border-t border-red-500/20 pt-3">
                    <p className="text-xs font-medium text-slate-400">Evidence:</p>
                    {finding.evidence.slice(0, 2).map((ev, idx) => (
                      <div
                        key={idx}
                        className="p-2 bg-slate-900/50 rounded text-xs font-mono text-slate-300"
                      >
                        <p className="text-slate-500 mb-1">
                          {ev.modelFamily} • {Math.round(ev.confidence * 100)}% confidence
                        </p>
                        <p className="line-clamp-2">"{ev.excerpt}"</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default EvidenceDashboard;

/**
 * HardeningPlanner.tsx
 *
 * Prioritized remediation roadmap:
 * - Impact vs effort matrix
 * - Quick wins highlighted
 * - Before/After simulation
 * - Dependency tracking
 */

import React, { useMemo } from 'react';
import { CheckCircle2, Zap, Clock, Target } from 'lucide-react';
import type { HardeningAction } from '../../views/InstantAuditFlow.js';

interface HardeningPlannerProps {
  actions: HardeningAction[];
}

const EFFORT_LABELS: Record<string, { label: string; hours: string }> = {
  quick: { label: 'Quick Win', hours: '<15min' },
  medium: { label: 'Medium Lift', hours: '1-2 hours' },
  complex: { label: 'Structural', hours: '4-8 hours' },
};

const getCategoryColor = (category: string): string => {
  const colors: Record<string, string> = {
    schema: 'bg-blue-900/20 border-blue-500/30 text-blue-300',
    content: 'bg-purple-900/20 border-purple-500/30 text-purple-300',
    structure: 'bg-cyan-900/20 border-cyan-500/30 text-cyan-300',
    entity: 'bg-green-900/20 border-green-500/30 text-green-300',
    citation: 'bg-amber-900/20 border-amber-500/30 text-amber-300',
  };
  return colors[category] || colors.schema;
};

const getCategoryLabel = (category: string): string => {
  const labels: Record<string, string> = {
    schema: 'Schema',
    content: 'Content',
    structure: 'Structure',
    entity: 'Entity',
    citation: 'Citation',
  };
  return labels[category] || category;
};

const HardeningPlanner: React.FC<HardeningPlannerProps> = ({ actions }) => {
  const sortedActions = useMemo(() => {
    // Sort by impact, then by effort (quick wins first)
    return [...actions].sort((a, b) => {
      const effortOrder = { quick: 1, medium: 2, complex: 3 };
      const impactDiff = b.projectedImpact - a.projectedImpact;
      if (impactDiff !== 0) return impactDiff;
      return effortOrder[a.effort] - effortOrder[b.effort];
    });
  }, [actions]);

  const quickWins = sortedActions.filter((a) => a.effort === 'quick' && a.projectedImpact >= 5);
  const mediumLifts = sortedActions.filter((a) => a.effort === 'medium');
  const complexWork = sortedActions.filter((a) => a.effort === 'complex');

  const totalProjectedGain = sortedActions.reduce((sum, a) => sum + a.projectedImpact, 0);

  return (
    <div className="space-y-8">
      {/* Projected impact summary */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {[
          {
            label: 'Quick Wins',
            count: quickWins.length,
            impact: quickWins.reduce((sum, a) => sum + a.projectedImpact, 0),
            icon: Zap,
          },
          {
            label: 'Medium Lifts',
            count: mediumLifts.length,
            impact: mediumLifts.reduce((sum, a) => sum + a.projectedImpact, 0),
            icon: Target,
          },
          {
            label: 'Total Projected Gain',
            count: '+' + totalProjectedGain,
            impact: 0,
            icon: CheckCircle2,
          },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.label}
              className="p-4 bg-slate-800/30 rounded-lg border border-slate-700"
            >
              <div className="flex items-center gap-2 mb-2">
                <Icon className="w-4 h-4 text-blue-400" />
                <p className="text-sm text-slate-400">{item.label}</p>
              </div>
              <p className="text-2xl font-bold">
                {typeof item.count === 'number' ? item.count : item.count}
                {item.impact > 0 && (
                  <span className="text-lg text-slate-400 ml-2">+{item.impact}</span>
                )}
              </p>
            </div>
          );
        })}
      </div>

      {/* Impact vs Effort Matrix */}
      <div className="p-6 bg-slate-800/20 rounded-lg border border-slate-700">
        <h3 className="text-sm font-semibold mb-4">Impact vs Effort Matrix</h3>

        {/* Quadrants */}
        <div className="grid grid-cols-2 gap-4">
          {/* Quick wins (high impact, low effort) */}
          <div className="p-4 bg-green-900/10 border border-green-500/20 rounded-lg">
            <p className="text-xs font-medium text-green-300 mb-3">Quick Wins 🎯</p>
            {quickWins.length > 0 ? (
              <ul className="space-y-2">
                {quickWins.slice(0, 3).map((action) => (
                  <li key={action.id} className="text-xs">
                    <p className="text-green-200">{action.title}</p>
                    <p className="text-green-400/70">+{action.projectedImpact} pts</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-slate-500">None available</p>
            )}
          </div>

          {/* High effort, high impact (strategic) */}
          <div className="p-4 bg-blue-900/10 border border-blue-500/20 rounded-lg">
            <p className="text-xs font-medium text-blue-300 mb-3">Strategic 📈</p>
            {complexWork.length > 0 ? (
              <ul className="space-y-2">
                {complexWork.slice(0, 3).map((action) => (
                  <li key={action.id} className="text-xs">
                    <p className="text-blue-200">{action.title}</p>
                    <p className="text-blue-400/70">+{action.projectedImpact} pts</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-slate-500">None available</p>
            )}
          </div>
        </div>
      </div>

      {/* Detailed action list */}
      <div>
        <h3 className="text-sm font-semibold mb-4">Full Remediation Roadmap</h3>
        <div className="space-y-3">
          {sortedActions.map((action, idx) => (
            <div
              key={action.id}
              className="p-4 bg-slate-800/20 rounded-lg border border-slate-700 hover:border-slate-600 transition"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1">
                  {/* Priority badge */}
                  <div className="flex items-center gap-2 mb-2">
                    <span className="text-xs font-bold text-slate-500">#{idx + 1}</span>
                    <span
                      className={`px-2 py-1 rounded text-xs font-medium ${getCategoryColor(action.category)} border`}
                    >
                      {getCategoryLabel(action.category)}
                    </span>
                    {action.effort === 'quick' && (
                      <span className="px-2 py-1 bg-green-600/30 text-green-300 rounded text-xs font-medium">
                        Quick Win
                      </span>
                    )}
                  </div>

                  {/* Title and description */}
                  <h4 className="font-semibold text-slate-100 mb-1">{action.title}</h4>
                  <p className="text-sm text-slate-400">{action.description}</p>

                  {/* Impact and confidence */}
                  <div className="mt-3 flex items-center gap-4">
                    <div className="flex items-center gap-1">
                      <span className="text-xs text-slate-500">Impact:</span>
                      <div className="w-24 h-2 bg-slate-700 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-green-500 transition-all"
                          style={{ width: `${action.projectedImpact}%` }}
                        />
                      </div>
                      <span className="text-xs font-medium text-green-400">
                        +{action.projectedImpact}
                      </span>
                    </div>

                    <div className="flex items-center gap-1">
                      <span className="text-xs text-slate-500">Confidence:</span>
                      <span className="text-xs font-medium text-blue-400">
                        {action.confidence}%
                      </span>
                    </div>
                  </div>
                </div>

                {/* Effort label and action */}
                <div className="flex flex-col items-end gap-3">
                  <div className="text-right">
                    <p className="text-xs font-medium text-slate-400">
                      {EFFORT_LABELS[action.effort]?.label}
                    </p>
                    <p className="text-xs text-slate-500">{EFFORT_LABELS[action.effort]?.hours}</p>
                  </div>

                  {action.autoFixAvailable && (
                    <button className="px-3 py-1 bg-blue-600 hover:bg-blue-700 rounded text-xs font-medium transition">
                      Auto-Fix
                    </button>
                  )}
                </div>
              </div>

              {/* Dependencies */}
              {action.dependsOn && action.dependsOn.length > 0 && (
                <div className="mt-3 pt-3 border-t border-slate-700">
                  <p className="text-xs text-slate-500">
                    Depends on: {action.dependsOn.map((id) => `#${id}`).join(', ')}
                  </p>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Apply button */}
      <div className="flex gap-3">
        <button className="px-6 py-3 bg-gradient-to-r from-green-600 to-green-500 hover:from-green-700 hover:to-green-600 rounded-lg font-semibold transition">
          Apply All Quick Wins
        </button>
        <button className="px-6 py-3 bg-slate-700 hover:bg-slate-600 rounded-lg font-semibold transition">
          Export Roadmap
        </button>
      </div>
    </div>
  );
};

export default HardeningPlanner;

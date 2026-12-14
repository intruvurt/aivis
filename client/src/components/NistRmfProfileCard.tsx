import React, { useMemo } from 'react';
import { AlertCircle, Check, TrendingUp, Zap, Eye, Brain, Shield } from 'lucide-react';
import type { NistRmfProfile } from '@aivis/shared-types';

interface NistRmfProfileCardProps {
  profile: NistRmfProfile | null | undefined;
  compact?: boolean;
  showFindings?: boolean;
}

/**
 * NistRmfProfileCard: Displays NIST AI RMF trustworthiness profile
 * showing three pillars (Transparency, Interpretability, Reliability)
 * with composite score and actionable findings.
 *
 * Tier-gated: alignment+ tiers only. Renders null if profile unavailable.
 */
export const NistRmfProfileCard: React.FC<NistRmfProfileCardProps> = ({
  profile,
  compact = false,
  showFindings = true,
}) => {
  const sortedFindings = useMemo(() => {
    if (!showFindings || !profile?.findings) return [];
    return [...profile.findings]
      .sort((a, b) => {
        // Sort by pillar order, then by score descending
        const pillarOrder = { transparency: 0, interpretability: 1, reliability: 2 };
        const pillars = pillarOrder[a.pillar as keyof typeof pillarOrder] ?? 3;
        const pillarB = pillarOrder[b.pillar as keyof typeof pillarOrder] ?? 3;
        if (pillars !== pillarB) return pillars - pillarB;
        return b.score - a.score;
      })
      .slice(0, compact ? 3 : 10);
  }, [profile?.findings, compact, showFindings]);

  if (!profile) return null;

  const scoreColor = (score: number): string => {
    if (score >= 75) return 'text-green-600 dark:text-green-400';
    if (score >= 60) return 'text-yellow-600 dark:text-yellow-400';
    return 'text-red-600 dark:text-red-400';
  };

  const scoreBgColor = (score: number): string => {
    if (score >= 75) return 'bg-green-50 dark:bg-green-950 border-green-200 dark:border-green-800';
    if (score >= 60)
      return 'bg-yellow-50 dark:bg-yellow-950 border-yellow-200 dark:border-yellow-800';
    return 'bg-red-50 dark:bg-red-950 border-red-200 dark:border-red-800';
  };

  const scoreBarColor = (score: number): string => {
    if (score >= 75) return 'bg-green-500';
    if (score >= 60) return 'bg-yellow-500';
    return 'bg-red-500';
  };

  const pillars = [
    {
      name: 'Transparency',
      value: profile.transparency_score,
      description: 'Citation fidelity and evidence clarity',
      icon: <Eye className="w-4 h-4" />,
    },
    {
      name: 'Interpretability',
      value: profile.interpretability_score,
      description: 'Entity consistency and alignment',
      icon: <Brain className="w-4 h-4" />,
    },
    {
      name: 'Reliability',
      value: profile.reliability_score,
      description: 'Authority verification and validation',
      icon: <Shield className="w-4 h-4" />,
    },
  ];


  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
            AI Trustworthiness Profile
          </h3>
          <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">
            NIST AI RMF 1.0 assessment
          </p>
        </div>
        {profile.tier_eligible && (
          <div className="flex items-center gap-1 px-2 py-1 bg-blue-50 dark:bg-blue-950 rounded text-xs font-medium text-blue-700 dark:text-blue-300">
            <Check className="w-3 h-3" />
            Tier Eligible
          </div>
        )}
      </div>

      {/* Composite Score (Large) */}
      <div
        className={`p-4 rounded-lg border-2 ${scoreBgColor(profile.composite_trustworthiness_score)}`}
      >
        <div className="flex items-center justify-between mb-2">
          <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
            Composite Trustworthiness
          </span>
          <span
            className={`text-3xl font-bold ${scoreColor(profile.composite_trustworthiness_score)}`}
          >
            {Math.round(profile.composite_trustworthiness_score)}
          </span>
        </div>
        <div className="w-full h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
          <div
            className={`h-full ${scoreBarColor(profile.composite_trustworthiness_score)} transition-all duration-300`}
            style={{ width: `${profile.composite_trustworthiness_score}%` }}
          />
        </div>
      </div>

      {/* Three Pillars */}
      <div
        className={
          compact
            ? 'grid grid-cols-1 sm:grid-cols-3 gap-2'
            : 'grid grid-cols-1 sm:grid-cols-3 gap-3'
        }
      >
        {pillars.map((pillar) => (
          <div key={pillar.name} className={`p-3 rounded-lg border ${scoreBgColor(pillar.value)}`}>
            <div className="flex items-center gap-2 mb-2">
              <div className={`${scoreColor(pillar.value)} opacity-70`}>{pillar.icon}</div>
              <h4 className="font-medium text-sm text-gray-900 dark:text-gray-100">
                {pillar.name}
              </h4>
            </div>
            <div className={`text-2xl font-bold ${scoreColor(pillar.value)} mb-1`}>
              {Math.round(pillar.value)}
            </div>
            {!compact && (
              <p className="text-xs text-gray-600 dark:text-gray-400">{pillar.description}</p>
            )}
            <div className="w-full h-1.5 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden mt-2">
              <div
                className={`h-full ${scoreBarColor(pillar.value)} transition-all duration-300`}
                style={{ width: `${pillar.value}%` }}
              />
            </div>
          </div>
        ))}
      </div>

      {/* Assessment Date */}
      <div className="text-xs text-gray-500 dark:text-gray-400 text-right">
        Assessed: {new Date(profile.assessment_date).toLocaleDateString()} • Framework:{' '}
        {profile.nist_rmf_version}
      </div>

      {/* Findings */}
      {showFindings && sortedFindings.length > 0 && (
        <div className="border-t border-gray-200 dark:border-gray-700 pt-4">
          <h4 className="font-medium text-sm text-gray-900 dark:text-gray-100 mb-3 flex items-center gap-2">
            <Zap className="w-4 h-4" />
            Key Findings ({profile.findings?.length || 0})
          </h4>
          <div className="space-y-2">
            {sortedFindings.map((finding, idx) => (
              <div
                key={`${finding.pillar}-${idx}`}
                className="p-3 bg-gray-50 dark:bg-gray-800 rounded border border-gray-200 dark:border-gray-700"
              >
                <div className="flex items-start gap-2 mb-1">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-xs font-semibold px-2 py-0.5 rounded bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 capitalize">
                        {finding.pillar}
                      </span>
                      <span className={`text-sm font-bold ${scoreColor(finding.score)}`}>
                        {Math.round(finding.score)}
                      </span>
                    </div>
                    <p className="text-sm font-medium text-gray-800 dark:text-gray-200 mb-1">
                      {finding.metric_name}
                    </p>
                    <p className="text-xs text-gray-600 dark:text-gray-400 mb-2">
                      {finding.description}
                    </p>
                    {finding.remediation_action && (
                      <div className="flex items-start gap-2 bg-blue-50 dark:bg-blue-950 rounded p-2 border border-blue-100 dark:border-blue-800">
                        <TrendingUp className="w-3 h-3 text-blue-600 dark:text-blue-400 mt-0.5 flex-shrink-0" />
                        <p className="text-xs text-blue-700 dark:text-blue-300">
                          <strong>Action:</strong> {finding.remediation_action}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
                <div className="text-xs text-gray-500 dark:text-gray-500 mt-2">
                  Source: {finding.evidence_source} • ID: {finding.evidence_id?.slice(0, 16)}…
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Upgrade Tier CTA (if not qualified) */}
      {!profile.tier_eligible && (
        <div className="p-3 bg-blue-50 dark:bg-blue-950 border border-blue-200 dark:border-blue-800 rounded-lg flex items-start gap-3">
          <AlertCircle className="w-4 h-4 text-blue-600 dark:text-blue-400 mt-0.5 flex-shrink-0" />
          <div className="text-sm">
            <p className="font-medium text-blue-900 dark:text-blue-100">
              Upgrade to Alignment tier for full trustworthiness profile
            </p>
            <p className="text-xs text-blue-700 dark:text-blue-300 mt-1">
              NIST AI RMF profiles are available on Alignment+ plans with structured governance
              insights.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};

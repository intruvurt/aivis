/**
 * DiagnosticRadar.tsx
 * 8-family interpretation failure radar + per-family grade cards.
 * Mapped from ScanResult (scores, grounded_findings, entities, cites).
 */
import { motion } from 'framer-motion';
import {
  Radar, RadarChart, PolarGrid, PolarAngleAxis, ResponsiveContainer,
} from 'recharts';
import type { ScanResult } from '../../machines/scanMachine';
import type { GroundedFinding } from '@shared/types';

export interface DiagnosticFamily {
  key: string;
  label: string;
  shortLabel: string;
  score: number;       // 0–100
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  failureClass: string | null;
  evidence: string;
}

function gradeFromScore(s: number): DiagnosticFamily['grade'] {
  if (s >= 80) return 'A';
  if (s >= 65) return 'B';
  if (s >= 50) return 'C';
  if (s >= 35) return 'D';
  return 'F';
}

function gradeColor(g: DiagnosticFamily['grade']): string {
  return { A: '#22ff6e', B: '#a3e635', C: '#ffb830', D: '#fb923c', F: '#f87171' }[g];
}

function deriveFailureClass(score: number, label: string): string | null {
  if (score >= 65) return null;
  if (score < 35)  return `CRITICAL_${label.toUpperCase().replace(/\s+/g, '_')}_FAILURE`;
  return `DEGRADED_${label.toUpperCase().replace(/\s+/g, '_')}`;
}

/** Build the 8-family profile from raw ScanResult + optional grounded findings */
export function buildDiagnosticFamilies(result: ScanResult): DiagnosticFamily[] {
  const gf: GroundedFinding[] = (result as any).grounded_findings ?? [];

  // Helper: find grounded finding score by dimension key
  const gfScore = (dim: string): number | null => {
    const f = gf.find(x => x.dimension === dim);
    if (!f) return null;
    return f.status === 'present' ? 100 : f.status === 'partial' ? 55 : 15;
  };

  const entityScore  = Math.round(Math.min(100, (result.entity_count ?? result.entities?.length ?? 0) * 10));
  const citeScore    = Math.round(Math.min(100, (result.cite_count  ?? 0) * 12));
  const authScore    = Math.round((result.scores?.authority ?? 0) * 100);
  const semScore     = Math.round((result.scores?.semantic  ?? 0) * 100);
  const crawlScore   = Math.round((result.scores?.crawl     ?? 0) * 100);
  const sonarScore   = typeof (result as any).sonar_score === 'number'
    ? Math.round((result as any).sonar_score * 100) : null;

  const families: Array<Omit<DiagnosticFamily, 'grade' | 'failureClass'>> = [
    {
      key:        'retrieval_authority',
      label:      'Retrieval Authority',
      shortLabel: 'Authority',
      score:      gfScore('authority_eeat') ?? authScore,
      evidence:   `Crawl authority signal: ${crawlScore}/100. Authority layer: ${authScore}/100.`,
    },
    {
      key:        'semantic_compression',
      label:      'Semantic Compression',
      shortLabel: 'Compression',
      score:      gfScore('content_depth') ?? semScore,
      evidence:   `Semantic layer: ${semScore}/100. Entity density: ${result.entities?.length ?? 0} extracted.`,
    },
    {
      key:        'citation_reliability',
      label:      'Citation Reliability',
      shortLabel: 'Citation',
      score:      gfScore('citation_signal_quality') ?? citeScore,
      evidence:   `${result.cite_count ?? 0} citation signals detected across model probes.`,
    },
    {
      key:        'entity_heading_signals',
      label:      'Entity & Heading Signals',
      shortLabel: 'Entity Signals',
      score:      gfScore('entity_heading_signals') ?? Math.min(100, entityScore + 10),
      evidence:   `${result.entity_count ?? result.entities?.length ?? 0} entities resolved. Schema presence: ${gfScore('schema_structured_data') !== null ? gfScore('schema_structured_data') + '/100' : 'unscored'}.`,
    },
    {
      key:        'answer_stability',
      label:      'Answer Stability',
      shortLabel: 'Stability',
      score:      gfScore('answer_readiness') ?? Math.round((authScore + semScore) / 2),
      evidence:   `Answer readiness: ${gfScore('answer_readiness') ?? 'derived'}. Semantic + authority average used as proxy.`,
    },
    {
      key:        'interpretation_drift',
      label:      'Interpretation Drift',
      shortLabel: 'Drift',
      score:      gfScore('interpretation_stability') ?? Math.max(0, semScore - 8),
      evidence:   `Interpretation stability signal. Deviation from baseline tracked across model families.`,
    },
    {
      key:        'substitution_risk',
      label:      'Substitution Risk',
      shortLabel: 'Substitution',
      score:      sonarScore !== null ? Math.max(0, 100 - sonarScore) : Math.max(0, 80 - citeScore),
      evidence:   `Inverse of competitive citation presence. Higher = more substitutable by competitors.`,
    },
    {
      key:        'topical_grounding',
      label:      'Topical Grounding',
      shortLabel: 'Grounding',
      score:      gfScore('structured_data_quality') ?? gfScore('freshness_maintenance') ?? crawlScore,
      evidence:   `Structured data quality + freshness. Crawl signal: ${crawlScore}/100.`,
    },
  ];

  return families.map(f => ({
    ...f,
    grade: gradeFromScore(f.score),
    failureClass: deriveFailureClass(f.score, f.label),
  }));
}

interface Props {
  families: DiagnosticFamily[];
}

export function DiagnosticRadar({ families }: Props) {
  const radarData = families.map(f => ({
    subject: f.shortLabel,
    score:   f.score,
  }));

  const criticalFamilies = families.filter(f => f.grade === 'F' || f.grade === 'D');
  const overallScore = Math.round(families.reduce((sum, f) => sum + f.score, 0) / families.length);

  return (
    <div className="flex flex-col gap-6">
      {/* Header summary */}
      <div className="flex items-start gap-6">
        <div className="relative w-32 h-32 flex-shrink-0">
          <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90">
            <circle cx="60" cy="60" r="52" stroke="currentColor" strokeWidth="2" fill="transparent" className="text-white/8" />
            <motion.circle
              cx="60" cy="60" r="52"
              stroke={gradeColor(gradeFromScore(overallScore))}
              strokeWidth="6" fill="transparent"
              strokeDasharray="326.7"
              initial={{ strokeDashoffset: 326.7 }}
              animate={{ strokeDashoffset: 326.7 - (326.7 * overallScore / 100) }}
              transition={{ duration: 1.4, ease: 'easeOut' }}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <motion.span
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.5 }}
              className="text-3xl font-black tabular-nums leading-none"
              style={{ color: gradeColor(gradeFromScore(overallScore)) }}
            >
              {overallScore}
            </motion.span>
            <span className="text-[9px] text-white/30 uppercase tracking-widest mt-1">Profile</span>
          </div>
        </div>

        <div className="flex-1 min-w-0">
          <h3 className="text-sm font-semibold text-white mb-1">Interpretation Failure Profile</h3>
          <p className="text-[11px] text-white/50 leading-relaxed mb-3">
            8-family diagnostic across extraction, citation, and interpretation dimensions.
          </p>
          {criticalFamilies.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {criticalFamilies.map(f => (
                <span
                  key={f.key}
                  className="inline-flex items-center px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-red-500/10 border border-red-500/25 text-red-300"
                >
                  {f.shortLabel} · {f.grade}
                </span>
              ))}
            </div>
          ) : (
            <span className="inline-flex items-center px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-[#22ff6e]/10 border border-[#22ff6e]/25 text-[#22ff6e]">
              No critical failure classes
            </span>
          )}
        </div>
      </div>

      {/* Radar chart */}
      <div className="h-48 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <RadarChart data={radarData}>
            <PolarGrid stroke="rgba(255,255,255,0.06)" />
            <PolarAngleAxis dataKey="subject" tick={{ fill: 'rgba(255,255,255,0.35)', fontSize: 9 }} />
            <Radar name="Score" dataKey="score" stroke="#22ff6e" fill="#22ff6e" fillOpacity={0.12} strokeWidth={1.5} />
          </RadarChart>
        </ResponsiveContainer>
      </div>

      {/* Per-family grade rows */}
      <div className="space-y-2">
        {families.map((f, i) => (
          <motion.div
            key={f.key}
            initial={{ opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.05 * i, duration: 0.3 }}
            className="flex items-center gap-3"
          >
            <span
              className="w-6 h-6 rounded flex items-center justify-center text-[10px] font-black flex-shrink-0"
              style={{ background: `${gradeColor(f.grade)}20`, color: gradeColor(f.grade), border: `1px solid ${gradeColor(f.grade)}40` }}
            >
              {f.grade}
            </span>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between mb-0.5">
                <span className="text-[11px] text-white/70 truncate">{f.label}</span>
                <span className="text-[10px] font-mono text-white/40 ml-2 flex-shrink-0">{f.score}</span>
              </div>
              <div className="h-1 bg-white/5 rounded-full overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${f.score}%` }}
                  transition={{ delay: 0.08 * i + 0.3, duration: 0.6, ease: 'easeOut' }}
                  className="h-full rounded-full"
                  style={{ background: gradeColor(f.grade) }}
                />
              </div>
            </div>
          </motion.div>
        ))}
      </div>
    </div>
  );
}

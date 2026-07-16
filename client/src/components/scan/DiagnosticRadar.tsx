/**
 * DiagnosticRadar.tsx — pure renderer.
 *
 * Accepts RadarAxisScore[] from InterpretationModel (server-generated).
 * Contains ZERO derivation logic — all scoring is computed server-side
 * in interpretationEngine.ts and stored in audit JSONB.
 */
import { motion } from 'framer-motion';
import { Radar, RadarChart, PolarGrid, PolarAngleAxis, ResponsiveContainer } from 'recharts';
import type { RadarAxisScore } from '@aivis/shared-types';

// Re-export for consumers that need the type
export type { RadarAxisScore };

function gradeColor(g: RadarAxisScore['grade']): string {
  return { A: '#22ff6e', B: '#a3e635', C: '#ffb830', D: '#fb923c', F: '#f87171' }[g];
}

function gradeFromScore(s: number): RadarAxisScore['grade'] {
  if (s >= 80) return 'A';
  if (s >= 65) return 'B';
  if (s >= 50) return 'C';
  if (s >= 35) return 'D';
  return 'F';
}

interface Props {
  axes: RadarAxisScore[];
}

export function DiagnosticRadar({ axes }: Props) {
  const radarData = axes.map((a) => ({ subject: a.shortLabel, score: a.value }));
  const criticalAxes = axes.filter((a) => a.grade === 'F' || a.grade === 'D');
  const overallScore = axes.length
    ? Math.round(axes.reduce((s, a) => s + a.value, 0) / axes.length)
    : 0;
  const overallGrade = gradeFromScore(overallScore);

  return (
    <div className="flex flex-col gap-6">
      {/* Header summary */}
      <div className="flex items-start gap-6">
        <div className="relative w-32 h-32 flex-shrink-0">
          <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90">
            <circle
              cx="60"
              cy="60"
              r="52"
              stroke="currentColor"
              strokeWidth="2"
              fill="transparent"
              className="text-white/8"
            />
            <motion.circle
              cx="60"
              cy="60"
              r="52"
              stroke={gradeColor(overallGrade)}
              strokeWidth="6"
              fill="transparent"
              strokeDasharray="326.7"
              initial={{ strokeDashoffset: 326.7 }}
              animate={{ strokeDashoffset: 326.7 - (326.7 * overallScore) / 100 }}
              transition={{ duration: 1.4, ease: 'easeOut' }}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <motion.span
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.5 }}
              className="text-3xl font-black tabular-nums leading-none"
              style={{ color: gradeColor(overallGrade) }}
            >
              {overallScore}
            </motion.span>
            <span className="text-[9px] text-white/30 uppercase tracking-widest mt-1">Profile</span>
          </div>
        </div>

        <div className="flex-1 min-w-0">
          <h3 className="text-sm font-semibold text-white mb-1">Interpretation Failure Profile</h3>
          <p className="text-[11px] text-white/50 leading-relaxed mb-3">
            {axes.length}-family diagnostic across extraction, citation, and interpretation
            dimensions.
          </p>
          {criticalAxes.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {criticalAxes.map((a) => (
                <span
                  key={a.key}
                  className="inline-flex items-center px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-red-500/10 border border-red-500/25 text-red-300"
                >
                  {a.shortLabel} · {a.grade}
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
            <PolarAngleAxis
              dataKey="subject"
              tick={{ fill: 'rgba(255,255,255,0.35)', fontSize: 9 }}
            />
            <Radar
              name="Score"
              dataKey="score"
              stroke="#22ff6e"
              fill="#22ff6e"
              fillOpacity={0.12}
              strokeWidth={1.5}
            />
          </RadarChart>
        </ResponsiveContainer>
      </div>

      {/* Per-axis grade rows */}
      <div className="space-y-2">
        {axes.map((a, i) => (
          <motion.div
            key={a.key}
            initial={{ opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.05 * i, duration: 0.3 }}
            className="flex items-center gap-3"
          >
            <span
              className="w-6 h-6 rounded flex items-center justify-center text-[10px] font-black flex-shrink-0"
              style={{
                background: `${gradeColor(a.grade)}20`,
                color: gradeColor(a.grade),
                border: `1px solid ${gradeColor(a.grade)}40`,
              }}
            >
              {a.grade}
            </span>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between mb-0.5">
                <span className="text-[11px] text-white/70 truncate">{a.label}</span>
                <span className="text-[10px] font-mono text-white/40 ml-2 flex-shrink-0">
                  {a.value}
                </span>
              </div>
              <div className="h-1 bg-white/5 rounded-full overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${a.value}%` }}
                  transition={{ delay: 0.08 * i + 0.3, duration: 0.6, ease: 'easeOut' }}
                  className="h-full rounded-full"
                  style={{ background: gradeColor(a.grade) }}
                />
              </div>
            </div>
          </motion.div>
        ))}
      </div>
    </div>
  );
}

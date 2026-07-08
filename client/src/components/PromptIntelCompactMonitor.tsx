import { useCallback, useEffect, useMemo, useState } from 'react';
import { API_URL } from '../config.js';
import apiFetch from '../utils/api.js';
import type { ConsistencyMatrixCell, CitationMentionTrend } from '@aivis/shared-types';

interface Props {
  url: string;
}

function asCsv(value: string | number | boolean) {
  const s = String(value ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export default function PromptIntelCompactMonitor({ url }: Props) {
  const [matrix, setMatrix] = useState<ConsistencyMatrixCell[]>([]);
  const [trends, setTrends] = useState<CitationMentionTrend[]>([]);

  const load = useCallback(async () => {
    if (!url) return;
    const [mRes, tRes] = await Promise.all([
      apiFetch(`${API_URL}/api/citations/consistency-matrix?url=${encodeURIComponent(url)}`),
      apiFetch(`${API_URL}/api/citations/trend?url=${encodeURIComponent(url)}&limit=14`),
    ]);
    if (mRes.ok)
      setMatrix(((await mRes.json()) as { matrix: ConsistencyMatrixCell[] }).matrix || []);
    if (tRes.ok)
      setTrends(((await tRes.json()) as { trends: CitationMentionTrend[] }).trends || []);
  }, [url]);

  useEffect(() => {
    load();
  }, [load]);

  const phraseStability = useMemo(() => {
    if (!matrix.length) return 0;
    const mentionRate = matrix.filter((m) => m.mentioned).length / matrix.length;
    return Math.round(mentionRate * 100);
  }, [matrix]);

  const timelinePoints = useMemo(() => trends.slice(-10), [trends]);
  const maxMention = Math.max(1, ...timelinePoints.map((p) => Number(p.mention_rate || 0)));

  const localCsv = useMemo(() => {
    const header = 'query,platform,mentioned,position,excerpt';
    const lines = matrix.map((r) =>
      [r.query, r.platform, r.mentioned, r.position, r.excerpt].map(asCsv).join(',')
    );
    return [header, ...lines].join('\n');
  }, [matrix]);

  return (
    <section className="rounded-2xl border border-slate-700 bg-slate-900 p-5">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h3 className="text-base font-semibold text-white">Prompt Movement + Phrase Stability</h3>
        <a
          className="text-xs text-cyan-300 hover:text-cyan-200"
          href={`${API_URL}/api/citations/consistency-matrix/export.csv?url=${encodeURIComponent(url)}`}
        >
          Export CSV API
        </a>
      </div>
      <div className="grid md:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3">
          <p className="text-xs uppercase text-white/60">Phrase Stability</p>
          <p className="text-2xl font-bold text-emerald-300">{phraseStability}%</p>
          <p className="text-xs text-white/50 mt-1">
            Derived from mention coverage across platform × query rows.
          </p>
        </div>
        <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3">
          <p className="text-xs uppercase text-white/60 mb-2">Movement Timeline (14 checks)</p>
          <div className="flex items-end gap-1 h-16">
            {timelinePoints.map((p, i) => (
              <div
                key={`${p.sampled_at}-${i}`}
                title={`${p.sampled_at}: ${p.mention_rate}%`}
                className="bg-cyan-400/70 w-4 rounded-t"
                style={{
                  height: `${Math.max(8, (Number(p.mention_rate || 0) / maxMention) * 64)}px`,
                }}
              />
            ))}
          </div>
        </div>
      </div>
      <details className="mt-3 text-xs text-white/60">
        <summary>Local CSV preview</summary>
        <pre className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap">
          {localCsv.slice(0, 2000)}
        </pre>
      </details>
    </section>
  );
}
